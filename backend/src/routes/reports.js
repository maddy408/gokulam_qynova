const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// GET /api/reports/collected
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all')
router.get('/collected', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, customerId, staffId } = req.query;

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
      baseWhere += ' AND l.loan_type = ?';
      params.push(loanType);
    }
    if (customerId) {
      baseWhere += ' AND cust.id = ?';
      params.push(customerId);
    }
    if (staffId) {
      baseWhere += ' AND c.created_by = ?';
      params.push(staffId);
    }

    if (page && limit) {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 10;
      const offset = (p - 1) * l;

      const countQuery = `
        SELECT COUNT(*) as total
        FROM collections c
        JOIN loans l ON c.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        ${baseWhere}
      `;
      const [[{ total }]] = await db.query(countQuery, params);

      const dataQuery = `
        SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, u.name as collector_name
        FROM collections c
        JOIN loans l ON c.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        LEFT JOIN users u ON c.created_by = u.id
        ${baseWhere}
        ORDER BY c.payment_date DESC, c.id DESC
        LIMIT ? OFFSET ?
      `;
      const [rows] = await db.query(dataQuery, [...params, l, offset]);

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

      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }

    const dataQuery = `
      SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, u.name as collector_name
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON c.created_by = u.id
      ${baseWhere}
      ORDER BY c.payment_date DESC, c.id DESC
    `;
    const [rows] = await db.query(dataQuery, params);
    res.json(rows);
  } catch (err) {
    console.error('Collected report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/pending
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all')
router.get('/pending', auth, async (req, res) => {
  const { startDate, endDate, loanType, page, limit, customerId, staffId } = req.query;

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
      baseWhere += ' AND l.loan_type = ?';
      params.push(loanType);
    }
    if (customerId) {
      baseWhere += ' AND cust.id = ?';
      params.push(customerId);
    }
    if (staffId) {
      baseWhere += ' AND l.created_by = ?';
      params.push(staffId);
    }

    if (page && limit) {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 10;
      const offset = (p - 1) * l;

      const countQuery = `
        SELECT COUNT(*) as total
        FROM emi_schedules es
        JOIN loans l ON es.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        ${baseWhere}
      `;
      const [[{ total }]] = await db.query(countQuery, params);

      const dataQuery = `
        SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, u.name as disbursed_by_name
        FROM emi_schedules es
        JOIN loans l ON es.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        LEFT JOIN users u ON l.created_by = u.id
        ${baseWhere}
        ORDER BY es.due_date ASC, es.id ASC
        LIMIT ? OFFSET ?
      `;
      const [rows] = await db.query(dataQuery, [...params, l, offset]);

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

      return res.json({
        data: rows,
        total: total,
        summary: summary
      });
    }

    const dataQuery = `
      SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, u.name as disbursed_by_name
      FROM emi_schedules es
      JOIN loans l ON es.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON l.created_by = u.id
      ${baseWhere}
      ORDER BY es.due_date ASC, es.id ASC
    `;
    const [rows] = await db.query(dataQuery, params);
    res.json(rows);
  } catch (err) {
    console.error('Pending report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/audit-logs
router.get('/audit-logs', auth, async (req, res) => {
  const { page, limit } = req.query;

  try {
    const unionQuery = `
      SELECT 
        'Customer Registered' as action_type,
        c.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')') as details
      FROM customers c
      LEFT JOIN users u ON c.created_by = u.id

      UNION ALL

      SELECT 
        'Loan Disbursed' as action_type,
        l.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Disbursed loan ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name) as details
      FROM loans l
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON l.created_by = u.id

      UNION ALL

      SELECT 
        'Payment Collected' as action_type,
        col.created_at as action_date,
        IFNULL(u.name, 'System') as staff_name,
        CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code) as details
      FROM collections col
      JOIN loans l ON col.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON col.created_by = u.id
    `;

    if (page && limit) {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 10;
      const offset = (p - 1) * l;

      // Count query
      const countQuery = `SELECT COUNT(*) as total FROM (${unionQuery}) as combined`;
      const [[{ total }]] = await db.query(countQuery);

      // Data query
      const dataQuery = `${unionQuery} ORDER BY action_date DESC LIMIT ? OFFSET ?`;
      const [rows] = await db.query(dataQuery, [l, offset]);

      return res.json({
        data: rows,
        total: total
      });
    }

    const dataQuery = `${unionQuery} ORDER BY action_date DESC LIMIT 100`;
    const [rows] = await db.query(dataQuery);
    res.json(rows);
  } catch (err) {
    console.error('Audit logs query error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
