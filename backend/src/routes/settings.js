const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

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
    res.json({ message: 'Settings updated successfully' });
  } catch (err) {
    console.error('Settings update error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
