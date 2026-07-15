const db = require('../config/db');

/**
 * Logs an activity to the audit_logs table.
 * Accepts either a db pool or a connection (to participate in transaction).
 */
async function logActivity(connOrDb, userId, actionType, details) {
  try {
    const target = connOrDb || db;
    await target.query(
      'INSERT INTO audit_logs (user_id, action_type, details) VALUES (?, ?, ?)',
      [userId, actionType, details]
    );
  } catch (err) {
    console.error('Failed to insert audit log:', err.message);
  }
}

module.exports = { logActivity };
