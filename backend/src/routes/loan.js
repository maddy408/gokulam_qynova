const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// Helper to get N-th occurrence of a weekday in a month
function getNthWeekdayOfMonth(year, month, dayOfWeek, n) {
  let count = 0;
  let date = new Date(year, month, 1);
  while (date.getMonth() === month) {
    if (date.getDay() === dayOfWeek) {
      count++;
      if (count === n) {
        return new Date(date);
      }
    }
    date.setDate(date.getDate() + 1);
  }
  // Fallback to last occurrence if n-th doesn't exist
  date.setDate(date.getDate() - 1);
  while (date.getDay() !== dayOfWeek) {
    date.setDate(date.getDate() - 1);
  }
  return new Date(date);
}

// Helper to generate schedule dates
function generateScheduleDates(loanType, startDateStr, count, settings) {
  const dates = [];
  const parts = startDateStr.split('T')[0].split('-');
  const start = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));

  if (loanType === 'weekly') {
    const targetDay = settings.weekly_collection_day !== undefined ? settings.weekly_collection_day : 1; // 1 = Monday
    let current = new Date(start);
    // Find next occurrence of targetDay
    while (current.getDay() !== targetDay) {
      current.setDate(current.getDate() + 1);
    }
    for (let i = 0; i < count; i++) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 7);
    }
  } else if (loanType === 'monthly') {
    let year = start.getFullYear();
    let month = start.getMonth();

    if (settings.monthly_collection_type === 'date_of_month') {
      const targetDate = settings.monthly_collection_date_number !== undefined ? settings.monthly_collection_date_number : 4;
      // If start_date is past targetDate of the current month, start from next month
      if (start.getDate() > targetDate) {
        month++;
      }
      for (let i = 0; i < count; i++) {
        // Handle month/year wrap
        const m = (month + i) % 12;
        const y = year + Math.floor((month + i) / 12);
        // Find date. Handle month overflow (e.g. Feb 30th fallback to end of month)
        const lastDayOfMonth = new Date(y, m + 1, 0).getDate();
        const actualDate = Math.min(targetDate, lastDayOfMonth);
        dates.push(new Date(y, m, actualDate));
      }
    } else {
      // day_of_week (e.g., every 28 days starting from the first occurrence of the day of week)
      const dayOfWeek = settings.monthly_collection_day_of_week !== undefined ? settings.monthly_collection_day_of_week : 1;
      let current = new Date(start);
      // Find first occurrence of dayOfWeek starting from start date
      while (current.getDay() !== dayOfWeek) {
        current.setDate(current.getDate() + 1);
      }
      for (let i = 0; i < count; i++) {
        dates.push(new Date(current));
        current.setDate(current.getDate() + 28);
      }
    }
  }

  return dates.map(d => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
}

// GET /api/loans
router.get('/', auth, async (req, res) => {
  const { page, limit, customer_type, status, search, loan_type, nomineeFilter, sortBy, sortOrder } = req.query;
  const filterType = customer_type; // 'default', 'special', or undefined/all
  
  try {
    let disbursedCountQuery = 'SELECT COUNT(*) as count FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0';
    let disbursedAmountQuery = 'SELECT IFNULL(SUM(l.disbursed_amount), 0) as amount FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0';
    let pendingCountQuery = 'SELECT COUNT(*) as count FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND (l.disbursed_amount IS NULL OR l.disbursed_amount = 0)';
    let completedCountQuery = 'SELECT COUNT(*) as count FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND l.status = \'completed\'';
    let totalCountQuery = 'SELECT COUNT(*) as count FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0';
    let countQuery = 'SELECT COUNT(*) as total FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND l.is_recycled = 0';
    let listQuery = 'SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number, COALESCE(c.nominee_name, nom.name) as nominee_name FROM loans l JOIN customers c ON l.customer_id = c.id LEFT JOIN customers nom ON c.nominee_id = nom.id WHERE l.is_deleted = 0 AND l.is_recycled = 0';
    
    const statsParams = [];
    if (filterType) {
      disbursedCountQuery += ' AND c.customer_type = ?';
      disbursedAmountQuery += ' AND c.customer_type = ?';
      pendingCountQuery += ' AND c.customer_type = ?';
      completedCountQuery += ' AND c.customer_type = ?';
      totalCountQuery += ' AND c.customer_type = ?';
      statsParams.push(filterType);
    }

    const queryParams = [];
    if (filterType) {
      countQuery += ' AND c.customer_type = ?';
      listQuery += ' AND c.customer_type = ?';
      queryParams.push(filterType);
    }

    if (status === 'disbursed' || status === 'active') {
      countQuery += ' AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 AND l.status != \'completed\'';
      listQuery += ' AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 AND l.status != \'completed\'';
    } else if (status === 'pending' || status === 'outstanding') {
      countQuery += ' AND (l.disbursed_amount IS NULL OR l.disbursed_amount = 0)';
      listQuery += ' AND (l.disbursed_amount IS NULL OR l.disbursed_amount = 0)';
    } else if (status === 'completed') {
      countQuery += ' AND l.status = \'completed\'';
      listQuery += ' AND l.status = \'completed\'';
    }

    const normalizedSearch = search ? String(search).trim().replace(/\s+/g, ' ') : '';
    if (normalizedSearch) {
      const s = `%${normalizedSearch}%`;
      countQuery += ' AND (LOWER(TRIM(c.name)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.customer_code, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.mobile, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.aadhaar_number, \'\'))) LIKE LOWER(?))';
      listQuery += ' AND (LOWER(TRIM(c.name)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.customer_code, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.mobile, \'\'))) LIKE LOWER(?) OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.aadhaar_number, \'\'))) LIKE LOWER(?))';
      queryParams.push(s, s, s, s, s);
    }

    if (loan_type && loan_type !== 'all') {
      countQuery += ' AND l.loan_type = ?';
      listQuery += ' AND l.loan_type = ?';
      queryParams.push(loan_type);
    }

    if (nomineeFilter === 'with') {
      countQuery += ' AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != \'\'))';
      listQuery += ' AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != \'\'))';
    } else if (nomineeFilter === 'without') {
      countQuery += ' AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = \'\'))';
      listQuery += ' AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = \'\'))';
    }

    const sortMap = {
      loan_code: 'l.loan_code',
      customer_name: 'c.name',
      loan_amount: 'l.loan_amount',
      disbursed_amount: 'l.disbursed_amount',
      loan_type: 'l.loan_type',
      status: 'l.status',
      start_date: 'l.start_date',
      created_at: 'l.created_at',
      id: 'l.id'
    };

    const orderCol = sortMap[sortBy] || 'l.id';
    const orderDir = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const orderClause = `ORDER BY ${orderCol} ${orderDir}`;

    const [[{ count: disbursedCount }]] = await db.query(disbursedCountQuery, statsParams);
    const [[{ amount: disbursedAmount }]] = await db.query(disbursedAmountQuery, statsParams);
    const [[{ count: pendingCount }]] = await db.query(pendingCountQuery, statsParams);
    const [[{ count: completedCount }]] = await db.query(completedCountQuery, statsParams);
    const [[{ count: totalCount }]] = await db.query(totalCountQuery, statsParams);

    let loans;
    const [[{ total: totalLoans }]] = await db.query(countQuery, queryParams);

    if (page && limit && limit !== 'all' && limit !== 'All') {
      const p = parseInt(page) || 1;
      const l = parseInt(limit) || 20;
      const offset = (p - 1) * l;

      const paginatedQuery = `${listQuery} ${orderClause} LIMIT ? OFFSET ?`;
      const paginatedParams = [...queryParams, l, offset];
      [loans] = await db.query(paginatedQuery, paginatedParams);
    } else {
      const fullQuery = `${listQuery} ${orderClause}`;
      [loans] = await db.query(fullQuery, queryParams);
    }

    res.json({
      loans,
      total: totalLoans,
      stats: {
        totalCount,
        disbursedCount,
        disbursedAmount: parseFloat(disbursedAmount),
        pendingCount,
        completedCount
      }
    });
  } catch (err) {
    console.error('Fetch loans error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/loans
router.post('/', auth, async (req, res) => {
  const { customer_id, loan_code, loan_amount, emi_amount, loan_type, no_of_count, start_date } = req.body;

  if (!customer_id || !loan_amount || !emi_amount || !loan_type || !no_of_count || !start_date) {
    return res.status(400).json({ error: 'All fields (customer_id, loan_amount, emi_amount, loan_type, no_of_count, start_date) are required' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Generate/verify loan code
    let finalLoanCode = loan_code;
    if (!finalLoanCode || finalLoanCode.trim() === '') {
      const prefix = loan_type === 'weekly' ? 'W' : 'M';
      let nextId = 1;
      
      // Find the last auto-generated code for this loan type to determine the next ID
      const [lastLoanOfType] = await conn.query(
        'SELECT loan_code FROM loans WHERE loan_type = ? AND loan_code LIKE ? ORDER BY id DESC LIMIT 1',
        [loan_type, `${prefix}%`]
      );
      
      if (lastLoanOfType.length > 0) {
        const lastCode = lastLoanOfType[0].loan_code;
        const numericPart = parseInt(lastCode.replace(prefix, ''), 10);
        if (!isNaN(numericPart)) {
          nextId = numericPart + 1;
        }
      } else {
        // Fallback to total chits count + 1 if no existing type codes
        const [lastLoan] = await conn.query('SELECT id FROM loans ORDER BY id DESC LIMIT 1');
        nextId = lastLoan.length > 0 ? lastLoan[0].id + 1 : 1;
      }
      
      // Ensure generated code is unique
      let attempts = 0;
      do {
        finalLoanCode = `${prefix}${String(nextId).padStart(4, '0')}`;
        const [dup] = await conn.query('SELECT id FROM loans WHERE loan_code = ?', [finalLoanCode]);
        if (dup.length === 0) {
          break;
        }
        nextId++;
        attempts++;
      } while (attempts < 100);
      
    } else {
      // User entered a custom code. Verify its uniqueness.
      const [dup] = await conn.query('SELECT id FROM loans WHERE loan_code = ?', [finalLoanCode]);
      if (dup.length > 0) {
        await conn.rollback();
        return res.status(400).json({ error: `Loan code "${finalLoanCode}" is already in use. Please enter a unique code.` });
      }
    }

    // 2. Insert Loan
    const [loanResult] = await conn.query(
      `INSERT INTO loans (customer_id, loan_code, loan_amount, emi_amount, loan_type, no_of_count, start_date, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [customer_id, finalLoanCode, loan_amount, emi_amount, loan_type, no_of_count, start_date, req.userId]
    );
    const loanId = loanResult.insertId;

    // 3. Get Loan Settings for schedule generation
    const [settingsRows] = await conn.query('SELECT * FROM loan_settings ORDER BY id DESC LIMIT 1');
    const settings = settingsRows.length > 0 ? settingsRows[0] : {
      weekly_collection_day: 1,
      monthly_collection_type: 'day_of_week',
      monthly_collection_day_week_number: 4,
      monthly_collection_day_of_week: 1,
      monthly_collection_date_number: 4
    };

    // 4. Generate schedule
    const dueDates = generateScheduleDates(loan_type, start_date, no_of_count, settings);
    for (let i = 0; i < dueDates.length; i++) {
      await conn.query(
        `INSERT INTO emi_schedules (loan_id, installment_number, due_date, amount_due, created_by) 
         VALUES (?, ?, ?, ?, ?)`,
        [loanId, i + 1, dueDates[i], emi_amount, req.userId]
      );
    }

    // Write to audit log
    const [custRows] = await conn.query('SELECT name FROM customers WHERE id = ?', [customer_id]);
    const customerName = custRows.length > 0 ? custRows[0].name : 'Unknown';
    await logActivity(
      conn,
      req.userId,
      'Loan Agreement Created',
      `Created loan agreement ${finalLoanCode} of ₹${loan_amount} for ${customerName}`
    );

    await conn.commit();
    res.json({ message: 'Loan and schedules created successfully', loan_id: loanId, loan_code: finalLoanCode });
  } catch (err) {
    await conn.rollback();
    console.error('Loan creation error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// GET /api/loans/search?q=XYZ
router.get('/search', auth, async (req, res) => {
  const { q, customer_type } = req.query;
  const normalizedQ = q ? String(q).trim().replace(/\s+/g, ' ') : '';
  if (!normalizedQ) {
    return res.json([]);
  }

  try {
    const queryStr = `%${normalizedQ}%`;
    let query = `
      SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number,
             COALESCE(c.nominee_name, nom.name) as nominee_name,
             u.name as disbursed_by_name, u2.name as disburser_name
      FROM loans l 
      JOIN customers c ON l.customer_id = c.id
      LEFT JOIN customers nom ON c.nominee_id = nom.id
      LEFT JOIN users u ON l.created_by = u.id
      LEFT JOIN users u2 ON l.updated_by = u2.id
      WHERE l.is_deleted = 0 AND l.is_recycled = 0 AND (LOWER(TRIM(l.loan_code)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.customer_code, ''))) LIKE LOWER(?) OR LOWER(TRIM(c.name)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?))
    `;
    const params = [queryStr, queryStr, queryStr, queryStr];
    
    if (customer_type) {
      query += ' AND (c.customer_type = ? OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?))';
      params.push(customer_type, queryStr);
    }
    
    query += ' ORDER BY l.id DESC';
    const [loans] = await db.query(query, params);

    // Fetch schedules for these loans
    for (const loan of loans) {
      const [schedules] = await db.query(
        'SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 ORDER BY installment_number ASC',
        [loan.id]
      );
      loan.schedules = schedules;
    }

    res.json(loans);
  } catch (err) {
    console.error('Loan search error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/loans/by-nominee?nominee_id=XYZ
router.get('/by-nominee', auth, async (req, res) => {
  const { nominee_id } = req.query;
  if (!nominee_id) {
    return res.status(400).json({ error: 'nominee_id is required' });
  }

  try {
    const [loans] = await db.query(
      `SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number,
              COALESCE(c.nominee_name, nom.name) as nominee_name
       FROM loans l
       JOIN customers c ON l.customer_id = c.id
       LEFT JOIN customers nom ON c.nominee_id = nom.id
       WHERE l.is_deleted = 0 AND c.is_deleted = 0 AND l.status = 'active' AND (c.nominee_id = ? OR c.id = ?)
       ORDER BY l.id DESC`,
      [nominee_id, nominee_id]
    );

    for (const loan of loans) {
      const [schedules] = await db.query(
        'SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 ORDER BY installment_number ASC',
        [loan.id]
      );
      loan.schedules = schedules;
    }

    res.json(loans);
  } catch (err) {
    console.error('Fetch loans by nominee error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/loans/:id
router.get('/:id', auth, async (req, res) => {
  const { id } = req.params;
  try {
    const [loans] = await db.query(
      `SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number,
              COALESCE(c.nominee_name, nom.name) as nominee_name,
              u.name as disbursed_by_name, u2.name as disburser_name
       FROM loans l 
       JOIN customers c ON l.customer_id = c.id
       LEFT JOIN customers nom ON c.nominee_id = nom.id
       LEFT JOIN users u ON l.created_by = u.id
       LEFT JOIN users u2 ON l.updated_by = u2.id
       WHERE l.id = ? AND l.is_deleted = 0`,
      [id]
    );

    if (loans.length === 0) {
      return res.status(404).json({ error: 'Loan agreement not found' });
    }

    const loan = loans[0];
    loan.loan_amount = parseFloat(loan.loan_amount || 0);
    loan.emi_amount = parseFloat(loan.emi_amount || 0);
    loan.excess_balance = parseFloat(loan.excess_balance || 0);
    loan.document_charges = parseFloat(loan.document_charges || 0);
    if (loan.disbursed_amount !== null) {
      loan.disbursed_amount = parseFloat(loan.disbursed_amount);
    }

    const [schedules] = await db.query(
      'SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 ORDER BY installment_number ASC',
      [loan.id]
    );
    loan.schedules = schedules.map(s => ({
      ...s,
      amount_due: parseFloat(s.amount_due || 0),
      amount_paid: parseFloat(s.amount_paid || 0)
    }));

    const [collections] = await db.query(
      `SELECT c.*, u.name as collector_name, es.installment_number
       FROM collections c
       LEFT JOIN users u ON c.created_by = u.id
       LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
       WHERE c.loan_id = ? AND c.is_deleted = 0
       ORDER BY c.created_at ASC, c.id ASC`,
      [loan.id]
    );
    loan.collections = collections.map(c => ({
      ...c,
      amount_received: parseFloat(c.amount_received || 0),
      amount_cash: parseFloat(c.amount_cash || 0),
      amount_upi: parseFloat(c.amount_upi || 0),
      amount_excess: parseFloat(c.amount_excess || 0),
      document_charges: parseFloat(c.document_charges || 0)
    }));

    const [cancelledCollections] = await db.query(
      `SELECT c.*, u.name as collector_name, uc.name as cancelled_by_name, es.installment_number
       FROM collections c
       LEFT JOIN users u ON c.created_by = u.id
       LEFT JOIN users uc ON c.cancelled_by = uc.id
       LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
       WHERE c.loan_id = ? AND c.is_deleted = 1 AND c.cancelled_at IS NOT NULL
       ORDER BY c.created_at ASC, c.id ASC`,
      [loan.id]
    );
    loan.cancelled_collections = cancelledCollections.map(c => ({
      ...c,
      amount_received: parseFloat(c.amount_received || 0),
      amount_cash: parseFloat(c.amount_cash || 0),
      amount_upi: parseFloat(c.amount_upi || 0),
      amount_excess: parseFloat(c.amount_excess || 0),
      document_charges: parseFloat(c.document_charges || 0)
    }));

    let [disbursements] = await db.query(
      `SELECT ld.*, u.name as created_by_name
       FROM loan_disbursements ld
       LEFT JOIN users u ON ld.created_by = u.id
       WHERE ld.loan_id = ? AND ld.is_deleted = 0
       ORDER BY ld.disbursed_date ASC, ld.id ASC`,
      [loan.id]
    );

    // Backfill legacy disbursements that only updated loans.disbursed_amount without inserting a loan_disbursements row
    if (disbursements.length === 0 && loan.disbursed_amount !== null && loan.disbursed_amount > 0) {
      const [[{ anyCount }]] = await db.query(
        'SELECT COUNT(*) AS anyCount FROM loan_disbursements WHERE loan_id = ?',
        [loan.id]
      );
      if (Number(anyCount || 0) === 0) {
        const disbDate = loan.disbursed_date || loan.start_date;
        const remBal = Math.max(0, loan.loan_amount - loan.disbursed_amount);
        await db.query(
          `INSERT INTO loan_disbursements (loan_id, disbursed_date, disbursed_amount, document_charges, new_emi_amount, remaining_balance, remarks, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [loan.id, disbDate, loan.disbursed_amount, loan.document_charges || 0, loan.emi_amount || null, remBal, null, loan.updated_by || loan.created_by || null]
        );
        [disbursements] = await db.query(
          `SELECT ld.*, u.name as created_by_name
           FROM loan_disbursements ld
           LEFT JOIN users u ON ld.created_by = u.id
           WHERE ld.loan_id = ? AND ld.is_deleted = 0
           ORDER BY ld.disbursed_date ASC, ld.id ASC`,
          [loan.id]
        );
      }
    }

    loan.disbursements = disbursements.map(d => ({
      ...d,
      disbursed_amount: parseFloat(d.disbursed_amount || 0),
      document_charges: parseFloat(d.document_charges || 0),
      new_emi_amount: d.new_emi_amount !== null ? parseFloat(d.new_emi_amount) : null,
      remaining_balance: parseFloat(d.remaining_balance || 0)
    }));

    res.json(loan);
  } catch (err) {
    console.error('Fetch loan by ID error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/loans/:id/disbursements
router.get('/:id/disbursements', auth, async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await db.query(
      `SELECT ld.*, u.name as created_by_name
       FROM loan_disbursements ld
       LEFT JOIN users u ON ld.created_by = u.id
       WHERE ld.loan_id = ? AND ld.is_deleted = 0
       ORDER BY ld.disbursed_date ASC, ld.id ASC`,
      [id]
    );
    res.json(rows.map(d => ({
      ...d,
      disbursed_amount: parseFloat(d.disbursed_amount || 0),
      document_charges: parseFloat(d.document_charges || 0),
      new_emi_amount: d.new_emi_amount !== null ? parseFloat(d.new_emi_amount) : null,
      remaining_balance: parseFloat(d.remaining_balance || 0)
    })));
  } catch (err) {
    console.error('Fetch loan disbursements error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/loans/:id/disburse
router.post('/:id/disburse', auth, async (req, res) => {
  const { id } = req.params;
  const { disbursed_amount, disbursed_date, new_emi_amount, remarks, remaining_balance, document_charges } = req.body;

  if (disbursed_amount === undefined || !disbursed_date || new_emi_amount === undefined) {
    return res.status(400).json({ error: 'All fields (disbursed_amount, disbursed_date, new_emi_amount) are required' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Verify loan exists and is active
    const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE', [id]);
    if (loanRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Loan not found' });
    }

    const loan = loanRows[0];
    if (loan.status !== 'active') {
      await conn.rollback();
      return res.status(400).json({ error: 'Loan is not active' });
    }

    const amt = parseFloat(disbursed_amount);
    const newDue = parseFloat(new_emi_amount);
    const docCharges = parseFloat(document_charges || 0);
    const prevDisbursed = parseFloat(loan.disbursed_amount || 0);
    const newTotalDisbursed = prevDisbursed + amt;
    const computedRemaining = remaining_balance !== undefined && remaining_balance !== null && remaining_balance !== ''
      ? parseFloat(remaining_balance)
      : Math.max(0, parseFloat(loan.loan_amount || 0) - newTotalDisbursed);

    // 2. Insert into loan_disbursements
    await conn.query(
      `INSERT INTO loan_disbursements (loan_id, disbursed_date, disbursed_amount, document_charges, new_emi_amount, remaining_balance, remarks, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, disbursed_date, amt, docCharges, newDue, computedRemaining, remarks || null, req.userId]
    );

    // 3. Update loan table
    await conn.query(
      `UPDATE loans 
       SET disbursed_amount = ?, disbursed_date = ?, emi_amount = ?, disbursement_status = ?, updated_by = ? 
       WHERE id = ?`,
      [newTotalDisbursed, disbursed_date, newDue, computedRemaining <= 0 ? 'completed' : 'partial', req.userId, id]
    );

    // 4. Update all pending/partially-paid schedules for this loan
    const [schedules] = await conn.query(
      'SELECT id, amount_paid FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 AND status != "paid"',
      [id]
    );

    for (const schedule of schedules) {
      const paid = parseFloat(schedule.amount_paid);
      let status = 'pending';
      if (paid >= newDue - 0.01) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partially_paid';
      }

      await conn.query(
        `UPDATE emi_schedules 
         SET amount_due = ?, status = ?, updated_by = ? 
         WHERE id = ?`,
        [newDue, status, req.userId, schedule.id]
      );
    }

    // Write to audit log
    const [custLoanRows] = await conn.query(
      `SELECT l.loan_code, c.name FROM loans l 
       JOIN customers c ON l.customer_id = c.id 
       WHERE l.id = ?`,
      [id]
    );
    const loanCode = custLoanRows.length > 0 ? custLoanRows[0].loan_code : 'Unknown';
    const custName = custLoanRows.length > 0 ? custLoanRows[0].name : 'Unknown';
    
    await logActivity(
      conn,
      req.userId,
      'Loan Disbursed',
      `Disbursed ₹${amt} for loan ${loanCode} (${custName})`
    );

    await conn.commit();
    res.json({ message: 'Loan disbursed successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Disbursal error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// PUT /api/loans/disbursements/:disbId
router.put('/disbursements/:disbId', auth, async (req, res) => {
  const { disbId } = req.params;
  const { disbursed_amount, disbursed_date, new_emi_amount, remarks, remaining_balance } = req.body;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT * FROM loan_disbursements WHERE id = ? AND is_deleted = 0 FOR UPDATE', [disbId]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Disbursement record not found' });
    }

    const record = existing[0];
    const amt = disbursed_amount !== undefined ? parseFloat(disbursed_amount) : parseFloat(record.disbursed_amount);
    const dateVal = disbursed_date || record.disbursed_date;
    const newDue = new_emi_amount !== undefined ? parseFloat(new_emi_amount) : parseFloat(record.new_emi_amount || 0);
    const remBal = remaining_balance !== undefined && remaining_balance !== null && remaining_balance !== ''
      ? parseFloat(remaining_balance)
      : parseFloat(record.remaining_balance || 0);

    await conn.query(
      `UPDATE loan_disbursements
       SET disbursed_amount = ?, disbursed_date = ?, new_emi_amount = ?, remaining_balance = ?, remarks = ?
       WHERE id = ?`,
      [amt, dateVal, newDue > 0 ? newDue : null, remBal, remarks !== undefined ? remarks : record.remarks, disbId]
    );

    const [[sumRow]] = await conn.query(
      'SELECT COALESCE(SUM(disbursed_amount), 0) AS total_disb, MAX(disbursed_date) AS latest_date FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0',
      [record.loan_id]
    );
    const totalDisb = parseFloat(sumRow.total_disb || 0);

    await conn.query(
      'UPDATE loans SET disbursed_amount = ?, disbursed_date = ?, emi_amount = COALESCE(NULLIF(?, 0), emi_amount), updated_by = ? WHERE id = ?',
      [totalDisb, sumRow.latest_date || dateVal, newDue, req.userId, record.loan_id]
    );

    if (newDue > 0) {
      const [schedules] = await conn.query(
        'SELECT id, amount_paid FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 AND status != "paid"',
        [record.loan_id]
      );
      for (const s of schedules) {
        const paid = parseFloat(s.amount_paid || 0);
        const st = paid >= newDue - 0.01 ? 'paid' : (paid > 0 ? 'partially_paid' : 'pending');
        await conn.query('UPDATE emi_schedules SET amount_due = ?, status = ?, updated_by = ? WHERE id = ?', [newDue, st, req.userId, s.id]);
      }
    }

    await logActivity(conn, req.userId, 'Loan Disbursement Updated', `Updated disbursement #${disbId} to ₹${amt}`);
    await conn.commit();
    res.json({ message: 'Disbursement record updated successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Update disbursement error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/loans/disbursements/:disbId
router.delete('/disbursements/:disbId', auth, async (req, res) => {
  const { disbId } = req.params;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT * FROM loan_disbursements WHERE id = ? AND is_deleted = 0 FOR UPDATE', [disbId]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Disbursement record not found' });
    }

    const record = existing[0];
    await conn.query('UPDATE loan_disbursements SET is_deleted = 1 WHERE id = ?', [disbId]);

    const [[sumRow]] = await conn.query(
      'SELECT COALESCE(SUM(disbursed_amount), 0) AS total_disb, MAX(disbursed_date) AS latest_date FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0',
      [record.loan_id]
    );
    const totalDisb = parseFloat(sumRow.total_disb || 0);

    await conn.query(
      'UPDATE loans SET disbursed_amount = ?, disbursed_date = ?, updated_by = ? WHERE id = ?',
      [totalDisb > 0 ? totalDisb : null, sumRow.latest_date || null, req.userId, record.loan_id]
    );

    await logActivity(conn, req.userId, 'Loan Disbursement Deleted', `Deleted disbursement #${disbId} (₹${record.disbursed_amount})`);
    await conn.commit();
    res.json({ message: 'Disbursement record deleted successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Delete disbursement error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/loans/:id (Admin-only: moves chit to Recycle Bin while preserving history)
router.delete('/:id', auth, async (req, res) => {
  if (String(req.userRole || '').toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Admin access required to move a chit to Recycle Bin' });
  }
  const { id } = req.params;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM loans WHERE id = ? AND is_deleted = 0 AND is_recycled = 0 FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Loan agreement not found' });
    }

    const [custRows] = await conn.query('SELECT name FROM customers WHERE id = ?', [existing[0].customer_id]);
    const customerName = custRows.length > 0 ? custRows[0].name : 'Unknown';

    // Soft-archive into Recycle Bin without wiping schedules/collections history
    await conn.query(
      `UPDATE loans
       SET is_recycled = 1,
           is_deleted = 1,
           recycled_at = NOW(),
           recycled_by = ?,
           recycle_reason = 'manual_admin',
           original_status = ?,
           updated_by = ?
       WHERE id = ?`,
      [req.userId, existing[0].status, req.userId, id]
    );

    // Audit Log
    await logActivity(
      conn,
      req.userId,
      'Chit Moved to Recycle Bin',
      `Moved loan agreement ${existing[0].loan_code} (₹${existing[0].loan_amount}) for customer ${customerName} to Recycle Bin`
    );

    await conn.commit();
    res.json({ message: 'Chit moved to Recycle Bin successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Loan delete error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
