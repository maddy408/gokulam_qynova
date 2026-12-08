<?php

/**
 * Extracts and validates the client idempotency key from X-Idempotency-Key header
 * or optional client_tx_id body field. Returns null if not provided.
 */
function getIdempotencyKeyFromRequest($body = []) {
    $key = '';
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (isset($headers['X-Idempotency-Key'])) {
            $key = $headers['X-Idempotency-Key'];
        } elseif (isset($headers['x-idempotency-key'])) {
            $key = $headers['x-idempotency-key'];
        }
    }
    if ($key === '' && isset($_SERVER['HTTP_X_IDEMPOTENCY_KEY'])) {
        $key = $_SERVER['HTTP_X_IDEMPOTENCY_KEY'];
    }
    if ($key === '' && is_array($body) && isset($body['client_tx_id'])) {
        $key = (string)$body['client_tx_id'];
    }

    $key = trim((string)$key);
    if ($key === '') {
        return null;
    }

    if (strlen($key) > 128 || !preg_match('/^[A-Za-z0-9_\-:.]+$/', $key)) {
        throw new InvalidArgumentException('Invalid X-Idempotency-Key format (allowed: A-Z, a-z, 0-9, _, -, :, . up to 128 chars)');
    }

    return $key;
}

function canonicalizeIdempotencyPayload($value) {
    if (!is_array($value)) {
        return $value;
    }
    // Distinguish associative array from sequential list
    $isList = array_keys($value) === range(0, count($value) - 1);
    if ($isList) {
        return array_map('canonicalizeIdempotencyPayload', $value);
    }
    ksort($value);
    foreach ($value as $k => $v) {
        $value[$k] = canonicalizeIdempotencyPayload($v);
    }
    return $value;
}

function computeIdempotencyHash($method, $endpoint, $body) {
    $canonical = canonicalizeIdempotencyPayload($body ?: []);
    $encoded = json_encode($canonical, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return hash('sha256', strtoupper($method) . '|' . $endpoint . '|' . $encoded);
}

function isDuplicateKeyException(PDOException $e) {
    $sqlState = $e->getCode();
    $driverCode = isset($e->errorInfo[1]) ? (int)$e->errorInfo[1] : 0;
    return $sqlState === '23000' || $driverCode === 1062 || $driverCode === 19;
}

/**
 * Must be called inside an active $pdo->beginTransaction().
 * Acquires an exclusive lock on (user_id, idempotency_key) so concurrent
 * duplicate requests serialize safely and failed transactions roll back cleanly.
 */
function idempotencyBegin($pdo, $userId, $key, $method, $endpoint, $requestHash) {
    if ($key === null) {
        return ['active' => false];
    }

    $methodUpper = strtoupper($method);
    $insertStmt = $pdo->prepare("
        INSERT INTO idempotency_keys (user_id, idempotency_key, method, endpoint, request_hash, status)
        VALUES (?, ?, ?, ?, ?, 'processing')
    ");

    try {
        $insertStmt->execute([(int)$userId, $key, $methodUpper, $endpoint, $requestHash]);
        return ['active' => true, 'replayed' => false, 'key' => $key];
    } catch (PDOException $e) {
        if (!isDuplicateKeyException($e)) {
            throw $e;
        }
    }

    // Duplicate key: lock and inspect existing row (blocks until concurrent writer commits or rolls back)
    $isMysql = ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql');
    $selectSql = "SELECT * FROM idempotency_keys WHERE user_id = ? AND idempotency_key = ?" . ($isMysql ? " FOR UPDATE" : "");
    $selectStmt = $pdo->prepare($selectSql);
    $selectStmt->execute([(int)$userId, $key]);
    $existing = $selectStmt->fetch();

    if (!$existing) {
        // Prior concurrent transaction rolled back; claim the key now
        $insertStmt->execute([(int)$userId, $key, $methodUpper, $endpoint, $requestHash]);
        return ['active' => true, 'replayed' => false, 'key' => $key];
    }

    if ($existing['request_hash'] !== $requestHash || $existing['endpoint'] !== $endpoint || $existing['method'] !== $methodUpper) {
        return ['active' => true, 'conflict' => true];
    }

    if ($existing['status'] !== 'completed') {
        return ['active' => true, 'in_progress' => true];
    }

    return [
        'active' => true,
        'replayed' => true,
        'response_code' => (int)$existing['response_code'],
        'response_body' => $existing['response_body'],
    ];
}

/**
 * Handles conflict / in-progress / replay responses and rolls back the read transaction.
 * Returns true if a response was already sent and the caller should return immediately.
 */
function idempotencyHandlePrecheck($pdo, $idem) {
    if (empty($idem['active'])) {
        return false;
    }

    if (!empty($idem['conflict'])) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        http_response_code(409);
        echo json_encode(["error" => "Idempotency key already used with a different request payload"]);
        return true;
    }

    if (!empty($idem['in_progress'])) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        http_response_code(409);
        echo json_encode(["error" => "A request with this idempotency key is already in progress"]);
        return true;
    }

    if (!empty($idem['replayed'])) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        http_response_code($idem['response_code'] ?: 200);
        if (!headers_sent()) {
            header('X-Idempotency-Replayed: true');
        }
        echo $idem['response_body'];
        return true;
    }

    return false;
}

/**
 * Stores the final HTTP response inside the active transaction before commit().
 * Returns the JSON string to echo after commit().
 */
function idempotencyComplete($pdo, $userId, $idem, $responseCode, $responseData) {
    $json = json_encode($responseData, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if (!empty($idem['active']) && !empty($idem['key'])) {
        $stmt = $pdo->prepare("
            UPDATE idempotency_keys
            SET status = 'completed', response_code = ?, response_body = ?, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ? AND idempotency_key = ?
        ");
        $stmt->execute([(int)$responseCode, $json, (int)$userId, $idem['key']]);
    }
    return $json;
}
