const db = require('./src/config/db');

async function clearAllTables() {
  try {
    console.log('Connecting to database and clearing all tables except users...');
    
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    
    const tables = [
      'collections',
      'emi_schedules',
      'loans',
      'customers',
      'loan_settings',
      'disbursement_settings'
    ];
    
    for (const table of tables) {
      console.log(`Truncating table ${table}...`);
      await db.query(`TRUNCATE TABLE \`${table}\``);
    }
    
    await db.query('SET FOREIGN_KEY_CHECKS = 1');
    console.log('All tables (except users) cleared successfully!');
  } catch (err) {
    console.error('Error clearing tables:', err.message);
  } finally {
    process.exit(0);
  }
}

clearAllTables();
