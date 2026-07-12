const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// GET /api/reports/collected
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all')
router.get('/collected', auth, async (req, res) => {
  const { startDate, endDate, loanType } = req.query;

  try {
    let query = `
      SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, u.name as collector_name
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN users u ON c.created_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (startDate) {
      query += ' AND c.payment_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      query += ' AND c.payment_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      query += ' AND l.loan_type = ?';
      params.push(loanType);
    }

    query += ' ORDER BY c.payment_date DESC, c.id DESC';

    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('Collected report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/reports/pending
// Filters: startDate, endDate, loanType ('weekly', 'monthly', or 'all')
router.get('/pending', auth, async (req, res) => {
  const { startDate, endDate, loanType } = req.query;

  try {
    let query = `
      SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile
      FROM emi_schedules es
      JOIN loans l ON es.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      WHERE es.status != 'paid'
    `;
    const params = [];

    if (startDate) {
      query += ' AND es.due_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      query += ' AND es.due_date <= ?';
      params.push(endDate);
    }
    if (loanType && loanType !== 'all') {
      query += ' AND l.loan_type = ?';
      params.push(loanType);
    }

    query += ' ORDER BY es.due_date ASC, es.id ASC';

    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('Pending report error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
