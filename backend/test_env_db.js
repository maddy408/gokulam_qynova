const mysql = require('mysql2/promise');
require('dotenv').config();

async function run() {
  console.log('Testing connection using .env credentials...');
  console.log('Host:', process.env.DB_HOST);
  console.log('User:', process.env.DB_USER);
  console.log('DB:', process.env.DB_NAME);
  
  try {
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });
    console.log('SUCCESS! Connected to database using .env credentials!');
    await connection.end();
  } catch (err) {
    console.error('FAILED:', err.message);
  }
}

run();
