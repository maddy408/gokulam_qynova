const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

const requireAdmin = (req, res, next) => {
  const role = String(req.userRole || '').toLowerCase();
  if (role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required for Recycle Bin operations' });
  }
  next();
};

// GET /api/recycle-bin
// Lists archived/completed chits in Recycle Bin with search by customer name, mobile, or chit ID
router.get('/', auth, requireAdmin, async (req, res) => {
  const { search = '', reason = 'all', page = 1, limit = 25 } = req.query;

  try {
    let whereClause = 'WHERE l.is_recycled = 1';
    const params = [];

    const normalizedSearch = String(search || '').trim().replace(/\s+/g, ' ');
    if (normalizedSearch) {
      const s = `%${normalizedSearch}%`;
      whereClause += `
        AND (
          LOWER(TRIM(c.name)) LIKE LOWER(?)
          OR LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?)
          OR LOWER(TRIM(COALESCE(c.customer_code, ''))) LIKE LOWER(?)
          OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?)
        )
      `;
      params.push(s, s, s, s);
    }

    if (reason === 'auto_completed' || reason === 'manual_admin') {
      whereClause += ' AND l.recycle_reason = ?';
      params.push(reason);
    }

    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total
       FROM loans l
       INNER JOIN customers c ON l.customer_id = c.id
       ${whereClause}`,
      params
    );

    const p = Math.max(parseInt(page, 10) || 1, 1);
    const lmt = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
    const offset = (p - 1) * lmt;

    const [rows] = await db.query(
      `SELECT
         l.id,
         l.customer_id,
         l.loan_code,
         l.loan_amount,
         l.emi_amount,
         l.loan_type,
         l.no_of_count,
         l.start_date,
         l.status,
         l.completed_at,
         l.disbursed_amount,
         l.disbursed_date,
         l.created_at AS joining_date,
         l.is_recycled,
         l.recycled_at,
         l.recycled_by,
         l.recycle_reason,
         COALESCE(l.original_status, l.status) AS original_status,
         c.name AS customer_name,
         c.customer_code,
         c.mobile,
         u.name AS recycled_by_name,
         COALESCE(es_agg.total_installments, 0) AS total_installments,
         COALESCE(es_agg.paid_installments, 0) AS paid_installments,
         COALESCE(es_agg.unpaid_installments, 0) AS unpaid_installments,
         COALESCE(es_agg.total_paid, 0) AS total_paid,
         COALESCE(es_agg.pending_amount, 0) AS pending_amount,
         es_agg.last_schedule_paid_date,
         col_agg.last_collection_date
       FROM loans l
       INNER JOIN customers c ON l.customer_id = c.id
       LEFT JOIN users u ON l.recycled_by = u.id
       LEFT JOIN (
         SELECT
           loan_id,
           COUNT(*) AS total_installments,
           SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_installments,
           SUM(CASE WHEN status != 'paid' THEN 1 ELSE 0 END) AS unpaid_installments,
           SUM(amount_paid) AS total_paid,
           SUM(GREATEST(0, amount_due - amount_paid)) AS pending_amount,
           MAX(paid_date) AS last_schedule_paid_date
         FROM emi_schedules
         WHERE is_deleted = 0
         GROUP BY loan_id
       ) es_agg ON es_agg.loan_id = l.id
       LEFT JOIN (
         SELECT
           loan_id,
           MAX(payment_date) AS last_collection_date
         FROM collections
         WHERE is_deleted = 0
         GROUP BY loan_id
       ) col_agg ON col_agg.loan_id = l.id
       ${whereClause}
       ORDER BY l.recycled_at DESC, l.id DESC
       LIMIT ? OFFSET ?`,
      [...params, lmt, offset]
    );

    const items = rows.map((row) => {
      const origStatus = row.original_status || row.status;
      const isCompleted = origStatus === 'completed' || origStatus === 'foreclosed';
      const completionDate = isCompleted
        ? (row.last_collection_date || row.last_schedule_paid_date || row.completed_at || null)
        : null;

      return {
        id: row.id,
        customer_id: row.customer_id,
        loan_code: row.loan_code,
        loan_amount: parseFloat(row.loan_amount || 0),
        emi_amount: parseFloat(row.emi_amount || 0),
        loan_type: row.loan_type,
        no_of_count: parseInt(row.no_of_count || 0, 10),
        joining_date: row.joining_date || null,
        start_date: row.start_date || null,
        completion_date: completionDate,
        total_installments: parseInt(row.total_installments || 0, 10) || parseInt(row.no_of_count || 0, 10),
        paid_installments: parseInt(row.paid_installments || 0, 10),
        unpaid_installments: parseInt(row.unpaid_installments || 0, 10),
        total_paid: parseFloat(row.total_paid || 0),
        pending_amount: parseFloat(row.pending_amount || 0),
        original_status: origStatus,
        recycled_at: row.recycled_at || null,
        recycled_by: row.recycled_by || null,
        recycle_reason: row.recycle_reason || 'manual_admin',
        moved_by_label: row.recycle_reason === 'auto_completed'
          ? 'Automatic'
          : (row.recycled_by_name || 'Admin'),
        customer_name: row.customer_name,
        customer_code: row.customer_code,
        mobile: row.mobile || null,
        disbursed_amount: row.disbursed_amount !== null ? parseFloat(row.disbursed_amount) : null,
        disbursed_date: row.disbursed_date || null,
      };
    });

    res.json({ items, total, page: p, limit: lmt });
  } catch (err) {
    console.error('Fetch recycle bin error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/recycle-bin/:id
// Inspect complete customer, chit, installment, payment, and disbursement details of an archived chit
router.get('/:id', auth, requireAdmin, async (req, res) => {
  const loanId = parseInt(req.params.id, 10);
  if (!Number.isFinite(loanId) || loanId <= 0) {
    return res.status(400).json({ error: 'Invalid chit ID' });
  }

  try {
    const [rows] = await db.query(
      `SELECT
         l.*,
         l.created_at AS joining_date,
         COALESCE(l.original_status, l.status) AS resolved_original_status,
         c.name AS customer_name,
         c.customer_code,
         c.mobile,
         c.address,
         COALESCE(c.nominee_name, nom.name) AS nominee_name,
         u.name AS recycled_by_name
       FROM loans l
       INNER JOIN customers c ON l.customer_id = c.id
       LEFT JOIN customers nom ON c.nominee_id = nom.id
       LEFT JOIN users u ON l.recycled_by = u.id
       WHERE l.id = ? AND l.is_recycled = 1`,
      [loanId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Archived chit record not found in Recycle Bin' });
    }

    const loan = rows[0];

    const [schedules] = await db.query(
      `SELECT id, installment_number, due_date, amount_due, amount_paid, status, paid_date
       FROM emi_schedules
       WHERE loan_id = ? AND is_deleted = 0
       ORDER BY installment_number ASC`,
      [loanId]
    );

    const [payments] = await db.query(
      `SELECT
         col.id, col.emi_schedule_id, es.installment_number,
         col.amount_received, col.amount_cash, col.amount_upi, col.amount_excess,
         col.document_charges, col.payment_mode, col.payment_date, col.remarks,
         col.collection_group, u.name AS collector_name
       FROM collections col
       LEFT JOIN emi_schedules es ON col.emi_schedule_id = es.id
       LEFT JOIN users u ON col.created_by = u.id
       WHERE col.loan_id = ? AND col.is_deleted = 0
       ORDER BY col.payment_date DESC, col.id DESC`,
      [loanId]
    );

    const [disbursements] = await db.query(
      `SELECT ld.*, u.name AS created_by_name
       FROM loan_disbursements ld
       LEFT JOIN users u ON ld.created_by = u.id
       WHERE ld.loan_id = ? AND ld.is_deleted = 0
       ORDER BY ld.disbursed_date ASC, ld.id ASC`,
      [loanId]
    );

    const origStatus = loan.resolved_original_status;
    const isCompleted = origStatus === 'completed' || origStatus === 'foreclosed';
    const lastPayDate = payments.length > 0 ? payments[0].payment_date : null;
    const lastPaidScheduleDate = schedules.reduce(
      (latest, s) => (s.paid_date && (!latest || s.paid_date > latest) ? s.paid_date : latest),
      null
    );
    const expectedCompletionDate = schedules.length > 0 ? schedules[schedules.length - 1].due_date : null;

    res.json({
      id: loan.id,
      loan_code: loan.loan_code,
      loan_amount: parseFloat(loan.loan_amount || 0),
      emi_amount: parseFloat(loan.emi_amount || 0),
      loan_type: loan.loan_type,
      no_of_count: parseInt(loan.no_of_count || 0, 10),
      original_status: origStatus,
      joining_date: loan.joining_date || null,
      start_date: loan.start_date || null,
      completion_date: isCompleted ? (lastPayDate || lastPaidScheduleDate || loan.completed_at || null) : null,
      expected_completion_date: !isCompleted ? expectedCompletionDate : null,
      recycled_at: loan.recycled_at || null,
      recycle_reason: loan.recycle_reason || 'manual_admin',
      moved_by_label: loan.recycle_reason === 'auto_completed' ? 'Automatic' : (loan.recycled_by_name || 'Admin'),
      disbursed_amount: loan.disbursed_amount !== null ? parseFloat(loan.disbursed_amount) : null,
      disbursed_date: loan.disbursed_date || null,
      customer: {
        id: loan.customer_id,
        name: loan.customer_name,
        customer_code: loan.customer_code,
        mobile: loan.mobile || null,
        address: loan.address || null,
        nominee_name: loan.nominee_name || null,
      },
      schedules: schedules.map((s) => ({
        ...s,
        amount_due: parseFloat(s.amount_due || 0),
        amount_paid: parseFloat(s.amount_paid || 0),
      })),
      payments: payments.map((p) => ({
        ...p,
        amount_received: parseFloat(p.amount_received || 0),
        amount_cash: parseFloat(p.amount_cash || 0),
        amount_upi: parseFloat(p.amount_upi || 0),
        amount_excess: parseFloat(p.amount_excess || 0),
        document_charges: parseFloat(p.document_charges || 0),
      })),
      disbursements: disbursements.map((d) => ({
        ...d,
        disbursed_amount: parseFloat(d.disbursed_amount || 0),
        document_charges: parseFloat(d.document_charges || 0),
        remaining_balance: parseFloat(d.remaining_balance || 0),
      })),
    });
  } catch (err) {
    console.error('Fetch recycle bin detail error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/recycle-bin/loans/:id
// Admin-only: manually move a chit to Recycle Bin (soft archive, preserves all payment & installment history)
router.post('/loans/:id', auth, requireAdmin, async (req, res) => {
  const loanId = parseInt(req.params.id, 10);
  if (!Number.isFinite(loanId) || loanId <= 0) {
    return res.status(400).json({ error: 'Invalid chit ID' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT * FROM loans WHERE id = ? AND is_recycled = 0 AND is_deleted = 0 FOR UPDATE',
      [loanId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Active chit not found or already in Recycle Bin' });
    }

    const loan = rows[0];
    const [custRows] = await conn.query('SELECT name FROM customers WHERE id = ?', [loan.customer_id]);
    const custName = custRows.length > 0 ? custRows[0].name : 'Unknown';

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
      [req.userId, loan.status, req.userId, loanId]
    );

    await logActivity(
      conn,
      req.userId,
      'Chit Moved to Recycle Bin',
      `Admin moved chit ${loan.loan_code} (${custName}, status: ${loan.status}) to Recycle Bin`
    );

    await conn.commit();
    res.json({ message: 'Chit moved to Recycle Bin successfully', id: loanId });
  } catch (err) {
    await conn.rollback();
    console.error('Move to recycle bin error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// POST /api/recycle-bin/:id/restore
// Admin-only: restore a chit from Recycle Bin to its exact original status without duplicating records
router.post('/:id/restore', auth, requireAdmin, async (req, res) => {
  const loanId = parseInt(req.params.id, 10);
  if (!Number.isFinite(loanId) || loanId <= 0) {
    return res.status(400).json({ error: 'Invalid chit ID' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT * FROM loans WHERE id = ? AND is_recycled = 1 FOR UPDATE',
      [loanId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Chit record not found in Recycle Bin' });
    }

    const loan = rows[0];
    const restoredStatus = loan.original_status || loan.status || 'active';

    const [custRows] = await conn.query('SELECT name FROM customers WHERE id = ?', [loan.customer_id]);
    const custName = custRows.length > 0 ? custRows[0].name : 'Unknown';

    await conn.query(
      `UPDATE loans
       SET is_recycled = 0,
           is_deleted = 0,
           status = ?,
           recycled_at = NULL,
           recycled_by = NULL,
           recycle_reason = NULL,
           original_status = NULL,
           updated_by = ?
       WHERE id = ?`,
      [restoredStatus, req.userId, loanId]
    );

    await logActivity(
      conn,
      req.userId,
      'Chit Restored from Recycle Bin',
      `Admin restored chit ${loan.loan_code} (${custName}) with status: ${restoredStatus}`
    );

    await conn.commit();
    res.json({
      message: 'Chit restored successfully',
      id: loanId,
      restored_status: restoredStatus,
    });
  } catch (err) {
    await conn.rollback();
    console.error('Restore from recycle bin error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
