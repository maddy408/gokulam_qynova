const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// POST /api/collections
router.post('/', auth, async (req, res) => {
  const {
    loan_id,
    emi_schedule_id,
    amount_received,
    amount_cash = 0.00,
    amount_upi = 0.00,
    payment_mode,
    payment_date,
    remarks
  } = req.body;

  if (!loan_id || !emi_schedule_id || !amount_received || !payment_mode || !payment_date) {
    return res.status(400).json({ error: 'All fields (loan_id, emi_schedule_id, amount_received, payment_mode, payment_date) are required' });
  }

  // Validate split amounts match total received
  const totalSplit = parseFloat(amount_cash) + parseFloat(amount_upi);
  if (Math.abs(parseFloat(amount_received) - totalSplit) > 0.01) {
    return res.status(400).json({ error: 'Sum of Cash and UPI split amounts must equal the Total Amount Received' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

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
      `INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks || null, req.userId]
    );

    // 3. Update schedule status and amounts
    const newPaidAmount = parseFloat(schedule.amount_paid) + parseFloat(amount_received);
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

    // 4. Check if loan is now fully completed
    const [allSchedules] = await conn.query('SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0', [loan_id]);
    const allPaid = allSchedules.every(s => s.status === 'paid');
    if (allPaid) {
      await conn.query('UPDATE loans SET status = "completed", updated_by = ? WHERE id = ?', [req.userId, loan_id]);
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
    res.json({ message: 'Payment collected successfully', new_status: newStatus });
  } catch (err) {
    await conn.rollback();
    console.error('Collection error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
