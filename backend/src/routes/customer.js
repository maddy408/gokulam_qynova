const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// POST /api/customers
router.post('/', auth, async (req, res) => {
  const { name, mobile, address, check_numbers, customer_type = 'default', nominee_id, nominee_name, aadhaar_number } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Name is mandatory' });
  }

  try {
    // Generate customer code (auto-generate based on last insert ID or total count)
    const [lastCustomer] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
    const nextId = lastCustomer.length > 0 ? lastCustomer[0].id + 1 : 1;
    const customer_code = `GFCUST${String(nextId).padStart(4, '0')}`;

    let finalNomineeId = nominee_id ? parseInt(nominee_id) : null;
    let finalNomineeName = nominee_name ? String(nominee_name).trim() : null;

    if (!finalNomineeId && finalNomineeName) {
      const [existingNom] = await db.query('SELECT id, name FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_deleted = 0 LIMIT 1', [finalNomineeName]);
      if (existingNom.length > 0) {
        finalNomineeId = existingNom[0].id;
        finalNomineeName = existingNom[0].name;
      } else {
        const [lastNom] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
        const nId = lastNom.length > 0 ? lastNom[0].id + 1 : 1;
        const nCode = `GFCUST${String(nId).padStart(4, '0')}`;
        const [insNom] = await db.query(
          'INSERT INTO customers (customer_code, name, mobile, customer_type, created_by) VALUES (?, ?, "", "special", ?)',
          [nCode, finalNomineeName, req.userId]
        );
        finalNomineeId = insNom.insertId;
      }
    }

    if (finalNomineeId) {
      await db.query('UPDATE customers SET customer_type = "special" WHERE id = ?', [finalNomineeId]);
    }

    const finalCustomerType = (customer_type === 'special') ? 'special' : 'normal';

    const [result] = await db.query(
      `INSERT INTO customers (customer_code, name, mobile, address, check_numbers, customer_type, nominee_id, nominee_name, aadhaar_number, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [customer_code, name, mobile || '', address || null, check_numbers || null, finalCustomerType, finalNomineeId, finalNomineeName, aadhaar_number || null, req.userId]
    );

    // Write to audit log
    await logActivity(
      db,
      req.userId,
      'Customer Registered',
      `Registered customer ${name} (${customer_code}) as ${finalCustomerType} customer`
    );

    res.json({
      message: 'Customer created successfully',
      customer: {
        id: result.insertId,
        customer_code,
        name,
        mobile,
        address,
        check_numbers,
        customer_type: finalCustomerType,
        nominee_id: finalNomineeId,
        nominee_name: finalNomineeName,
        aadhaar_number: aadhaar_number || null
      }
    });
  } catch (err) {
    console.error('Customer creation error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/customers
router.get('/', auth, async (req, res) => {
  const { page, limit, search, nomineeFilter, sortBy, sortOrder } = req.query;

  try {
    let baseWhere = 'WHERE c.is_deleted = 0';
    const params = [];

    const normalizedSearch = search ? String(search).trim().replace(/\s+/g, ' ') : '';
    if (normalizedSearch) {
      baseWhere += ' AND (LOWER(TRIM(c.name)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.mobile, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.customer_code, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.aadhaar_number, \'\'))) LIKE LOWER(?) OR EXISTS (SELECT 1 FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0 AND LOWER(TRIM(l.loan_code)) LIKE LOWER(?)))';
      const s = `%${normalizedSearch}%`;
      params.push(s, s, s, s, s);
    }

    if (nomineeFilter === 'with') {
      baseWhere += ' AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != \'\'))';
    } else if (nomineeFilter === 'without') {
      baseWhere += ' AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = \'\'))';
    }

    const sortMap = {
      customer_code: 'c.customer_code',
      name: 'c.name',
      mobile: 'c.mobile',
      address: 'c.address',
      nominee_name: 'COALESCE(c.nominee_name, n.name)',
      created_at: 'c.created_at'
    };

    const orderCol = sortMap[sortBy] || 'c.name';
    const orderDir = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const orderClause = `ORDER BY ${orderCol} ${orderDir}`;

    const [[{ total }]] = await db.query(`SELECT COUNT(*) as total FROM customers c ${baseWhere}`, params);

    let querySql = `SELECT c.*, COALESCE(c.nominee_name, n.name) AS nominee_name, n.mobile AS nominee_mobile,
                    (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes 
                    FROM customers c 
                    LEFT JOIN customers n ON c.nominee_id = n.id 
                    ${baseWhere} 
                    ${orderClause}`;

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      querySql += ' LIMIT ? OFFSET ?';
      const [rows] = await db.query(querySql, [...params, l, offset]);
      return res.json({
        data: rows,
        total: total
      });
    }

    const [rows] = await db.query(querySql, params);
    if (page || limit) {
      return res.json({
        data: rows,
        total: total
      });
    }
    res.json(rows);
  } catch (err) {
    console.error('Fetch customers error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT /api/customers/:id
router.put('/:id', auth, async (req, res) => {
  const { id } = req.params;
  const { name, mobile, address, check_numbers, customer_type, nominee_id, nominee_name, aadhaar_number } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Name is mandatory' });
  }

  try {
    const [existing] = await db.query('SELECT * FROM customers WHERE id = ? AND is_deleted = 0', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    let finalNomineeId = nominee_id ? parseInt(nominee_id) : null;
    let finalNomineeName = nominee_name ? String(nominee_name).trim() : null;

    if (!finalNomineeId && finalNomineeName) {
      const [existingNom] = await db.query('SELECT id, name FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_deleted = 0 LIMIT 1', [finalNomineeName]);
      if (existingNom.length > 0) {
        finalNomineeId = existingNom[0].id;
        finalNomineeName = existingNom[0].name;
      } else {
        const [lastNom] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
        const nId = lastNom.length > 0 ? lastNom[0].id + 1 : 1;
        const nCode = `GFCUST${String(nId).padStart(4, '0')}`;
        const [insNom] = await db.query(
          'INSERT INTO customers (customer_code, name, mobile, customer_type, created_by) VALUES (?, ?, "", "special", ?)',
          [nCode, finalNomineeName, req.userId]
        );
        finalNomineeId = insNom.insertId;
      }
    }

    if (finalNomineeId) {
      await db.query('UPDATE customers SET customer_type = "special" WHERE id = ?', [finalNomineeId]);
    }

    const finalCustomerType = (customer_type === 'special' || existing[0].customer_type === 'special') ? 'special' : 'normal';

    await db.query(
      `UPDATE customers 
       SET name = ?, mobile = ?, address = ?, check_numbers = ?, customer_type = ?, nominee_id = ?, nominee_name = ?, aadhaar_number = ?, updated_by = ?
       WHERE id = ?`,
      [name, mobile || '', address || null, check_numbers || null, finalCustomerType, finalNomineeId, finalNomineeName, aadhaar_number || null, req.userId, id]
    );

    // Audit Log
    await logActivity(
      db,
      req.userId,
      'Customer Updated',
      `Updated customer details for ${name} (${existing[0].customer_code})`
    );

    res.json({ message: 'Customer updated successfully' });
  } catch (err) {
    console.error('Customer update error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE /api/customers/:id
router.delete('/:id', auth, async (req, res) => {
  const { id } = req.params;
  const { cascade } = req.query; // 'true' or 'false'
  const isCascade = cascade === 'true';

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM customers WHERE id = ? AND is_deleted = 0', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Soft delete customer
    await conn.query('UPDATE customers SET is_deleted = 1, updated_by = ? WHERE id = ?', [req.userId, id]);

    let logMsg = `Soft deleted customer ${existing[0].name} (${existing[0].customer_code})`;

    if (isCascade) {
      // Find customer's loans
      const [loans] = await conn.query('SELECT id, loan_code FROM loans WHERE customer_id = ? AND is_deleted = 0', [id]);
      if (loans.length > 0) {
        const loanIds = loans.map(l => l.id);
        const loanCodes = loans.map(l => l.loan_code).join(', ');

        // Soft delete loans
        await conn.query('UPDATE loans SET is_deleted = 1, updated_by = ? WHERE customer_id = ?', [req.userId, id]);
        // Soft delete emi schedules
        await conn.query('UPDATE emi_schedules SET is_deleted = 1 WHERE loan_id IN (?)', [loanIds]);
        // Soft delete collections
        await conn.query('UPDATE collections SET is_deleted = 1 WHERE loan_id IN (?)', [loanIds]);

        logMsg += ` and all associated loans (${loanCodes}) & collections`;
      }
    }

    // Audit Log
    await logActivity(
      conn,
      req.userId,
      'Customer Deleted',
      logMsg
    );

    await conn.commit();
    res.json({ message: 'Customer deleted successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Customer delete error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// GET /api/customers/search?q=...&customer_type=...
// Case-insensitive search by customer name, mobile number, or customer code
router.get('/search', auth, async (req, res) => {
  const { q, customer_type, limit } = req.query;
  const normalizedQ = q ? String(q).trim().replace(/\s+/g, ' ') : '';
  if (!normalizedQ) {
    return res.json([]);
  }

  try {
    const likeTerm = `%${normalizedQ}%`;
    const prefixTerm = `${normalizedQ}%`;
    const maxRows = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);

    let whereClause = `
      WHERE c.is_deleted = 0
        AND (
          LOWER(TRIM(c.name)) LIKE LOWER(?)
          OR LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?)
          OR LOWER(TRIM(COALESCE(c.customer_code, ''))) LIKE LOWER(?)
        )
    `;
    const params = [likeTerm, likeTerm, likeTerm];

    if (customer_type && customer_type !== 'all') {
      whereClause += ' AND c.customer_type = ?';
      params.push(customer_type);
    }

    const sql = `
      SELECT
        c.id,
        c.customer_code,
        c.name,
        c.mobile,
        c.customer_type,
        COALESCE(c.nominee_name, nom.name) AS nominee_name
      FROM customers c
      LEFT JOIN customers nom ON c.nominee_id = nom.id
      ${whereClause}
      ORDER BY
        CASE
          WHEN LOWER(TRIM(c.name)) LIKE LOWER(?) THEN 0
          WHEN LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?) THEN 1
          ELSE 2
        END ASC,
        c.name ASC
      LIMIT ?
    `;

    const [rows] = await db.query(sql, [...params, prefixTerm, prefixTerm, maxRows]);
    res.json(rows);
  } catch (err) {
    console.error('Customer search error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/customers/:id/chit-history
// Read-only complete chit history for a single customer (all active + completed chits)
router.get('/:id/chit-history', auth, async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (!Number.isFinite(customerId) || customerId <= 0) {
    return res.status(400).json({ error: 'Invalid customer ID' });
  }

  try {
    // 1. Fetch customer details
    const [custRows] = await db.query(
      `SELECT
         c.id,
         c.customer_code,
         c.name,
         c.mobile,
         c.address,
         c.customer_type,
         c.aadhaar_number,
         c.created_at,
         COALESCE(c.nominee_name, nom.name) AS nominee_name,
         nom.mobile AS nominee_mobile
       FROM customers c
       LEFT JOIN customers nom ON c.nominee_id = nom.id
       WHERE c.id = ? AND c.is_deleted = 0`,
      [customerId]
    );

    if (custRows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }
    const customer = custRows[0];

    // 2. Fetch all chits (loans) for this customer with pre-aggregated schedule & collection metrics
    // Pre-aggregating emi_schedules and collections avoids Cartesian multiplication and duplicate rows
    const [chitRows] = await db.query(
      `SELECT
         l.id,
         l.customer_id,
         l.loan_code,
         l.loan_amount,
         l.emi_amount,
         l.agreement_emi,
         l.loan_type,
         l.no_of_count,
         l.start_date,
         l.status,
         l.completed_at,
         l.is_recycled,
         l.recycled_at,
         l.recycle_reason,
         COALESCE(l.original_status, l.status) AS resolved_status,
         l.disbursed_amount,
         l.disbursed_date,
         l.document_charges,
         l.excess_balance,
         l.disbursement_status,
         l.created_at AS joining_date,
         COALESCE(es_agg.total_installments, 0) AS total_installments,
         COALESCE(es_agg.paid_installments, 0) AS paid_installments,
         COALESCE(es_agg.partially_paid_installments, 0) AS partially_paid_installments,
         COALESCE(es_agg.unpaid_installments, 0) AS unpaid_installments,
         COALESCE(es_agg.total_due, 0) AS total_due,
         COALESCE(es_agg.total_paid, 0) AS total_paid,
         COALESCE(es_agg.pending_amount, 0) AS pending_amount,
         es_agg.expected_completion_date,
         es_agg.last_schedule_paid_date,
         col_agg.last_collection_date,
         COALESCE(col_agg.total_collected, 0) AS total_collected,
         COALESCE(col_agg.total_doc_charges_collected, 0) AS total_doc_charges_collected
       FROM loans l
       LEFT JOIN (
         SELECT
           loan_id,
           COUNT(*) AS total_installments,
           SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_installments,
           SUM(CASE WHEN status = 'partially_paid' THEN 1 ELSE 0 END) AS partially_paid_installments,
           SUM(CASE WHEN status != 'paid' THEN 1 ELSE 0 END) AS unpaid_installments,
           SUM(amount_due) AS total_due,
           SUM(amount_paid) AS total_paid,
           SUM(GREATEST(0, amount_due - amount_paid)) AS pending_amount,
           MAX(due_date) AS expected_completion_date,
           MAX(paid_date) AS last_schedule_paid_date
         FROM emi_schedules
         WHERE is_deleted = 0
           AND loan_id IN (SELECT id FROM loans WHERE customer_id = ? AND (is_deleted = 0 OR is_recycled = 1))
         GROUP BY loan_id
       ) es_agg ON es_agg.loan_id = l.id
       LEFT JOIN (
         SELECT
           loan_id,
           MAX(payment_date) AS last_collection_date,
           SUM(amount_received) AS total_collected,
           SUM(document_charges) AS total_doc_charges_collected
         FROM collections
         WHERE is_deleted = 0
           AND loan_id IN (SELECT id FROM loans WHERE customer_id = ? AND (is_deleted = 0 OR is_recycled = 1))
         GROUP BY loan_id
       ) col_agg ON col_agg.loan_id = l.id
       WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1)
       ORDER BY
         CASE WHEN l.status = 'active' THEN 0 ELSE 1 END ASC,
         l.start_date DESC,
         l.id DESC`,
      [customerId, customerId, customerId]
    );

    // 3. Fetch all payment history rows for this customer's chits
    const [paymentRows] = await db.query(
      `SELECT
         col.id,
         col.loan_id,
         col.emi_schedule_id,
         es.installment_number,
         col.amount_received,
         col.amount_cash,
         col.amount_upi,
         col.amount_excess,
         col.document_charges,
         col.payment_mode,
         col.payment_date,
         col.remarks,
         col.collection_group,
         col.paid_by_nominee_name,
         u.name AS collector_name
       FROM collections col
       INNER JOIN loans l ON col.loan_id = l.id
       LEFT JOIN emi_schedules es ON col.emi_schedule_id = es.id
       LEFT JOIN users u ON col.created_by = u.id
       WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1) AND col.is_deleted = 0
       ORDER BY col.payment_date DESC, col.id DESC`,
      [customerId]
    );

    // 4. Fetch all prize / disbursement records for this customer's chits
    const [disbursementRows] = await db.query(
      `SELECT
         ld.id,
         ld.loan_id,
         ld.disbursed_date,
         ld.disbursed_amount,
         ld.document_charges,
         ld.new_emi_amount,
         ld.remaining_balance,
         ld.remarks,
         u.name AS created_by_name
       FROM loan_disbursements ld
       INNER JOIN loans l ON ld.loan_id = l.id
       LEFT JOIN users u ON ld.created_by = u.id
       WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1) AND ld.is_deleted = 0
       ORDER BY ld.disbursed_date ASC, ld.id ASC`,
      [customerId]
    );

    // Group payments and disbursements by loan_id
    const paymentsByLoan = new Map();
    for (const p of paymentRows) {
      if (!paymentsByLoan.has(p.loan_id)) paymentsByLoan.set(p.loan_id, []);
      paymentsByLoan.get(p.loan_id).push({
        ...p,
        amount_received: parseFloat(p.amount_received || 0),
        amount_cash: parseFloat(p.amount_cash || 0),
        amount_upi: parseFloat(p.amount_upi || 0),
        amount_excess: parseFloat(p.amount_excess || 0),
        document_charges: parseFloat(p.document_charges || 0)
      });
    }

    const disbursementsByLoan = new Map();
    for (const d of disbursementRows) {
      if (!disbursementsByLoan.has(d.loan_id)) disbursementsByLoan.set(d.loan_id, []);
      disbursementsByLoan.get(d.loan_id).push({
        ...d,
        disbursed_amount: parseFloat(d.disbursed_amount || 0),
        document_charges: parseFloat(d.document_charges || 0),
        new_emi_amount: d.new_emi_amount !== null ? parseFloat(d.new_emi_amount) : null,
        remaining_balance: parseFloat(d.remaining_balance || 0)
      });
    }

    let completedChits = 0;
    let runningChits = 0;
    let pendingChits = 0;
    let totalPendingAmount = 0;

    const chits = chitRows.map((row) => {
      const effectiveStatus = row.resolved_status || row.status;
      const isCompleted = effectiveStatus === 'completed' || effectiveStatus === 'foreclosed';
      const pendingAmt = parseFloat(row.pending_amount || 0);
      const totalInst = parseInt(row.total_installments || 0, 10) || parseInt(row.no_of_count || 0, 10);
      const paidInst = parseInt(row.paid_installments || 0, 10);
      const unpaidInst = parseInt(row.unpaid_installments || 0, 10);

      if (isCompleted) {
        completedChits += 1;
      } else {
        runningChits += 1;
        if (pendingAmt > 0 || unpaidInst > 0) {
          pendingChits += 1;
        }
        totalPendingAmount += pendingAmt;
      }

      const actualCompletionDate = isCompleted
        ? (row.last_collection_date || row.last_schedule_paid_date || row.completed_at || null)
        : null;
      const expectedCompletionDate = !isCompleted
        ? (row.expected_completion_date || null)
        : null;

      return {
        id: row.id,
        loan_code: row.loan_code,
        loan_amount: parseFloat(row.loan_amount || 0),
        emi_amount: parseFloat(row.emi_amount || 0),
        agreement_emi: row.agreement_emi !== null ? parseFloat(row.agreement_emi) : null,
        loan_type: row.loan_type,
        no_of_count: parseInt(row.no_of_count || 0, 10),
        status: effectiveStatus,
        chit_status: isCompleted ? 'Completed' : 'Running',
        is_recycled: Boolean(row.is_recycled),
        recycled_at: row.recycled_at || null,
        recycle_reason: row.recycle_reason || null,
        joining_date: row.joining_date || null,
        actual_start_date: row.start_date || null,
        actual_completion_date: actualCompletionDate,
        expected_completion_date: expectedCompletionDate,
        total_installments: totalInst,
        paid_installments: paidInst,
        partially_paid_installments: parseInt(row.partially_paid_installments || 0, 10),
        unpaid_installments: unpaidInst,
        total_due: parseFloat(row.total_due || 0),
        total_paid: parseFloat(row.total_paid || 0),
        pending_amount: pendingAmt,
        total_collected: parseFloat(row.total_collected || 0),
        total_doc_charges_collected: parseFloat(row.total_doc_charges_collected || 0),
        disbursed_amount: row.disbursed_amount !== null ? parseFloat(row.disbursed_amount) : null,
        disbursed_date: row.disbursed_date || null,
        disbursement_status: row.disbursement_status || 'pending',
        excess_balance: parseFloat(row.excess_balance || 0),
        disbursements: disbursementsByLoan.get(row.id) || [],
        payments: paymentsByLoan.get(row.id) || []
      };
    });

    res.json({
      customer,
      summary: {
        total_chits: chits.length,
        completed_chits: completedChits,
        running_chits: runningChits,
        pending_chits: pendingChits,
        total_pending_amount: Number(totalPendingAmount.toFixed(2))
      },
      chits
    });
  } catch (err) {
    console.error('Fetch customer chit history error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
