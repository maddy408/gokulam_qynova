<?php
// Main Front Controller & Router

// Set CORS Headers
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Idempotency-Key");
header("Access-Control-Expose-Headers: X-Idempotency-Replayed");
header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");
header("Content-Type: application/json; charset=UTF-8");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

// Enable error reporting to error_log, but prevent raw HTML display in API output
ini_set('display_errors', '0');
error_reporting(E_ALL);

// Global DB Connection
require_once __DIR__ . '/config/db.php';

// Logs the real database error on the server and returns a generic message to the client
function sendDbError($e) {
    error_log("Database error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(["error" => "Database error. Please try again or contact support."]);
}

$requestUri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (strpos($requestUri, '/api-gokulam-fincance') === 0) {
    $requestUri = substr($requestUri, strlen('/api-gokulam-fincance'));
}
$method = $_SERVER['REQUEST_METHOD'];

// Normalise Uri (strip trailing slash)
$requestUri = rtrim($requestUri, '/');
if (empty($requestUri)) {
    $requestUri = '/';
}

// Router Configurations
$routes = [
    // Auth
    ['POST', '#^/api/auth/login$#', 'routes/auth.php', 'handleLogin'],
    ['GET', '#^/api/auth/verify$#', 'routes/auth.php', 'handleVerify'],
    ['POST', '#^/api/auth/logout$#', 'routes/auth.php', 'handleLogout'],
    ['GET', '#^/api/auth/users$#', 'routes/auth.php', 'handleGetUsers'],
    ['POST', '#^/api/auth/change-password$#', 'routes/auth.php', 'handleChangePassword'],
    
    // Settings
    ['GET', '#^/api/app-settings$#', 'routes/settings.php', 'handleGetSettings'],
    ['PUT', '#^/api/app-settings$#', 'routes/settings.php', 'handleUpdateSettings'],
    ['GET', '#^/api/app-settings/disbursement$#', 'routes/settings.php', 'handleGetDisbursementRules'],
    ['POST', '#^/api/app-settings/disbursement$#', 'routes/settings.php', 'handleSaveDisbursementRule'],
    ['DELETE', '#^/api/app-settings/disbursement/(\d+)$#', 'routes/settings.php', 'handleDeleteDisbursementRule'],
    
    // Customers
    ['GET', '#^/api/customers$#', 'routes/customers.php', 'handleGetCustomers'],
    ['GET', '#^/api/customers/search$#', 'routes/customers.php', 'handleSearchCustomers'],
    ['GET', '#^/api/customers/(\d+)/chit-history$#', 'routes/customers.php', 'handleGetCustomerChitHistory'],
    ['POST', '#^/api/customers$#', 'routes/customers.php', 'handleCreateCustomer'],
    ['PUT', '#^/api/customers/(\d+)$#', 'routes/customers.php', 'handleUpdateCustomer'],
    ['DELETE', '#^/api/customers/(\d+)$#', 'routes/customers.php', 'handleDeleteCustomer'],
    
    // Nominees
    ['GET', '#^/api/nominees$#', 'routes/nominees.php', 'handleGetNomineesSummary'],
    ['GET', '#^/api/nominees/customers$#', 'routes/nominees.php', 'handleGetNomineeCustomers'],
    
    // Loans
    ['GET', '#^/api/loans$#', 'routes/loans.php', 'handleGetLoans'],
    ['GET', '#^/api/loans/search$#', 'routes/loans.php', 'handleSearchLoans'],
    ['GET', '#^/api/loans/by-nominee$#', 'routes/loans.php', 'handleGetLoansByNominee'],
    ['GET', '#^/api/loans/(\d+)$#', 'routes/loans.php', 'handleGetLoanById'],
    ['POST', '#^/api/loans$#', 'routes/loans.php', 'handleCreateLoan'],
    ['PUT', '#^/api/loans/(\d+)$#', 'routes/loans.php', 'handleUpdateLoan'],
    ['POST', '#^/api/loans/(\d+)/disburse$#', 'routes/loans.php', 'handleDisburseLoan'],
    ['GET', '#^/api/loans/(\d+)/disbursements$#', 'routes/loans.php', 'handleGetLoanDisbursements'],
    ['PUT', '#^/api/loans/disbursements/(\d+)$#', 'routes/loans.php', 'handleUpdateLoanDisbursement'],
    ['DELETE', '#^/api/loans/disbursements/(\d+)$#', 'routes/loans.php', 'handleDeleteLoanDisbursement'],
    ['PUT', '#^/api/loans/(\d+)/excess-balance$#', 'routes/loans.php', 'handleUpdateExcessBalance'],
    ['DELETE', '#^/api/loans/(\d+)$#', 'routes/loans.php', 'handleDeleteLoan'],
    
    // Collections
    ['GET', '#^/api/collections/bulk-summary$#', 'routes/collections.php', 'handleGetBulkSummary'],
    ['GET', '#^/api/collections/receipt$#', 'routes/collections.php', 'handleGetCollectionReceipt'],
    ['GET', '#^/api/collections/cancelled$#', 'routes/collections.php', 'handleGetCancelledCollections'],
    ['POST', '#^/api/collections$#', 'routes/collections.php', 'handleCreateCollection'],
    ['POST', '#^/api/collections/bulk$#', 'routes/collections.php', 'handleBulkCreateCollection'],
    ['POST', '#^/api/collections/(\d+)/restore$#', 'routes/collections.php', 'handleRestoreCollection'],
    ['POST', '#^/api/collections/bulk/([A-Za-z0-9\-]+)/restore$#', 'routes/collections.php', 'handleRestoreBulkCollection'],
    ['PUT', '#^/api/collections/(\d+)$#', 'routes/collections.php', 'handleUpdateCollection'],
    ['PUT', '#^/api/collections/bulk/([A-Za-z0-9\-]+)$#', 'routes/collections.php', 'handleUpdateBulkCollection'],
    ['DELETE', '#^/api/collections/(\d+)$#', 'routes/collections.php', 'handleDeleteCollection'],
    ['DELETE', '#^/api/collections/bulk/([A-Za-z0-9\-]+)$#', 'routes/collections.php', 'handleDeleteBulkCollection'],
    
    // Dashboard
    ['GET', '#^/api/dashboard/stats$#', 'routes/dashboard.php', 'handleGetDashboardStats'],
    
    // Reports
    ['GET', '#^/api/reports/collected$#', 'routes/reports.php', 'handleGetCollectedReport'],
    ['GET', '#^/api/reports/customer-collected$#', 'routes/reports.php', 'handleGetCustomerCollectedReport'],
    ['GET', '#^/api/reports/nominee-collected$#', 'routes/reports.php', 'handleGetNomineeCollectedReport'],

    // Recycle Bin
    ['GET', '#^/api/recycle-bin$#', 'routes/recycle_bin.php', 'handleGetRecycleBin'],
    ['GET', '#^/api/recycle-bin/(\d+)$#', 'routes/recycle_bin.php', 'handleGetRecycleBinItem'],
    ['POST', '#^/api/recycle-bin/loans/(\d+)$#', 'routes/recycle_bin.php', 'handleMoveLoanToRecycleBin'],
    ['POST', '#^/api/recycle-bin/(\d+)/restore$#', 'routes/recycle_bin.php', 'handleRestoreFromRecycleBin'],
    ['GET', '#^/api/reports/pending$#', 'routes/reports.php', 'handleGetPendingReport'],
    ['GET', '#^/api/reports/pending-summary$#', 'routes/reports.php', 'handleGetPendingSummaryReport'],
    ['GET', '#^/api/reports/audit-logs$#', 'routes/reports.php', 'handleGetAuditLogs'],
];

// Helper to get raw request JSON body inputs
function getJsonBody() {
    $input = file_get_contents('php://input');
    return json_decode($input, true) ?: [];
}

// Authentication check helper
function getAuthPayload() {
    $authHeader = '';
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (isset($headers['Authorization'])) {
            $authHeader = $headers['Authorization'];
        } elseif (isset($headers['authorization'])) {
            $authHeader = $headers['authorization'];
        }
    }
    if (empty($authHeader) && isset($_SERVER['HTTP_AUTHORIZATION'])) {
        $authHeader = $_SERVER['HTTP_AUTHORIZATION'];
    }
    
    if (empty($authHeader)) {
        http_response_code(401);
        echo json_encode(["error" => "No token provided"]);
        exit;
    }
    
    $parts = explode(' ', $authHeader);
    $token = count($parts) === 2 ? $parts[1] : $authHeader;
    
    require_once __DIR__ . '/utils/auth.php';
    $payload = JWT::verify($token);
    
    if (!$payload) {
        http_response_code(401);
        echo json_encode(["error" => "Invalid or expired token"]);
        exit;
    }

    // Check if token matches active last_token in database
    require_once __DIR__ . '/config/db.php';
    try {
        $pdo = getDbConnection();
        $stmt = $pdo->prepare("SELECT last_token FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$payload['userId']]);
        $userRow = $stmt->fetch();
        if (!$userRow || empty($userRow['last_token']) || $userRow['last_token'] !== $token) {
            http_response_code(401);
            echo json_encode(["error" => "Session expired or logged out"]);
            exit;
        }
    } catch (Throwable $e) {
        // Ignore session verification failure if table structure is still initializing
    }
    
    return $payload;
}

// Match Request with Router Patterns
$routeMatched = false;
foreach ($routes as $route) {
    list($routeMethod, $pattern, $file, $function) = $route;
    if ($method === $routeMethod && preg_match($pattern, $requestUri, $matches)) {
        array_shift($matches); // shift off full match
        
        try {
            require_once __DIR__ . '/' . $file;
            call_user_func_array($function, $matches);
        } catch (Throwable $e) {
            error_log("Unhandled error in {$function}: " . $e->getMessage() . " @ " . $e->getFile() . ":" . $e->getLine());
            http_response_code(500);
            echo json_encode(["error" => "Server error. Please try again or contact support."]);
        }
        $routeMatched = true;
        break;
    }
}

if (!$routeMatched) {
    http_response_code(404);
    echo json_encode(["error" => "Endpoint not found: $method $requestUri"]);
}
