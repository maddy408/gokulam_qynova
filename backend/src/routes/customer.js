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

module.exports = router;
