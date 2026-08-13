const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// POST /api/customers
router.post('/', auth, async (req, res) => {
  const { name, mobile, address, check_numbers, customer_type = 'default', nominee_id, nominee_name, aadhaar_number } = req.body;

  if (!name || !mobile) {
    return res.status(400).json({ error: 'Name and mobile number are mandatory' });
  }

  try {
    // Generate customer code (auto-generate based on last insert ID or total count)
    const [lastCustomer] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
    const nextId = lastCustomer.length > 0 ? lastCustomer[0].id + 1 : 1;
    const customer_code = `GFCUST${String(nextId).padStart(4, '0')}`;

    const [result] = await db.query(
      `INSERT INTO customers (customer_code, name, mobile, address, check_numbers, customer_type, nominee_id, nominee_name, aadhaar_number, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [customer_code, name, mobile, address || null, check_numbers || null, customer_type, nominee_id || null, nominee_name || null, aadhaar_number || null, req.userId]
    );

    // Write to audit log
    await logActivity(
      db,
      req.userId,
      'Customer Registered',
      `Registered customer ${name} (${customer_code}) as ${customer_type} customer`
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
        customer_type,
        nominee_id: nominee_id || null,
        nominee_name: nominee_name || null,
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
  const { page, limit, search } = req.query;

  try {
    let baseWhere = 'WHERE c.is_deleted = 0';
    const params = [];

    if (search) {
      baseWhere += ' AND (c.name LIKE ? OR c.mobile LIKE ? OR c.customer_code LIKE ? OR c.aadhaar_number LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }

    if (page && limit) {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 10;
      const offset = (p - 1) * l;

      const [[{ total }]] = await db.query(`SELECT COUNT(*) as total FROM customers c ${baseWhere}`, params);
      
      const querySql = `SELECT c.*, COALESCE(c.nominee_name, n.name) AS nominee_name, n.mobile AS nominee_mobile 
                        FROM customers c 
                        LEFT JOIN customers n ON c.nominee_id = n.id 
                        ${baseWhere} 
                        ORDER BY c.name ASC LIMIT ? OFFSET ?`;
      const [rows] = await db.query(querySql, [...params, l, offset]);

      return res.json({
        data: rows,
        total: total
      });
    }

    const querySql = `SELECT c.*, COALESCE(c.nominee_name, n.name) AS nominee_name, n.mobile AS nominee_mobile 
                      FROM customers c 
                      LEFT JOIN customers n ON c.nominee_id = n.id 
                      ${baseWhere} 
                      ORDER BY c.name ASC`;
    const [rows] = await db.query(querySql, params);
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

  if (!name || !mobile) {
    return res.status(400).json({ error: 'Name and mobile number are mandatory' });
  }

  try {
    const [existing] = await db.query('SELECT * FROM customers WHERE id = ? AND is_deleted = 0', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    await db.query(
      `UPDATE customers 
       SET name = ?, mobile = ?, address = ?, check_numbers = ?, customer_type = ?, nominee_id = ?, nominee_name = ?, aadhaar_number = ?, updated_by = ?
       WHERE id = ?`,
      [name, mobile, address || null, check_numbers || null, customer_type || 'default', nominee_id || null, nominee_name || null, aadhaar_number || null, req.userId, id]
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

module.exports = router;
