const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../backend/.env') });
const db = require('../backend/src/config/db');

async function check() {
  try {
    const [tzRows] = await db.query("SELECT @@global.time_zone, @@session.time_zone, NOW()");
    console.log('Database Timezone settings:', tzRows[0]);

    const [loans] = await db.query("SELECT id, loan_code, start_date FROM loans LIMIT 5");
    console.log('\nLoans start_date values:');
    console.table(loans);

    const [schedules] = await db.query("SELECT id, loan_id, installment_number, due_date FROM emi_schedules WHERE loan_id = 1 LIMIT 5");
    console.log('\nSchedules due_date for loan ID 1:');
    console.table(schedules.map(s => ({
      ...s,
      due_date_iso: s.due_date,
      due_date_string: s.due_date.toString()
    })));

  } catch (err) {
    console.error(err);
  } finally {
    process.exit(0);
  }
}

check();
