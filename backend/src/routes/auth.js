const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const auth = require('../middleware/auth');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const user = rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Check if user is already logged in on another active session
    const isDev = process.env.NODE_ENV === 'development';
    if (isDev) {
      // In development, clear the dev session by setting last_token to NULL, bypassing the block
      await db.query('UPDATE users SET last_token = NULL WHERE id = ?', [user.id]);
    } else if (user.last_token) {
      try {
        jwt.verify(user.last_token, process.env.JWT_SECRET || 'gokulam_finance_jwt_secret_key_1010');
        // If verify succeeds, it means there is an active session on another device! Block login!
        return res.status(400).json({ error: 'User is already logged in on another device. Please log out from that device first.' });
      } catch (jwtErr) {
        // Token is expired or invalid, we can overwrite it
      }
    }

    // Sign JWT
    const token = jwt.sign(
      { userId: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET || 'gokulam_finance_jwt_secret_key_1010',
      { expiresIn: '24h' }
    );

    // Save active token in database to prevent duplicate login sessions on other devices
    await db.query('UPDATE users SET last_token = ? WHERE id = ?', [token, user.id]);

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/auth/me
router.get('/me', auth, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT id, username, name, role FROM users WHERE id = ?', [req.userId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user: rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/auth/logout
router.post('/logout', auth, async (req, res) => {
  try {
    await db.query('UPDATE users SET last_token = NULL WHERE id = ?', [req.userId]);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/auth/users
router.get('/users', auth, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT id, username, name, role FROM users ORDER BY name ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
