const db = require('./src/config/db');

async function runMigration() {
  console.log('Starting migration of referer/introducer to nominee...');
  try {
    // 1. Get all customers who have a referer name
    const [customers] = await db.query(
      `SELECT id, customer_code, name, mobile, referer_name, referer_mobile, nominee_id 
       FROM customers 
       WHERE is_deleted = 0 AND (referer_name IS NOT NULL AND referer_name != '')`
    );

    console.log(`Found ${customers.length} customers with introducer info.`);

    let migratedCount = 0;

    for (const cust of customers) {
      const refName = (cust.referer_name || '').trim();
      const refMobile = (cust.referer_mobile || '').trim();

      if (!refName) continue;

      let nomineeId = null;

      // Check if customer with this mobile exists
      if (refMobile) {
        const [existingByMobile] = await db.query(
          'SELECT id FROM customers WHERE mobile = ? AND is_deleted = 0 LIMIT 1',
          [refMobile]
        );
        if (existingByMobile.length > 0) {
          nomineeId = existingByMobile[0].id;
        }
      }

      // If not found by mobile, check by name
      if (!nomineeId) {
        const [existingByName] = await db.query(
          'SELECT id FROM customers WHERE name = ? AND is_deleted = 0 LIMIT 1',
          [refName]
        );
        if (existingByName.length > 0) {
          nomineeId = existingByName[0].id;
        }
      }

      // If nominee still not found, we create a new customer record for this introducer
      if (!nomineeId) {
        const [lastCustomer] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
        const nextId = lastCustomer.length > 0 ? lastCustomer[0].id + 1 : 1;
        const customer_code = `GFCUST${String(nextId).padStart(4, '0')}`;
        const placeholderMobile = refMobile || `0000000000`; // fallback if mobile is empty

        const [insertResult] = await db.query(
          `INSERT INTO customers (customer_code, name, mobile, address, check_numbers, customer_type, created_by) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [customer_code, refName, placeholderMobile, 'Created automatically from Introducer details', null, 'default', null]
        );
        nomineeId = insertResult.insertId;
        console.log(`Created new customer ${refName} (${customer_code}) as nominee.`);
      }

      // Update the customer with the nominee_id
      await db.query(
        'UPDATE customers SET nominee_id = ? WHERE id = ?',
        [nomineeId, cust.id]
      );
      migratedCount++;
    }

    console.log(`Migration completed successfully! Migrated ${migratedCount} customers.`);
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

// Give pool connection test time to log
setTimeout(runMigration, 1000);
