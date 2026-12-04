const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// GET /api/reports/collected
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all'), search, customerId, staffId, nomineeFilter, sortBy, sortOrder
router.get('/collected', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, customerId, staffId, search, nomineeFilter, sortBy, sortOrder } = req.query;

  try {
    let baseWhere = ' WHERE 1=1';
    const params = [];

    if (startDate) {
      baseWhere += ' AND c.payment_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      baseWhere += ' AND c.payment_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      if (loanType === 'weekly_80') {
        baseWhere += " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
      } else if (loanType === 'weekly') {
        baseWhere += " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
      } else {
        baseWhere += ' AND l.loan_type = ?';
        params.push(loanType);
      }
    }
    if (customerId) {
      baseWhere += ' AND cust.id = ?';
      params.push(customerId);
    }
    if (staffId) {
      baseWhere += ' AND c.created_by = ?';
      params.push(staffId);
    }
    if (search) {
      baseWhere += ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }
    if (nomineeFilter === 'with') {
      baseWhere += ' AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != \'\'))';
    } else if (nomineeFilter === 'without') {
      baseWhere += ' AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = \'\'))';
    }

    const sortMap = {
      created_at: 'c.created_at',
      payment_date: 'c.payment_date',
      customer_name: 'cust.name',
      customer_code: 'cust.customer_code',
      loan_code: 'l.loan_code',
      loan_type: 'l.loan_type',
      amount_received: 'c.amount_received',
      payment_mode: 'c.payment_mode',
      collector_name: 'u.name'
    };

    const orderCol = sortMap[sortBy] || 'c.created_at';
    const orderDir = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const orderClause = (orderCol === 'c.created_at')
      ? `ORDER BY c.created_at ${orderDir}, c.id ${orderDir}`
      : ((sortBy === 'loan_code' || orderCol === 'l.loan_code')
        ? `ORDER BY LENGTH(l.loan_code) ${orderDir}, l.loan_code ${orderDir}, c.created_at ASC, c.id ASC`
        : `ORDER BY ${orderCol} ${orderDir}, c.created_at ASC, c.id ASC`);

    const countQuery = `
      SELECT COUNT(*) as total
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      ${baseWhere}
    `;
    const [[{ total }]] = await db.query(countQuery, params);

    const sumQuery = `
      SELECT 
        COALESCE(SUM(c.amount_received), 0) as totalCollected,
        COALESCE(SUM(c.amount_cash), 0) as totalCash,
        COALESCE(SUM(c.amount_upi), 0) as totalUpi
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      ${baseWhere}
    `;
    const [[summary]] = await db.query(sumQuery, params);

    let dataQuery = `
      SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as collector_name
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN customers nom ON cust.nominee_id = nom.id
      LEFT JOIN users u ON c.created_by = u.id
      ${baseWhere}
      ${orderClause}
    `;

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      dataQuery += ' LIMIT ? OFFSET ?';
      const [rows] = await db.query(dataQuery, [...params, l, offset]);

      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }

    const [rows] = await db.query(dataQuery, params);
    if (page || limit) {
      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }
    res.json(rows);
  } catch (err) {
    console.error('Collected report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/nominee-collected
router.get('/nominee-collected', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, search, sortBy, sortOrder } = req.query;

  try {
    let baseWhere = " WHERE c.is_deleted = 0 AND l.is_deleted = 0 AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND TRIM(cust.nominee_name) != ''))";
    const params = [];

    if (startDate) {
      baseWhere += ' AND c.payment_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      baseWhere += ' AND c.payment_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      if (loanType === 'weekly_80') {
        baseWhere += " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
      } else if (loanType === 'weekly') {
        baseWhere += " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
      } else {
        baseWhere += ' AND l.loan_type = ?';
        params.push(loanType);
      }
    }
    if (search) {
      baseWhere += ' AND (COALESCE(nom.name, cust.nominee_name) LIKE ? OR nom.mobile LIKE ? OR cust.name LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    const sortMap = {
      created_at: 'MIN(c.created_at)',
      nominee_name: 'nominee_name',
      nominee_mobile: 'nominee_mobile',
      total_amount_paid: 'total_amount_paid',
      total_cash: 'total_cash',
      total_upi: 'total_upi',
      last_payment_date: 'last_payment_date',
      total_customers_paid: 'total_customers_paid'
    };

    const orderCol = sortMap[sortBy] || 'MIN(c.created_at)';
    const orderDir = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const orderClause = (orderCol === 'MIN(c.created_at)')
      ? `ORDER BY MIN(c.created_at) ${orderDir}, MIN(c.id) ${orderDir}`
      : `ORDER BY ${orderCol} ${orderDir}, MIN(c.created_at) ASC, MIN(c.id) ASC`;

    const groupQuery = `
      SELECT 
        COALESCE(cust.nominee_id, LOWER(TRIM(cust.nominee_name))) AS nominee_key,
        cust.nominee_id,
        COALESCE(nom.name, cust.nominee_name) AS nominee_name,
        COALESCE(nom.mobile, '') AS nominee_mobile,
        COALESCE(nom.customer_code, '') AS nominee_code,
        COUNT(DISTINCT cust.id) AS total_customers_paid,
        COUNT(c.id) AS payment_count,
        COALESCE(SUM(c.amount_received), 0) AS total_amount_paid,
        COALESCE(SUM(c.amount_cash), 0) AS total_cash,
        COALESCE(SUM(c.amount_upi), 0) AS total_upi,
        MAX(c.payment_date) AS last_payment_date
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN customers nom ON cust.nominee_id = nom.id
      ${baseWhere}
      GROUP BY nominee_key, cust.nominee_id, nominee_name, nominee_mobile, nominee_code
      HAVING total_amount_paid > 0
      ${orderClause}
    `;

    const [allRows] = await db.query(groupQuery, params);

    let totalCollectedAmount = 0;
    let totalCash = 0;
    let totalUpi = 0;

    allRows.forEach(r => {
      r.total_customers_paid = parseInt(r.total_customers_paid || 0);
      r.payment_count = parseInt(r.payment_count || 0);
      r.total_amount_paid = parseFloat(r.total_amount_paid || 0);
      r.total_cash = parseFloat(r.total_cash || 0);
      r.total_upi = parseFloat(r.total_upi || 0);

      totalCollectedAmount += r.total_amount_paid;
      totalCash += r.total_cash;
      totalUpi += r.total_upi;
    });

    const summary = {
      totalPayingNominees: allRows.length,
      totalCollectedAmount,
      totalCash,
      totalUpi
    };

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      const pagedRows = allRows.slice(offset, offset + l);

      return res.json({
        data: pagedRows,
        total: allRows.length,
        summary
      });
    }

    res.json({
      data: allRows,
      total: allRows.length,
      summary
    });
  } catch (err) {
    console.error('Nominee collected report error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/pending
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all'), search, customerId, staffId, nomineeFilter, sortBy, sortOrder
router.get('/pending', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, customerId, staffId, search, nomineeFilter, sortBy, sortOrder } = req.query;

  try {
    let baseWhere = ' WHERE es.status != \'paid\'';
    const params = [];

    if (startDate) {
      baseWhere += ' AND es.due_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      baseWhere += ' AND es.due_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      if (loanType === 'weekly_80') {
        baseWhere += " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
      } else if (loanType === 'weekly') {
        baseWhere += " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
      } else {
        baseWhere += ' AND l.loan_type = ?';
        params.push(loanType);
      }
    }
    if (customerId) {
      baseWhere += ' AND cust.id = ?';
      params.push(customerId);
    }
    if (staffId) {
      baseWhere += ' AND l.created_by = ?';
      params.push(staffId);
    }
    if (search) {
      baseWhere += ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }
    if (nomineeFilter === 'with') {
      baseWhere += ' AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != \'\'))';
    } else if (nomineeFilter === 'without') {
      baseWhere += ' AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = \'\'))';
    }

    const sortMap = {
      due_date: 'es.due_date',
      customer_name: 'cust.name',
      customer_code: 'cust.customer_code',
      loan_code: 'l.loan_code',
      loan_type: 'l.loan_type',
      installment_number: 'es.installment_number',
      amount_due: 'es.amount_due',
      amount_paid: 'es.amount_paid',
      disbursed_by_name: 'u.name'
    };

    const orderCol = sortMap[sortBy] || 'l.loan_code';
    const orderDir = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const orderClause = (sortBy === 'loan_code' || orderCol === 'l.loan_code')
      ? `ORDER BY LENGTH(l.loan_code) ${orderDir}, l.loan_code ${orderDir}, es.id ASC`
      : `ORDER BY ${orderCol} ${orderDir}, es.id ASC`;

    const countQuery = `
      SELECT COUNT(*) as total
      FROM emi_schedules es
      JOIN loans l ON es.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      ${baseWhere}
    `;
    const [[{ total }]] = await db.query(countQuery, params);

    const sumQuery = `
      SELECT 
        COALESCE(SUM(es.amount_due - es.amount_paid), 0) as totalOutstanding,
        COALESCE(SUM(es.amount_due), 0) as totalDue,
        COALESCE(SUM(es.amount_paid), 0) as totalPaid
      FROM emi_schedules es
      JOIN loans l ON es.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      ${baseWhere}
    `;
    const [[summary]] = await db.query(sumQuery, params);

    let dataQuery = `
      SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as disbursed_by_name
      FROM emi_schedules es
      JOIN loans l ON es.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN customers nom ON cust.nominee_id = nom.id
      LEFT JOIN users u ON l.created_by = u.id
      ${baseWhere}
      ${orderClause}
    `;

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      dataQuery += ' LIMIT ? OFFSET ?';
      const [rows] = await db.query(dataQuery, [...params, l, offset]);

      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }

    const [rows] = await db.query(dataQuery, params);
    if (page || limit) {
      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }
    res.json(rows);
  } catch (err) {
    console.error('Pending report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/audit-logs
router.get('/audit-logs', auth, async (req, res) => {
  const { page, limit, search, sortBy, sortOrder, startDate, endDate, status, staffId } = req.query;

  try {
    const unionQuery = `
      SELECT 
        a.action_type,
        a.action_date,
        IFNULL(u.name, 'System') as staff_name,
        a.details,
        a.user_id as user_id
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id

      UNION ALL

      SELECT 
        'Customer Registered' as action_type,
        c.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')') as details,
        c.created_by as user_id
      FROM customers c
      LEFT JOIN users u ON c.created_by = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM audit_logs al 
        WHERE al.action_type = 'Customer Registered' 
          AND al.details = CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')')
      )

      UNION ALL

      SELECT 
        'Loan Agreement Created' as action_type,
        l.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name) as details,
        l.created_by as user_id
      FROM loans l
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON l.created_by = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM audit_logs al 
        WHERE al.action_type = 'Loan Agreement Created' 
          AND al.details = CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name)
      )

      UNION ALL

      SELECT 
        'Loan Disbursed' as action_type,
        l.updated_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')') as details,
        l.updated_by as user_id
      FROM loans l
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON l.updated_by = u.id
      WHERE l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM audit_logs al 
          WHERE al.action_type = 'Loan Disbursed' 
            AND al.details = CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')')
        )

      UNION ALL

      SELECT 
        'Payment Collected' as action_type,
        col.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code) as details,
        col.created_by as user_id
      FROM collections col
      JOIN loans l ON col.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON col.created_by = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM audit_logs al 
        WHERE al.action_type = 'Payment Collected' 
          AND al.details = CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code)
      )
    `;

    let outerWhere = ' WHERE 1=1';
    const params = [];

    if (startDate) {
      outerWhere += ' AND DATE(combined.action_date) >= ?';
      params.push(startDate);
    }
    if (endDate) {
      outerWhere += ' AND DATE(combined.action_date) <= ?';
      params.push(endDate);
    }
    if (status && status !== 'all') {
      const sLower = status.toLowerCase();
      if (sLower === 'created') {
        outerWhere += " AND (combined.action_type LIKE '%Create%' OR combined.action_type LIKE '%Add%' OR combined.action_type LIKE '%Register%' OR combined.action_type LIKE '%Collected%' OR combined.action_type LIKE '%Disbursed%')";
      } else if (sLower === 'updated') {
        outerWhere += " AND (combined.action_type LIKE '%Update%' OR combined.action_type LIKE '%Edit%')";
      } else if (sLower === 'deleted') {
        outerWhere += " AND (combined.action_type LIKE '%Delete%' OR combined.action_type LIKE '%Cancel%')";
      } else {
        outerWhere += ' AND combined.action_type LIKE ?';
        params.push(`%${status}%`);
      }
    }
    if (staffId) {
      outerWhere += ' AND combined.user_id = ?';
      params.push(staffId);
    }
    if (search) {
      outerWhere += ' AND (combined.action_type LIKE ? OR combined.staff_name LIKE ? OR combined.details LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    const sortMap = {
      action_date: 'combined.action_date',
      action_type: 'combined.action_type',
      staff_name: 'combined.staff_name',
      details: 'combined.details'
    };

    const orderCol = sortMap[sortBy] || 'combined.action_date';
    const orderDir = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const orderClause = `ORDER BY ${orderCol} ${orderDir}`;

    const countQuery = `SELECT COUNT(*) as total FROM (${unionQuery}) as combined ${outerWhere}`;
    const [[{ total }]] = await db.query(countQuery, params);

    let dataQuery = `SELECT * FROM (${unionQuery}) as combined ${outerWhere} ${orderClause}`;

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      dataQuery += ' LIMIT ? OFFSET ?';
      const [rows] = await db.query(dataQuery, [...params, l, offset]);

      return res.json({
        data: rows,
        total: total
      });
    }

    const [rows] = await db.query(dataQuery, params);
    if (page || limit) {
      return res.json({
        data: rows,
        total: total
      });
    }
    res.json(rows);
  } catch (err) {
    console.error('Audit logs query error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/customer-collected
router.get('/customer-collected', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, customerId, staffId, search, nomineeFilter, sortBy, sortOrder } = req.query;

  try {
    let baseWhere = ' WHERE c.is_deleted = 0 AND l.is_deleted = 0';
    const params = [];

    if (startDate) {
      baseWhere += ' AND c.payment_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      baseWhere += ' AND c.payment_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      if (loanType === 'weekly_80') {
        baseWhere += " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
      } else if (loanType === 'weekly') {
        baseWhere += " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
      } else {
        baseWhere += ' AND l.loan_type = ?';
        params.push(loanType);
      }
    }
    if (customerId) {
      baseWhere += ' AND cust.id = ?';
      params.push(customerId);
    }
    if (staffId) {
      baseWhere += ' AND c.created_by = ?';
      params.push(staffId);
    }
    if (search) {
      baseWhere += ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }
    if (nomineeFilter === 'with') {
      baseWhere += " AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != ''))";
    } else if (nomineeFilter === 'without') {
      baseWhere += " AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = ''))";
    }

    const sortMap = {
      created_at: 'MIN(c.created_at)',
      loan_code: 'MIN(l.loan_code)',
      customer_name: 'cust.name',
      customer_code: 'cust.customer_code',
      mobile: 'cust.mobile',
      total_amount_paid: 'total_amount_paid',
      total_cash: 'total_cash',
      total_upi: 'total_upi',
      last_payment_date: 'last_payment_date'
    };

    const orderCol = sortMap[sortBy] || 'MIN(c.created_at)';
    const orderDir = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const orderClause = (orderCol === 'MIN(c.created_at)')
      ? `ORDER BY MIN(c.created_at) ${orderDir}, MIN(c.id) ${orderDir}`
      : ((sortBy === 'loan_code' || orderCol === 'MIN(l.loan_code)')
        ? `ORDER BY LENGTH(MIN(l.loan_code)) ${orderDir}, MIN(l.loan_code) ${orderDir}, MIN(c.created_at) ASC, MIN(c.id) ASC`
        : `ORDER BY ${orderCol} ${orderDir}, MIN(c.created_at) ASC, MIN(c.id) ASC`);

    const groupQuery = `
      SELECT 
        cust.id as customer_id,
        cust.name as customer_name,
        cust.customer_code,
        cust.mobile,
        cust.aadhaar_number,
        COALESCE(cust.nominee_name, nom.name) as nominee_name,
        GROUP_CONCAT(DISTINCT l.loan_code ORDER BY l.loan_code ASC SEPARATOR ', ') as loan_code,
        GROUP_CONCAT(DISTINCT l.loan_type ORDER BY l.loan_type ASC SEPARATOR ', ') as loan_type,
        COALESCE(SUM(c.amount_received), 0) as total_amount_paid,
        COALESCE(SUM(c.amount_cash), 0) as total_cash,
        COALESCE(SUM(c.amount_upi), 0) as total_upi,
        COALESCE(SUM(c.document_charges), 0) as total_document_charges,
        MAX(c.payment_date) as last_payment_date,
        COUNT(c.id) as payment_count
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN customers nom ON cust.nominee_id = nom.id
      ${baseWhere}
      GROUP BY cust.id
      HAVING total_amount_paid > 0
      ${orderClause}
    `;

    const [allRows] = await db.query(groupQuery, params);

    const totalPaidCustomers = allRows.length;
    let totalCollectedAmount = 0;
    let totalCash = 0;
    let totalUpi = 0;
    let totalDocumentCharges = 0;

    allRows.forEach(row => {
      row.total_amount_paid = parseFloat(row.total_amount_paid || 0);
      row.total_cash = parseFloat(row.total_cash || 0);
      row.total_upi = parseFloat(row.total_upi || 0);
      row.total_document_charges = parseFloat(row.total_document_charges || 0);
      row.payment_count = parseInt(row.payment_count || 0);

      totalCollectedAmount += row.total_amount_paid;
      totalCash += row.total_cash;
      totalUpi += row.total_upi;
      totalDocumentCharges += row.total_document_charges;
    });

    const summary = {
      totalPaidCustomers,
      totalCollectedAmount,
      totalCash,
      totalUpi,
      totalDocumentCharges
    };

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;
      const pagedRows = allRows.slice(offset, offset + l);

      return res.json({
        data: pagedRows,
        total: allRows.length,
        summary
      });
    }

    return res.json({
      data: allRows,
      total: allRows.length,
      summary
    });
  } catch (err) {
    console.error('Error in customer-collected report:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
