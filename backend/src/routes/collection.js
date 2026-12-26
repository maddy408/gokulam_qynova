const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// GET /api/collections/bulk-summary
router.get('/bulk-summary', auth, async (req, res) => {
  try {
    const [groups] = await db.query(`
      SELECT 
        c.collection_group,
        MIN(c.payment_date) as payment_date,
        MIN(c.created_at) as created_at,
        COUNT(DISTINCT c.loan_id) as total_loans,
        SUM(c.amount_received) as total_amount,
        SUM(c.amount_cash) as total_cash,
        SUM(c.amount_upi) as total_upi,
        SUM(IFNULL(c.amount_excess, 0.00)) as total_excess,
        MIN(c.payment_mode) as payment_mode,
        MIN(c.remarks) as remarks,
        MAX(u.name) as created_by_name,
        MAX(c.paid_by_nominee_id) as nominee_id,
        MAX(COALESCE(NULLIF(TRIM(c.paid_by_nominee_name), ''), NULLIF(TRIM(cust.nominee_name), ''), nom.name)) as nominee_name
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN customers nom ON cust.nominee_id = nom.id
      LEFT JOIN users u ON c.created_by = u.id
      WHERE c.collection_group IS NOT NULL AND c.is_deleted = 0
      GROUP BY c.collection_group
      ORDER BY MIN(c.created_at) ASC, MIN(c.id) ASC
    `);

    for (const g of groups) {
      g.total_loans = parseInt(g.total_loans, 10);
      g.total_amount = parseFloat(g.total_amount);
      g.total_cash = parseFloat(g.total_cash);
      g.total_upi = parseFloat(g.total_upi);
      g.total_excess = parseFloat(g.total_excess);

      const [items] = await db.query(`
        SELECT 
          c.id, c.collection_group, c.loan_id, c.emi_schedule_id, c.amount_received, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0.00) as amount_excess,
          IFNULL(c.document_charges, 0.00) as document_charges, c.payment_mode, c.payment_date, c.created_at,
          c.paid_by_nominee_id, c.paid_by_nominee_name,
          COALESCE(NULLIF(TRIM(c.paid_by_nominee_name), ''), NULLIF(TRIM(cust.nominee_name), ''), nom.name) as nominee_name,
          l.loan_code, cust.name as customer_name, cust.customer_code, cust.mobile, es.installment_number
        FROM collections c
        JOIN loans l ON c.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        LEFT JOIN customers nom ON cust.nominee_id = nom.id
        JOIN emi_schedules es ON c.emi_schedule_id = es.id
        WHERE c.collection_group = ? AND c.is_deleted = 0
        ORDER BY c.created_at ASC, c.id ASC
      `, [g.collection_group]);

      for (const item of items) {
        item.amount_received = parseFloat(item.amount_received);
        item.amount_cash = parseFloat(item.amount_cash);
        item.amount_upi = parseFloat(item.amount_upi);
        item.amount_excess = parseFloat(item.amount_excess);
        item.document_charges = parseFloat(item.document_charges);
      }
      g.items = items;
    }

    res.json(groups);
  } catch (err) {
    console.error('Fetch bulk summary error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/collections
router.post('/', auth, async (req, res) => {
  const {
    loan_id,
    emi_schedule_id,
    amount_received,
    amount_cash = 0.00,
    amount_upi = 0.00,
    amount_excess = 0.00,
    payment_mode,
    payment_date,
    remarks
  } = req.body;

  if (!loan_id || !emi_schedule_id || !amount_received || !payment_mode || !payment_date) {
    return res.status(400).json({ error: 'All fields (loan_id, emi_schedule_id, amount_received, payment_mode, payment_date) are required' });
  }

  // Validate split amounts match total received
  const totalSplit = parseFloat(amount_cash) + parseFloat(amount_upi) + parseFloat(amount_excess);
  if (Math.abs(parseFloat(amount_received) - totalSplit) > 0.01) {
    return res.status(400).json({ error: 'Sum of Cash, UPI, and Excess split amounts must equal Total Amount Received' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Fetch loan for excess balance validation
    const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE', [loan_id]);
    if (loanRows.length === 0) {
      return res.status(404).json({ error: 'Loan not found' });
    }
    const loan = loanRows[0];
    const currentExcess = parseFloat(loan.excess_balance || 0);

    if (parseFloat(amount_excess) > 0 && parseFloat(amount_excess) > currentExcess + 0.01) {
      return res.status(400).json({ error: `Insufficient excess balance available on this loan (Available: ₹${currentExcess.toFixed(2)})` });
    }

    // 1. Get schedule row
    const [scheduleRows] = await conn.query('SELECT * FROM emi_schedules WHERE id = ? AND is_deleted = 0 FOR UPDATE', [emi_schedule_id]);
    if (scheduleRows.length === 0) {
      return res.status(404).json({ error: 'EMI schedule not found' });
    }

    const schedule = scheduleRows[0];
    if (schedule.status === 'paid') {
      return res.status(400).json({ error: 'This installment is already fully paid' });
    }

    // 2. Add collection log
    await conn.query(
      `INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, payment_mode, payment_date, remarks, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, payment_mode, payment_date, remarks || null, req.userId]
    );

    // 3. Update schedule status and amounts
    const remDue = parseFloat(schedule.amount_due) - parseFloat(schedule.amount_paid);
    const paidToSchedule = Math.min(parseFloat(amount_received), remDue);
    const surplusOverpaid = Math.max(0, parseFloat(amount_received) - remDue);

    const newPaidAmount = parseFloat(schedule.amount_paid) + paidToSchedule;
    let newStatus = 'partially_paid';
    if (newPaidAmount >= parseFloat(schedule.amount_due) - 0.01) {
      newStatus = 'paid';
    }

    await conn.query(
      `UPDATE emi_schedules 
       SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
       WHERE id = ?`,
      [newPaidAmount, newStatus, payment_date, req.userId, emi_schedule_id]
    );

    // Update loan excess balance
    const updatedExcessBalance = Math.max(0, currentExcess - parseFloat(amount_excess) + surplusOverpaid);
    await conn.query('UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?', [updatedExcessBalance, req.userId, loan_id]);

    // 4. Check if loan is now fully completed
    const [allSchedules] = await conn.query('SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0', [loan_id]);
    const allPaid = allSchedules.every(s => s.status === 'paid');
    if (allPaid) {
      await conn.query(
        `UPDATE loans
         SET status = 'completed',
             completed_at = COALESCE(completed_at, NOW()),
             is_recycled = 1,
             recycled_at = COALESCE(recycled_at, NOW()),
             recycled_by = NULL,
             recycle_reason = COALESCE(recycle_reason, 'auto_completed'),
             original_status = 'completed',
             updated_by = ?
         WHERE id = ?`,
        [req.userId, loan_id]
      );
    }

    // Write to audit log
    const [custLoanRows] = await conn.query(
      `SELECT l.loan_code, c.name FROM loans l 
       JOIN customers c ON l.customer_id = c.id 
       WHERE l.id = ?`,
      [loan_id]
    );
    const loanCode = custLoanRows.length > 0 ? custLoanRows[0].loan_code : 'Unknown';
    const custName = custLoanRows.length > 0 ? custLoanRows[0].name : 'Unknown';
    
    await logActivity(
      conn,
      req.userId,
      'Payment Collected',
      `Collected ₹${amount_received} (${payment_mode}) from ${custName} for loan ${loanCode}`
    );

    await conn.commit();
    res.json({ message: 'Payment collected successfully', new_status: newStatus, excess_balance: updatedExcessBalance });
  } catch (err) {
    await conn.rollback();
    console.error('Collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// POST /api/collections/bulk
router.post('/bulk', auth, async (req, res) => {
  const {
    payments = [],
    total_amount_received,
    amount_cash = 0.00,
    amount_upi = 0.00,
    amount_excess = 0.00,
    payment_mode,
    payment_date,
    remarks,
    nominee_id,
    nominee_name
  } = req.body;

  if (payments.length === 0 || !total_amount_received || !payment_mode || !payment_date) {
    return res.status(400).json({ error: 'Payments list, total amount, mode, and date are required' });
  }

  const totalSplit = parseFloat(amount_cash) + parseFloat(amount_upi) + parseFloat(amount_excess);
  if (Math.abs(parseFloat(total_amount_received) - totalSplit) > 0.01) {
    return res.status(400).json({ error: 'Sum of Cash, UPI, and Excess split amounts must equal Total Amount Received' });
  }

  // Verify sum of individual payments matches total_amount_received and prevent duplicate schedules
  let paymentsSum = 0;
  const seenScheduleIds = new Set();
  for (const p of payments) {
    const schedId = parseInt(p.emi_schedule_id, 10);
    if (!schedId) {
      return res.status(400).json({ error: 'Each payment must include a valid emi_schedule_id' });
    }
    if (seenScheduleIds.has(schedId)) {
      return res.status(400).json({ error: `Duplicate installment (schedule ID ${schedId}) in bulk payment submission` });
    }
    seenScheduleIds.add(schedId);
    paymentsSum += parseFloat(p.amount_received) || 0;
  }
  if (Math.abs(parseFloat(total_amount_received) - paymentsSum) > 0.01) {
    return res.status(400).json({ error: `Sum of individual payments (${paymentsSum}) must equal Total Amount Received (${total_amount_received})` });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const bulkGroupCode = `BULK-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    let allocatedCash = 0;
    let allocatedExcess = 0;

    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      const loan_id = parseInt(p.loan_id, 10);
      const emi_schedule_id = parseInt(p.emi_schedule_id, 10);
      const amt = parseFloat(p.amount_received);
      const p_excess_used = parseFloat(p.amount_excess || 0);
      const doc_charges = parseFloat(p.document_charges || 0);
      const p_nom_id = p.nominee_id || nominee_id || null;
      const p_nom_name = p.nominee_name || nominee_name || null;

      // Fetch loan for excess balance validation
      const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE', [loan_id]);
      if (loanRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: `Loan ID ${loan_id} not found` });
      }
      const loan = loanRows[0];
      const currentExcess = parseFloat(loan.excess_balance || 0);

      if (p_excess_used > 0 && p_excess_used > currentExcess + 0.01) {
        await conn.rollback();
        return res.status(400).json({ error: `Insufficient loan excess balance for loan code ${loan.loan_code} (Available: ₹${currentExcess})` });
      }

      // Get schedule row
      const [scheduleRows] = await conn.query('SELECT * FROM emi_schedules WHERE id = ? AND is_deleted = 0 FOR UPDATE', [emi_schedule_id]);
      if (scheduleRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: `EMI schedule ID ${emi_schedule_id} not found` });
      }
      const schedule = scheduleRows[0];

      if (schedule.status === 'paid') {
        await conn.rollback();
        return res.status(400).json({ error: `Installment #${schedule.installment_number} for loan ID ${loan_id} is already fully paid` });
      }

      // Calculate cash, UPI, and excess split for this payment
      let p_cash = 0.00;
      let p_upi = 0.00;

      if (payment_mode === 'Cash') {
        p_cash = amt;
        p_upi = 0.00;
      } else if (payment_mode === 'UPI') {
        p_cash = 0.00;
        p_upi = amt;
      } else if (payment_mode === 'Excess Balance') {
        p_cash = 0.00;
        p_upi = 0.00;
      } else if (payment_mode === 'Split') {
        if (total_amount_received > 0) {
          const ratio = amt / total_amount_received;
          p_cash = parseFloat((ratio * parseFloat(amount_cash)).toFixed(2));
          p_upi = parseFloat((ratio * parseFloat(amount_upi)).toFixed(2));
        } else {
          p_cash = 0.00;
          p_upi = 0.00;
        }
      }

      // Adjust any rounding on the last payment item to perfectly match split sums
      if (i === payments.length - 1 && payment_mode === 'Split') {
        const cashDiff = parseFloat(amount_cash) - (allocatedCash + p_cash);
        const excessDiff = parseFloat(amount_excess) - (allocatedExcess + p_excess_used);
        p_cash = parseFloat((p_cash + cashDiff).toFixed(2));
        p_upi = parseFloat((amt - p_cash - (p_excess_used + excessDiff)).toFixed(2));
      }

      allocatedCash += p_cash;
      allocatedExcess += p_excess_used;

      // Insert collection log
      await conn.query(
        `INSERT INTO collections (
          loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, 
          document_charges, payment_mode, payment_date, remarks, collection_group, paid_by_nominee_id, paid_by_nominee_name, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loan_id, emi_schedule_id, amt, p_cash, p_upi, p_excess_used, 
          doc_charges, payment_mode, payment_date, remarks || null, bulkGroupCode, p_nom_id, p_nom_name, req.userId
        ]
      );

      // Update schedule paid amount
      const emiPayment = Math.max(0.00, amt - doc_charges);
      const remDue = parseFloat(schedule.amount_due) - parseFloat(schedule.amount_paid);
      const paidToSchedule = Math.min(emiPayment, remDue);
      const surplusOverpaid = Math.max(0.00, emiPayment - remDue);

      const newPaidAmount = parseFloat(schedule.amount_paid) + paidToSchedule;
      let newStatus = 'partially_paid';
      if (newPaidAmount >= parseFloat(schedule.amount_due) - 0.01) {
        newStatus = 'paid';
      }

      await conn.query(
        `UPDATE emi_schedules 
         SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
         WHERE id = ?`,
        [newPaidAmount, newStatus, payment_date, req.userId, emi_schedule_id]
      );

      // Update loan excess balance
      const updatedExcessBalance = Math.max(0, currentExcess - p_excess_used + surplusOverpaid);
      await conn.query('UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?', [updatedExcessBalance, req.userId, loan_id]);

      // Check if loan completed
      const [allSchedules] = await conn.query('SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0', [loan_id]);
      const allPaid = allSchedules.every(s => s.status === 'paid');
      if (allPaid) {
        await conn.query(
          `UPDATE loans
           SET status = 'completed',
               completed_at = COALESCE(completed_at, NOW()),
               is_recycled = 1,
               recycled_at = COALESCE(recycled_at, NOW()),
               recycled_by = NULL,
               recycle_reason = COALESCE(recycle_reason, 'auto_completed'),
               original_status = 'completed',
               updated_by = ?
           WHERE id = ?`,
          [req.userId, loan_id]
        );
      }
    }

    await logActivity(
      conn,
      req.userId,
      'Bulk Payment Collected',
      `Collected bulk payments total ₹${total_amount_received} from ${payments.length} accounts, group: ${bulkGroupCode}`
    );

    await conn.commit();
    res.json({ message: 'Bulk payments recorded successfully', bulk_group: bulkGroupCode });
  } catch (err) {
    await conn.rollback();
    console.error('Bulk collection backend error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// Helper for recalculation after collection updates
async function recalculateLoanSchedulesAndExcess(conn, loanId, userId) {
  await conn.query(
    `UPDATE emi_schedules 
     SET amount_paid = 0.00, status = 'pending', paid_date = NULL, updated_by = ?
     WHERE loan_id = ? AND is_deleted = 0`,
    [userId, loanId]
  );

  await conn.query(
    `UPDATE loans 
     SET excess_balance = 0.00, status = 'active', updated_by = ?
     WHERE id = ?`,
    [userId, loanId]
  );

  const [collections] = await conn.query(
    `SELECT * FROM collections 
     WHERE loan_id = ? AND is_deleted = 0 
     ORDER BY payment_date ASC, id ASC`,
    [loanId]
  );

  for (const c of collections) {
    const amount_received = parseFloat(c.amount_received);
    const document_charges = parseFloat(c.document_charges || 0.00);
    const amount_excess = parseFloat(c.amount_excess || 0.00);
    const payment_date = c.payment_date;
    const emi_schedule_id = parseInt(c.emi_schedule_id, 10);

    const [loanRows] = await conn.query('SELECT excess_balance FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const currentExcess = parseFloat(loanRows[0].excess_balance || 0);

    const [scheduleRows] = await conn.query('SELECT * FROM emi_schedules WHERE id = ? FOR UPDATE', [emi_schedule_id]);
    if (scheduleRows.length === 0) {
      throw new Error(`EMI schedule ID ${emi_schedule_id} not found during recalculation`);
    }
    const schedule = scheduleRows[0];

    const emiPayment = Math.max(0.00, amount_received - document_charges);
    const remDue = parseFloat(schedule.amount_due) - parseFloat(schedule.amount_paid);
    const paidToSchedule = Math.min(emiPayment, remDue);
    const surplusOverpaid = Math.max(0.00, emiPayment - remDue);

    const newPaidAmount = parseFloat(schedule.amount_paid) + paidToSchedule;
    let newStatus = 'partially_paid';
    if (newPaidAmount >= parseFloat(schedule.amount_due) - 0.01) {
      newStatus = 'paid';
    }

    await conn.query(
      `UPDATE emi_schedules 
       SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
       WHERE id = ?`,
      [newPaidAmount, newStatus, payment_date, userId, emi_schedule_id]
    );

    const updatedExcessBalance = currentExcess - amount_excess + surplusOverpaid;
    if (updatedExcessBalance < -0.01) {
      throw new Error(`Insufficient excess balance at payment on date ${payment_date}`);
    }
    await conn.query('UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?', [updatedExcessBalance, userId, loanId]);
  }

  const [allSchedules] = await conn.query('SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0', [loanId]);
  const allPaid = allSchedules.length > 0 && allSchedules.every(s => s.status === 'paid');

  if (allPaid) {
    await conn.query(
      `UPDATE loans
       SET status = 'completed',
           completed_at = COALESCE(completed_at, NOW()),
           is_recycled = 1,
           recycled_at = COALESCE(recycled_at, NOW()),
           recycled_by = NULL,
           recycle_reason = COALESCE(recycle_reason, 'auto_completed'),
           original_status = 'completed',
           updated_by = ?
       WHERE id = ?`,
      [userId, loanId]
    );
  }
}

// Helper to format receipt numbers consistently
const receiptNumberFor = (collectionGroup, id) =>
  collectionGroup ? String(collectionGroup) : `RCT-${String(id).padStart(6, '0')}`;

// GET /api/collections/cancelled
router.get('/cancelled', auth, async (req, res) => {
  const {
    status = 'cancelled',
    entryType = 'all',
    dateField = 'cancelled',
    startDate = '',
    endDate = '',
    search = '',
    staffId = 0,
    page = 1,
    limit = '20',
  } = req.query;

  try {
    let where = 'WHERE c.cancelled_at IS NOT NULL';
    const params = [];

    if (status === 'restored') {
      where += ' AND c.is_deleted = 0 AND c.restored_at IS NOT NULL';
    } else if (status !== 'all') {
      where += ' AND c.is_deleted = 1';
    }

    if (entryType === 'single') {
      where += ' AND c.collection_group IS NULL';
    } else if (entryType === 'bulk') {
      where += ' AND c.collection_group IS NOT NULL';
    }

    let dateColumn = 'DATE(c.cancelled_at)';
    if (dateField === 'payment') dateColumn = 'c.payment_date';
    else if (dateField === 'restored') dateColumn = 'DATE(c.restored_at)';

    if (String(startDate).trim() !== '') {
      where += ` AND ${dateColumn} >= ?`;
      params.push(String(startDate).trim());
    }
    if (String(endDate).trim() !== '') {
      where += ` AND ${dateColumn} <= ?`;
      params.push(String(endDate).trim());
    }
    if (parseInt(staffId, 10) > 0) {
      where += ' AND c.cancelled_by = ?';
      params.push(parseInt(staffId, 10));
    }
    const cleanSearch = String(search || '').trim().replace(/\s+/g, ' ');
    if (cleanSearch !== '') {
      where += ` AND (LOWER(TRIM(cust.name)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(cust.customer_code, ''))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(cust.mobile, ''))) LIKE LOWER(?) OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.remarks, ''))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.cancel_reason, ''))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.collection_group, ''))) LIKE LOWER(?) OR LOWER(TRIM(COALESCE(c.paid_by_nominee_name, ''))) LIKE LOWER(?) OR LOWER(CONCAT('RCT-', LPAD(c.id, 6, '0'))) LIKE LOWER(?))`;
      const s = `%${cleanSearch}%`;
      for (let i = 0; i < 9; i++) params.push(s);
    }

    const from = `
      FROM collections c
      JOIN loans l ON c.loan_id = l.id
      JOIN customers cust ON l.customer_id = cust.id
      LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
      LEFT JOIN users u ON c.created_by = u.id
      LEFT JOIN users uc ON c.cancelled_by = uc.id
      LEFT JOIN users ur ON c.restored_by = ur.id
    `;
    const entryKey = "COALESCE(c.collection_group, CONCAT('C', c.id))";

    const [[sum]] = await db.query(
      `SELECT COUNT(DISTINCT ${entryKey}) AS total_entries, COUNT(*) AS total_payments, COALESCE(SUM(c.amount_received), 0) AS total_amount ${from} ${where}`,
      params
    );
    const totalEntries = parseInt(sum.total_entries || 0, 10);

    let entrySql = `
      SELECT ${entryKey} AS entry_key,
             MAX(c.collection_group) AS collection_group,
             MIN(c.id) AS first_id,
             COUNT(*) AS payment_count,
             COUNT(DISTINCT c.loan_id) AS loan_count,
             COUNT(DISTINCT cust.id) AS customer_count,
             SUM(c.amount_received) AS amount_received,
             SUM(IFNULL(c.document_charges, 0)) AS document_charges,
             SUM(c.amount_cash) AS amount_cash,
             SUM(c.amount_upi) AS amount_upi,
             SUM(IFNULL(c.amount_excess, 0)) AS amount_excess,
             MIN(c.payment_date) AS payment_date,
             MAX(c.payment_mode) AS payment_mode,
             MAX(c.remarks) AS remarks,
             MAX(c.cancel_reason) AS cancel_reason,
             MAX(c.cancelled_at) AS cancelled_at,
             MAX(uc.name) AS cancelled_by_name,
             MAX(c.restored_at) AS restored_at,
             MAX(ur.name) AS restored_by_name,
             MIN(c.is_deleted) AS min_deleted,
             MAX(u.name) AS collector_name,
             MAX(c.paid_by_nominee_name) AS paid_by_nominee_name
      ${from} ${where}
      GROUP BY ${entryKey}
      ORDER BY MIN(c.created_at) ASC, MIN(c.id) ASC
    `;

    const entryParams = [...params];
    if (String(limit).toLowerCase() !== 'all') {
      const limitVal = Math.max(1, Math.min(500, parseInt(limit, 10) || 20));
      const offsetVal = (Math.max(1, parseInt(page, 10) || 1) - 1) * limitVal;
      entrySql += ' LIMIT ? OFFSET ?';
      entryParams.push(limitVal, offsetVal);
    }

    const [entries] = await db.query(entrySql, entryParams);
    const itemsByKey = {};

    if (entries.length > 0) {
      const keys = entries.map(e => e.entry_key);
      const inClause = keys.map(() => '?').join(',');
      const [itemRows] = await db.query(
        `SELECT ${entryKey} AS entry_key, c.id, c.loan_id, c.emi_schedule_id, c.amount_received,
                IFNULL(c.document_charges, 0) AS document_charges, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0) AS amount_excess,
                c.payment_mode, c.payment_date, c.remarks, c.is_deleted, c.cancelled_at, c.cancel_reason, c.restored_at,
                l.loan_code, l.loan_type, l.is_deleted AS loan_deleted, cust.name AS customer_name, cust.customer_code, cust.mobile,
                es.installment_number, es.is_deleted AS schedule_deleted
         ${from} ${where} AND ${entryKey} IN (${inClause})
         ORDER BY c.created_at ASC, c.id ASC`,
        [...params, ...keys]
      );
      for (const it of itemRows) {
        it.amount_received = parseFloat(it.amount_received || 0);
        it.document_charges = parseFloat(it.document_charges || 0);
        it.amount_cash = parseFloat(it.amount_cash || 0);
        it.amount_upi = parseFloat(it.amount_upi || 0);
        it.amount_excess = parseFloat(it.amount_excess || 0);
        it.is_deleted = parseInt(it.is_deleted || 0, 10);
        it.installment_number = it.installment_number !== null ? parseInt(it.installment_number, 10) : null;
        it.can_restore = it.is_deleted === 1 && parseInt(it.loan_deleted || 0, 10) === 0 && it.schedule_deleted !== null && parseInt(it.schedule_deleted, 10) === 0;
        if (!itemsByKey[it.entry_key]) itemsByKey[it.entry_key] = [];
        itemsByKey[it.entry_key].push(it);
      }
    }

    const formatted = entries.map(e => {
      const items = itemsByKey[e.entry_key] || [];
      return {
        entry_key: e.entry_key,
        is_bulk: e.collection_group !== null,
        collection_group: e.collection_group,
        collection_id: parseInt(e.first_id, 10),
        receipt_no: receiptNumberFor(e.collection_group, e.first_id),
        status: parseInt(e.min_deleted, 10) === 1 ? 'cancelled' : 'restored',
        payment_count: parseInt(e.payment_count || 0, 10),
        loan_count: parseInt(e.loan_count || 0, 10),
        customer_count: parseInt(e.customer_count || 0, 10),
        amount_received: parseFloat(e.amount_received || 0),
        document_charges: parseFloat(e.document_charges || 0),
        amount_cash: parseFloat(e.amount_cash || 0),
        amount_upi: parseFloat(e.amount_upi || 0),
        amount_excess: parseFloat(e.amount_excess || 0),
        payment_date: e.payment_date,
        payment_mode: e.payment_mode,
        remarks: e.remarks,
        cancel_reason: e.cancel_reason,
        cancelled_at: e.cancelled_at,
        cancelled_by_name: e.cancelled_by_name,
        restored_at: e.restored_at,
        restored_by_name: e.restored_by_name,
        collector_name: e.collector_name,
        paid_by_nominee_name: e.paid_by_nominee_name,
        can_restore: items.some(i => i.can_restore),
        items,
      };
    });

    res.json({
      data: formatted,
      total: totalEntries,
      summary: {
        total_entries: totalEntries,
        total_payments: parseInt(sum.total_payments || 0, 10),
        total_amount: parseFloat(sum.total_amount || 0),
      },
    });
  } catch (err) {
    console.error('Fetch cancelled collections error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// PUT /api/collections/:id
router.put('/:id', auth, async (req, res) => {
  const { id } = req.params;
  const {
    amount_received,
    amount_cash = 0.00,
    amount_upi = 0.00,
    amount_excess = 0.00,
    document_charges = 0.00,
    payment_mode,
    payment_date,
    remarks
  } = req.body;

  if (!amount_received || parseFloat(amount_received) <= 0 || !payment_mode || !payment_date) {
    return res.status(400).json({ error: 'All fields (amount_received, payment_mode, payment_date) are required' });
  }

  if (parseFloat(amount_received) < parseFloat(document_charges)) {
    return res.status(400).json({ error: 'Total Amount Received cannot be less than Document Charges' });
  }

  const totalSplit = parseFloat(amount_cash) + parseFloat(amount_upi) + parseFloat(amount_excess);
  if (Math.abs(parseFloat(amount_received) - totalSplit) > 0.01) {
    return res.status(400).json({ error: 'Sum of Cash, UPI, and Excess Balance amounts must equal Total Amount Received' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM collections WHERE id = ? AND is_deleted = 0 FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Collection record not found' });
    }

    const loanId = existing[0].loan_id;

    await conn.query(
      `UPDATE collections 
       SET amount_received = ?, amount_cash = ?, amount_upi = ?, amount_excess = ?, document_charges = ?, payment_mode = ?, payment_date = ?, remarks = ?, updated_by = ?
       WHERE id = ?`,
      [amount_received, amount_cash, amount_upi, amount_excess, document_charges, payment_mode, payment_date, remarks || null, req.userId, id]
    );

    await recalculateLoanSchedulesAndExcess(conn, loanId, req.userId);

    const [loanRows] = await conn.query('SELECT excess_balance FROM loans WHERE id = ?', [loanId]);
    const updatedExcess = parseFloat(loanRows[0].excess_balance || 0);

    await logActivity(
      conn,
      req.userId,
      'Payment Edited',
      `Edited payment ID ${id} for loan ID ${loanId}: New amount ₹${amount_received}`
    );

    await conn.commit();
    res.json({ message: 'Payment updated successfully', excess_balance: updatedExcess });
  } catch (err) {
    await conn.rollback();
    console.error('Update collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/collections/:id
router.delete('/:id', auth, async (req, res) => {
  const { id } = req.params;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM collections WHERE id = ? AND is_deleted = 0 FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Collection record not found' });
    }

    const loanId = existing[0].loan_id;

    const cancelReason = req.body?.reason ? String(req.body.reason).trim().slice(0, 500) : null;
    await conn.query(
      'UPDATE collections SET is_deleted = 1, cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ?, restored_at = NULL, restored_by = NULL, updated_by = ? WHERE id = ?',
      [req.userId, cancelReason, req.userId, id]
    );

    await recalculateLoanSchedulesAndExcess(conn, loanId, req.userId);

    await logActivity(
      conn,
      req.userId,
      'Payment Cancelled',
      `Cancelled payment ID ${id} for loan ID ${loanId} (Amount: ₹${existing[0].amount_received})`
    );

    await conn.commit();
    res.json({ message: 'Payment cancelled successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Delete collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// POST /api/collections/:id/restore
router.post('/:id/restore', auth, async (req, res) => {
  const { id } = req.params;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT * FROM collections WHERE id = ? AND is_deleted = 1 FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Cancelled collection record not found' });
    }
    const loanId = existing[0].loan_id;
    await conn.query(
      'UPDATE collections SET is_deleted = 0, restored_at = NOW(), restored_by = ?, updated_by = ? WHERE id = ?',
      [req.userId, req.userId, id]
    );
    await recalculateLoanSchedulesAndExcess(conn, loanId, req.userId);
    await logActivity(conn, req.userId, 'Payment Restored', `Restored payment ID ${id} for loan ID ${loanId}`);
    await conn.commit();
    res.json({ message: 'Payment restored successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Restore collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// POST /api/collections/bulk/:groupCode/restore
router.post('/bulk/:groupCode/restore', auth, async (req, res) => {
  const { groupCode } = req.params;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id, loan_id FROM collections WHERE collection_group = ? AND is_deleted = 1 FOR UPDATE', [groupCode]);
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Cancelled bulk collection not found' });
    }
    await conn.query(
      'UPDATE collections SET is_deleted = 0, restored_at = NOW(), restored_by = ?, updated_by = ? WHERE collection_group = ? AND is_deleted = 1',
      [req.userId, req.userId, groupCode]
    );
    const loanIds = [...new Set(rows.map(r => r.loan_id))];
    for (const lid of loanIds) {
      await recalculateLoanSchedulesAndExcess(conn, lid, req.userId);
    }
    await logActivity(conn, req.userId, 'Bulk Payment Restored', `Restored bulk collection ${groupCode}`);
    await conn.commit();
    res.json({ message: 'Bulk payment restored successfully' });
  } catch (err) {
    await conn.rollback();
    console.error('Restore bulk collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
