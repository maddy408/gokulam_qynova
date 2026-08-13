const mysql = require('mysql2/promise');

// const dbConfig = {
//   host: '45.199.139.18',
//   user: 'gokul_fi1_gokulFinanceprod',
//   password: 'gokulFin@22072026',
//   database: 'gokul_fi1_chifundprod'
// };

const duplicateSets = [
  { name: 'P.நாகராஜன்', keepId: 2, deleteId: 26 },
  { name: 'M.பொன்ராஜ் -எலக்ட்ரிகல்', keepId: 14, deleteId: 32 },
  { name: 'RPL', keepId: 15, deleteId: 27 },
  { name: 'T.பொன்ராஜ்            மெக்கானிக்', keepId: 30, deleteId: 31 }
];

async function runMerge() {
  console.log('Connecting to production database...');
  let connection;
  try {
    connection = await mysql.createConnection(dbConfig);
    console.log('SUCCESS: Connected to production database!');
    
    for (const set of duplicateSets) {
      console.log(`\nMerging duplicates for "${set.name}": Keep ID ${set.keepId}, Delete ID ${set.deleteId}`);
      
      // Start transaction
      await connection.beginTransaction();
      
      try {
        // 1. Update nominee references in customers
        const [resNominee] = await connection.query(
          'UPDATE customers SET nominee_id = ? WHERE nominee_id = ?',
          [set.keepId, set.deleteId]
        );
        console.log(`  - Updated nominee references: ${resNominee.affectedRows} rows`);

        // 2. Update customer references in loans
        const [resLoans] = await connection.query(
          'UPDATE loans SET customer_id = ? WHERE customer_id = ?',
          [set.keepId, set.deleteId]
        );
        console.log(`  - Updated loan references: ${resLoans.affectedRows} rows`);

        // 3. Delete duplicate customer record
        const [resDelete] = await connection.query(
          'DELETE FROM customers WHERE id = ?',
          [set.deleteId]
        );
        console.log(`  - Deleted duplicate customer record: ${resDelete.affectedRows} row`);

        await connection.commit();
        console.log(`  - Successfully merged "${set.name}"!`);
      } catch (err) {
        await connection.rollback();
        console.error(`  - Failed to merge "${set.name}". Rolled back changes. Error:`, err.message);
      }
    }
    
    console.log('\nMerge process completed!');
  } catch (err) {
    console.error('Database connection failed:', err.message);
  } finally {
    if (connection) {
      await connection.end();
    }
    process.exit(0);
  }
}

runMerge();
