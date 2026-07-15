const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

// GET /api/dashboard/stats
router.get('/stats', auth, async (req, res) => {
  try {
    // 1. Query collections sum grouped by weekly/monthly
    const [collectionsQuery] = await db.query(
      `SELECT l.loan_type, SUM(c.amount_received) as collected 
       FROM collections c 
       JOIN loans l ON c.loan_id = l.id 
       WHERE c.is_deleted = 0 AND l.is_deleted = 0
       GROUP BY l.loan_type`
    );

    // 2. Query pending sum (due - paid) grouped by weekly/monthly for unpaid installments
    const [pendingQuery] = await db.query(
      `SELECT l.loan_type, SUM(es.amount_due - es.amount_paid) as pending 
       FROM emi_schedules es 
       JOIN loans l ON es.loan_id = l.id 
       WHERE es.is_deleted = 0 AND l.is_deleted = 0 AND es.status != 'paid' 
       GROUP BY l.loan_type`
    );

    // 3. Query disbursed sum grouped by weekly/monthly
    const [disbursedQuery] = await db.query(
      `SELECT loan_type, SUM(disbursed_amount) as disbursed 
       FROM loans 
       WHERE is_deleted = 0 AND disbursed_amount IS NOT NULL AND disbursed_amount > 0 
       GROUP BY loan_type`
    );
 
    // 4. Construct response object with safety defaults
    const stats = {
      weekly: { collected: 0, pending: 0, disbursed: 0 },
      monthly: { collected: 0, pending: 0, disbursed: 0 },
      total: { collected: 0, pending: 0, disbursed: 0 }
    };
 
    collectionsQuery.forEach(row => {
      if (row.loan_type === 'weekly') stats.weekly.collected = parseFloat(row.collected) || 0;
      if (row.loan_type === 'monthly') stats.monthly.collected = parseFloat(row.collected) || 0;
    });
 
    pendingQuery.forEach(row => {
      if (row.loan_type === 'weekly') stats.weekly.pending = parseFloat(row.pending) || 0;
      if (row.loan_type === 'monthly') stats.monthly.pending = parseFloat(row.pending) || 0;
    });

    disbursedQuery.forEach(row => {
      if (row.loan_type === 'weekly') stats.weekly.disbursed = parseFloat(row.disbursed) || 0;
      if (row.loan_type === 'monthly') stats.monthly.disbursed = parseFloat(row.disbursed) || 0;
    });
 
    // Calculate totals
    stats.total.collected = stats.weekly.collected + stats.monthly.collected;
    stats.total.pending = stats.weekly.pending + stats.monthly.pending;
    stats.total.disbursed = stats.weekly.disbursed + stats.monthly.disbursed;

    res.json(stats);
  } catch (err) {
    console.error('Dashboard stats error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
