require('dotenv').config({ path: 'backend/.env' });
const db = require('../backend/src/config/db');

async function test() {
  try {
    const [tables] = await db.query("SHOW TABLES");
    console.log("Tables in database:", tables.map(t => Object.values(t)[0]));

    const [disburseSettingsCols] = await db.query("DESCRIBE disbursement_settings");
    console.log("\ndisbursement_settings columns:");
    console.table(disburseSettingsCols.map(c => ({ Field: c.Field, Type: c.Type, Null: c.Null, Key: c.Key })));

    const [loanCols] = await db.query("DESCRIBE loans");
    console.log("\nloans columns of interest:");
    const filteredLoanCols = loanCols
      .filter(c => ['disbursed_amount', 'disbursed_date', 'emi_amount'].includes(c.Field))
      .map(c => ({ Field: c.Field, Type: c.Type, Null: c.Null, Key: c.Key }));
    console.table(filteredLoanCols);

  } catch (e) {
    console.error("Database connection or query failed:", e);
  } finally {
    process.exit(0);
  }
}

test();
