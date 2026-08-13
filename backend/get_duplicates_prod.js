const mysql = require('mysql2/promise');

async function findDuplicates() {
  console.log('Connecting to production database...');
  try {
    const connection = await mysql.createConnection({
      host: '45.199.139.18',
      user: 'gokulFinanceprod',
      password: 'gokulFin@22072026',
      database: 'gokul_fi1_chifundprod'
    });
    console.log('Connection successful!');

    const [dupBoth] = await connection.query(
      `SELECT name, mobile, COUNT(*) as count, GROUP_CONCAT(customer_code) as codes
       FROM customers 
       GROUP BY name, mobile 
       HAVING COUNT(*) > 1`
    );

    console.log('\n--- DUPLICATES BY BOTH NAME & MOBILE ---');
    console.log(JSON.stringify(dupBoth, null, 2));

    await connection.end();
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

findDuplicates();
