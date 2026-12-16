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
        await conn.query('UPDATE loans SET status = "completed", updated_by = ? WHERE id = ?', [req.userId, loan_id]);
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
    await conn.query('UPDATE loans SET status = "completed", updated_by = ? WHERE id = ?', [userId, loanId]);
  }
}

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

    await conn.query('UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?', [req.userId, id]);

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

module.exports = router;
