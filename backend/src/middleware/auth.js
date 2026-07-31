const jwt = require('jsonwebtoken');

module.exports = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ error: 'Access token required' });
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Token malformed' });
  }

  const db = require('../config/db');

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'gokulam_finance_jwt_secret_key_1010');
    
    // Check if current token matches the last login token in the database (skip in development)
    const isDev = process.env.NODE_ENV === 'development';
    if (!isDev) {
      const [rows] = await db.query('SELECT last_token FROM users WHERE id = ?', [decoded.userId]);
      if (rows.length === 0 || rows[0].last_token !== token) {
        return res.status(401).json({ error: 'Logged in on another device' });
      }
    }

    req.userId = decoded.userId;
    req.userRole = decoded.role;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Token invalid or expired' });
  }
};
