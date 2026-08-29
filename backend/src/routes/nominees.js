const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// GET /api/nominees
router.get('/', auth, async (req, res) => {
  const { search } = req.query;
  try {
    let searchWhere = '';
    const params = [];
    if (search) {
      searchWhere = ' AND (COALESCE(nom.name, c.nominee_name) LIKE ? OR nom.mobile LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s);
    }

    const groupQuery = `
      SELECT 
        COALESCE(c.nominee_id, LOWER(TRIM(c.nominee_name))) AS nominee_key,
        c.nominee_id,
        COALESCE(nom.name, c.nominee_name) AS nominee_name,
        COALESCE(nom.mobile, '') AS nominee_mobile,
        COALESCE(nom.customer_code, '') AS nominee_customer_code,
        COUNT(c.id) AS linked_customer_count
      FROM customers c
      LEFT JOIN customers nom ON c.nominee_id = nom.id
      WHERE c.is_deleted = 0 
        AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND TRIM(c.nominee_name) != ''))
        ${searchWhere}
      GROUP BY nominee_key, c.nominee_id, nominee_name, nominee_mobile, nominee_customer_code
      ORDER BY linked_customer_count DESC, nominee_name ASC
    `;

    const [rows] = await db.query(groupQuery, params);
    let totalLinkedCustomers = 0;
    rows.forEach(r => {
      r.linked_customer_count = parseInt(r.linked_customer_count || 0);
      totalLinkedCustomers += r.linked_customer_count;
    });

    res.json({
      data: rows,
      total: rows.length,
      summary: {
        totalNominees: rows.length,
        totalLinkedCustomers
      }
    });
  } catch (err) {
    console.error('Error fetching nominees:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/nominees/customers
router.get('/customers', auth, async (req, res) => {
  const { nominee_id, nominee_name } = req.query;
  try {
    const params = [];
    let where = 'WHERE c.is_deleted = 0';

    if (nominee_id && parseInt(nominee_id) > 0) {
      where += ' AND c.nominee_id = ?';
      params.push(parseInt(nominee_id));
    } else if (nominee_name && nominee_name.trim() !== '') {
      where += ' AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))';
      params.push(nominee_name.trim());
    } else {
      return res.json({ data: [] });
    }

    const query = `
      SELECT 
        c.id,
        c.customer_code,
        c.name as customer_name,
        c.mobile,
        c.aadhaar_number,
        c.address,
        c.customer_type,
        (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes,
        (SELECT COALESCE(SUM(l.loan_amount), 0) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS total_loan_amount,
        (SELECT COUNT(l.id) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loans_count
      FROM customers c
      ${where}
      ORDER BY c.name ASC
    `;

    const [rows] = await db.query(query, params);
    rows.forEach(r => {
      r.total_loan_amount = parseFloat(r.total_loan_amount || 0);
      r.active_loans_count = parseInt(r.active_loans_count || 0);
    });

    res.json({ data: rows, total: rows.length });
  } catch (err) {
    console.error('Error fetching nominee customers:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
