const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../backend/.env') });
const db = require('../backend/src/config/db');

async function migrate() {
  try {
    // 1. Get count of Sunday schedules
    const [sundayRows] = await db.query(
      "SELECT id, loan_id, installment_number, due_date FROM emi_schedules WHERE DAYOFWEEK(due_date) = 1"
    );
    console.log(`Found ${sundayRows.length} schedule records currently set on Sundays.`);

    if (sundayRows.length > 0) {
      console.log('Shifting all Sunday schedules to Mondays...');
      // 2. Perform the update: Add 1 day to any due_date falling on a Sunday
      const [updateResult] = await db.query(
        "UPDATE emi_schedules SET due_date = DATE_ADD(due_date, INTERVAL 1 DAY) WHERE DAYOFWEEK(due_date) = 1"
      );
      console.log(`Successfully updated ${updateResult.affectedRows} records in the database.`);
    } else {
      console.log('No Sunday schedule records found. Database is already clean.');
    }

  } catch (err) {
    console.error('Migration failed:', err);
  } finally {
    process.exit(0);
  }
}

migrate();
