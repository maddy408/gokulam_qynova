const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// POST /api/customers
router.post('/', auth, async (req, res) => {
  const { name, mobile, address, check_numbers } = req.body;

  if (!name || !mobile) {
    return res.status(400).json({ error: 'Name and mobile number are mandatory' });
  }

  try {
    // Generate customer code (auto-generate based on last insert ID or total count)
    const [lastCustomer] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
    const nextId = lastCustomer.length > 0 ? lastCustomer[0].id + 1 : 1;
    const customer_code = `GF-CUST-${String(nextId).padStart(4, '0')}`;

    const [result] = await db.query(
      `INSERT INTO customers (customer_code, name, mobile, address, check_numbers, created_by) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [customer_code, name, mobile, address || null, check_numbers || null, req.userId]
    );

    res.json({
      message: 'Customer created successfully',
      customer: {
        id: result.insertId,
        customer_code,
        name,
        mobile,
        address,
        check_numbers
      }
    });
  } catch (err) {
    console.error('Customer creation error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/customers
router.get('/', auth, async (req, res) => {
  const { page, limit } = req.query;

  try {
    if (page && limit) {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 10;
      const offset = (p - 1) * l;

      const [[{ total }]] = await db.query('SELECT COUNT(*) as total FROM customers');
      const [rows] = await db.query('SELECT * FROM customers ORDER BY name ASC LIMIT ? OFFSET ?', [l, offset]);

      return res.json({
        data: rows,
        total: total
      });
    }

    const [rows] = await db.query('SELECT * FROM customers ORDER BY name ASC');
    res.json(rows);
  } catch (err) {
    console.error('Fetch customers error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
