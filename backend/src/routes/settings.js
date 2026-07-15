const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

// GET /api/settings
router.get('/', auth, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM loan_settings ORDER BY id DESC LIMIT 1');
    if (rows.length === 0) {
      // Return defaults if not seeded yet
      return res.json({
        weekly_collection_day: 1,
        monthly_collection_type: 'day_of_week',
        monthly_collection_day_week_number: 4,
        monthly_collection_day_of_week: 1,
        monthly_collection_date_number: 4
      });
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT /api/settings
router.put('/', auth, async (req, res) => {
  const {
    weekly_collection_day,
    monthly_collection_type,
    monthly_collection_day_week_number,
    monthly_collection_day_of_week,
    monthly_collection_date_number
  } = req.body;

  try {
    const [rows] = await db.query('SELECT id FROM loan_settings LIMIT 1');
    if (rows.length === 0) {
      // Create new settings row
      await db.query(
        `INSERT INTO loan_settings (weekly_collection_day, monthly_collection_type, 
          monthly_collection_day_week_number, monthly_collection_day_of_week, 
          monthly_collection_date_number, updated_by) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          weekly_collection_day,
          monthly_collection_type,
          monthly_collection_day_week_number,
          monthly_collection_day_of_week,
          monthly_collection_date_number,
          req.userId
        ]
      );
    } else {
      // Update existing settings row
      await db.query(
        `UPDATE loan_settings SET weekly_collection_day = ?, monthly_collection_type = ?, 
          monthly_collection_day_week_number = ?, monthly_collection_day_of_week = ?, 
          monthly_collection_date_number = ?, updated_by = ? WHERE id = ?`,
        [
          weekly_collection_day,
          monthly_collection_type,
          monthly_collection_day_week_number,
          monthly_collection_day_of_week,
          monthly_collection_date_number,
          req.userId,
          rows[0].id
        ]
      );
    }
    
    await logActivity(
      db,
      req.userId,
      'Settings Updated',
      `Updated loan scheduling configurations: Weekly Day=${weekly_collection_day}, Monthly Type=${monthly_collection_type}`
    );

    res.json({ message: 'Settings updated successfully' });
  } catch (err) {
    console.error('Settings update error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/settings/disbursement
router.get('/disbursement', auth, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM disbursement_settings ORDER BY loan_type, min_count ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// POST /api/settings/disbursement
router.post('/disbursement', auth, async (req, res) => {
  const { loan_type, min_count, disburse_amount } = req.body;
  if (!loan_type || min_count === undefined || disburse_amount === undefined) {
    return res.status(400).json({ error: 'All fields (loan_type, min_count, disburse_amount) are required' });
  }
  try {
    await db.query(
      `INSERT INTO disbursement_settings (loan_type, min_count, disburse_amount) 
       VALUES (?, ?, ?) 
       ON DUPLICATE KEY UPDATE disburse_amount = ?`,
      [loan_type, parseInt(min_count, 10), parseFloat(disburse_amount), parseFloat(disburse_amount)]
    );

    await logActivity(
      db,
      req.userId,
      'Disbursement Rule Saved',
      `Saved/Updated disbursement rule for ${loan_type} chit (Min paid dues: ${min_count}, Disburse: ₹${disburse_amount})`
    );

    res.json({ message: 'Disbursement rule saved successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// DELETE /api/settings/disbursement/:id
router.delete('/disbursement/:id', auth, async (req, res) => {
  try {
    const [ruleRows] = await db.query('SELECT * FROM disbursement_settings WHERE id = ?', [req.params.id]);
    const ruleInfo = ruleRows.length > 0
      ? `${ruleRows[0].loan_type} chit, min paid: ${ruleRows[0].min_count}, amount: ₹${ruleRows[0].disburse_amount}`
      : `ID ${req.params.id}`;

    await db.query('DELETE FROM disbursement_settings WHERE id = ?', [req.params.id]);
    
    await logActivity(
      db,
      req.userId,
      'Disbursement Rule Deleted',
      `Deleted disbursement rule: ${ruleInfo}`
    );

    res.json({ message: 'Disbursement rule deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

module.exports = router;
