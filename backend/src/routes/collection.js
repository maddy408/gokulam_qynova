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
        u.name as created_by_name
      FROM collections c
      LEFT JOIN users u ON c.created_by = u.id
      WHERE c.collection_group IS NOT NULL AND c.is_deleted = 0
      GROUP BY c.collection_group
      ORDER BY MIN(c.id) DESC
      LIMIT 20
    `);

    for (const g of groups) {
      g.total_loans = parseInt(g.total_loans, 10);
      g.total_amount = parseFloat(g.total_amount);
      g.total_cash = parseFloat(g.total_cash);
      g.total_upi = parseFloat(g.total_upi);
      g.total_excess = parseFloat(g.total_excess);

      const [items] = await db.query(`
        SELECT 
          c.id, c.loan_id, c.emi_schedule_id, c.amount_received, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0.00) as amount_excess, c.payment_mode, c.payment_date,
          l.loan_code, cust.name as customer_name, cust.customer_code, cust.mobile, es.installment_number
        FROM collections c
        JOIN loans l ON c.loan_id = l.id
        JOIN customers cust ON l.customer_id = cust.id
        JOIN emi_schedules es ON c.emi_schedule_id = es.id
        WHERE c.collection_group = ? AND c.is_deleted = 0
        ORDER BY c.id ASC
      `, [g.collection_group]);

      for (const item of items) {
        item.amount_received = parseFloat(item.amount_received);
        item.amount_cash = parseFloat(item.amount_cash);
        item.amount_upi = parseFloat(item.amount_upi);
        item.amount_excess = parseFloat(item.amount_excess);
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

module.exports = router;
