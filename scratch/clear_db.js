const mysql = require('mysql2/promise');

async function main() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'hustle_822_chit_user',
    password: 'Uthish@1010',
    database: 'hustle_822_gokulamfinance'
  });

  console.log('Connected to MySQL database.');

  try {
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    console.log('Disabled foreign key checks.');

    await connection.query('TRUNCATE TABLE collections');
    console.log('Cleared collections.');

    await connection.query('TRUNCATE TABLE emi_schedules');
    console.log('Cleared emi_schedules.');

    await connection.query('TRUNCATE TABLE loans');
    console.log('Cleared loans.');

    await connection.query('TRUNCATE TABLE customers');
    console.log('Cleared customers.');

    await connection.query('TRUNCATE TABLE audit_logs');
    console.log('Cleared audit_logs.');

    await connection.query('UPDATE users SET last_token = NULL');
    console.log('Cleared all user sessions (last_token).');

    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
    console.log('Enabled foreign key checks.');

    console.log('Database successfully cleared!');
  } catch (err) {
    console.error('Error clearing database:', err);
  } finally {
    await connection.end();
  }
}

main();
