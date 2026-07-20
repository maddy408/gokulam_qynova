const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../backend/.env') });
const db = require('../backend/src/config/db');

async function clearSessions() {
  try {
    console.log('Connecting to database and clearing user sessions...');
    const [result] = await db.query('UPDATE users SET last_token = NULL');
    console.log(`Successfully cleared active sessions. Affected rows: ${result.affectedRows}`);
  } catch (err) {
    console.error('Error clearing sessions:', err.message);
  } finally {
    process.exit(0);
  }
}

clearSessions();
