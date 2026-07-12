const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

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
      // day_of_week (e.g., 4th Monday)
      const weekNum = settings.monthly_collection_day_week_number !== undefined ? settings.monthly_collection_day_week_number : 4;
      const dayOfWeek = settings.monthly_collection_day_of_week !== undefined ? settings.monthly_collection_day_of_week : 1;

      // Find target date of current month
      const currentMonthTarget = getNthWeekdayOfMonth(year, month, dayOfWeek, weekNum);
      if (start > currentMonthTarget) {
        month++;
      }

      for (let i = 0; i < count; i++) {
        const m = (month + i) % 12;
        const y = year + Math.floor((month + i) / 12);
        const targetDate = getNthWeekdayOfMonth(y, m, dayOfWeek, weekNum);
        dates.push(targetDate);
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
      const [lastLoan] = await conn.query('SELECT id FROM loans ORDER BY id DESC LIMIT 1');
      const nextId = lastLoan.length > 0 ? lastLoan[0].id + 1 : 1;
      finalLoanCode = `GF-LN-${String(nextId).padStart(4, '0')}`;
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
  const { q } = req.query;
  if (!q) {
    return res.json([]);
  }

  try {
    const queryStr = `%${q}%`;
    const [loans] = await db.query(
      `SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, u.name as disbursed_by_name
       FROM loans l 
       JOIN customers c ON l.customer_id = c.id
       LEFT JOIN users u ON l.created_by = u.id
       WHERE l.loan_code LIKE ? OR c.customer_code LIKE ? OR c.name LIKE ? OR c.mobile LIKE ?
       ORDER BY l.id DESC`,
      [queryStr, queryStr, queryStr, queryStr]
    );

    // Fetch schedules for these loans
    for (const loan of loans) {
      const [schedules] = await db.query(
        'SELECT * FROM emi_schedules WHERE loan_id = ? ORDER BY installment_number ASC',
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

module.exports = router;
