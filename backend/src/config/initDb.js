const fs = require('fs');
const path = require('path');
const db = require('./db');
const seedDatabase = require('./seed');

const ensureIndex = async (dbPool, tableName, indexName, columnName) => {
  try {
    const [rows] = await dbPool.query(
      `SELECT INDEX_NAME 
       FROM INFORMATION_SCHEMA.STATISTICS 
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? 
       LIMIT 1`,
      [tableName, indexName]
    );

    if (rows.length === 0) {
      console.log(`Creating index ${indexName} on ${tableName}(${columnName})...`);
      await dbPool.query(`CREATE INDEX ${indexName} ON ${tableName} (${columnName})`);
    }
  } catch (e) {
    console.error(`Failed to ensure index ${indexName}:`, e.message);
  }
};

const initDatabase = async () => {
  try {
    console.log('Initializing MySQL Database schema...');
    
    // Read schema.sql
    const schemaPath = path.join(__dirname, '..', 'schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    // Strip all line comments (-- ...) and blank lines before splitting
    const sqlContent = rawSql
      .split('\n')
      .map(line => line.replace(/--.*$/, '').trim())  // remove inline -- comments
      .filter(line => line.length > 0)
      .join('\n');
    
    // Split SQL file by semicolons, filtering out empty statements
    const sqlStatements = sqlContent
      .split(';')
      .map(statement => statement.trim())
      .filter(statement => statement.length > 0);

    // Execute each SQL statement
    for (const statement of sqlStatements) {
      await db.query(statement);
    }

    // Dynamically alter users table to add last_token if it doesn't exist (for existing databases)
    try {
      await db.query('SELECT last_token FROM users LIMIT 1');
    } catch (e) {
      console.log('Adding last_token column to users table...');
      await db.query('ALTER TABLE users ADD COLUMN last_token VARCHAR(500) NULL');
    }

    // Dynamically alter loans table to add disbursed_amount and disbursed_date if they don't exist
    try {
      await db.query('SELECT disbursed_amount FROM loans LIMIT 1');
    } catch (e) {
      console.log('Adding disbursed_amount and disbursed_date columns to loans table...');
      await db.query('ALTER TABLE loans ADD COLUMN disbursed_amount DECIMAL(15, 2) NULL, ADD COLUMN disbursed_date DATE NULL');
    }

    // Dynamically alter customers table to add customer_type if it doesn't exist
    try {
      await db.query('SELECT customer_type FROM customers LIMIT 1');
    } catch (e) {
      console.log('Adding customer_type column to customers table...');
      await db.query("ALTER TABLE customers ADD COLUMN customer_type ENUM('default', 'special') DEFAULT 'default'");
    }

    // Dynamically alter customers table to add nominee_id if it doesn't exist
    try {
      await db.query('SELECT nominee_id FROM customers LIMIT 1');
    } catch (e) {
      console.log('Adding nominee_id column to customers table...');
      await db.query('ALTER TABLE customers ADD COLUMN nominee_id INT NULL');
      await db.query('ALTER TABLE customers ADD CONSTRAINT fk_customers_nominee FOREIGN KEY (nominee_id) REFERENCES customers(id) ON DELETE SET NULL');
    }

    // Dynamically alter customers table to add nominee_name if it doesn't exist
    try {
      await db.query('SELECT nominee_name FROM customers LIMIT 1');
    } catch (e) {
      console.log('Adding nominee_name column to customers table...');
      await db.query('ALTER TABLE customers ADD COLUMN nominee_name VARCHAR(255) NULL');
    }

    // Dynamically alter customers table to add aadhaar_number if it doesn't exist
    try {
      await db.query('SELECT aadhaar_number FROM customers LIMIT 1');
    } catch (e) {
      console.log('Adding aadhaar_number column to customers table...');
      await db.query('ALTER TABLE customers ADD COLUMN aadhaar_number VARCHAR(20) NULL');
    }

    // Dynamically alter loans table to add excess_balance if it doesn't exist
    try {
      await db.query('SELECT excess_balance FROM loans LIMIT 1');
    } catch (e) {
      console.log('Adding excess_balance column to loans table...');
      await db.query('ALTER TABLE loans ADD COLUMN excess_balance DECIMAL(15, 2) DEFAULT 0.00');
    }

    // Dynamically alter collections table to add amount_excess if it doesn't exist
    try {
      await db.query('SELECT amount_excess FROM collections LIMIT 1');
    } catch (e) {
      console.log('Adding amount_excess column to collections table...');
      await db.query('ALTER TABLE collections ADD COLUMN amount_excess DECIMAL(15, 2) DEFAULT 0.00');
    }

    // Dynamically alter tables to add is_deleted if they don't exist
    const tablesToAlter = ['customers', 'loans', 'collections', 'emi_schedules'];
    for (const table of tablesToAlter) {
      try {
        await db.query(`SELECT is_deleted FROM ${table} LIMIT 1`);
      } catch (e) {
        console.log(`Adding is_deleted column to ${table} table...`);
        await db.query(`ALTER TABLE ${table} ADD COLUMN is_deleted TINYINT(1) DEFAULT 0`);
      }
    }

    // Ensure database performance indexes
    console.log('Verifying performance indexes...');
    await ensureIndex(db, 'customers', 'idx_cust_deleted', 'is_deleted');
    await ensureIndex(db, 'customers', 'idx_cust_type', 'customer_type');
    await ensureIndex(db, 'customers', 'idx_cust_name', 'name');
    await ensureIndex(db, 'customers', 'idx_cust_mobile', 'mobile');

    await ensureIndex(db, 'loans', 'idx_loans_deleted', 'is_deleted');
    await ensureIndex(db, 'loans', 'idx_loans_type', 'loan_type');
    await ensureIndex(db, 'loans', 'idx_loans_status', 'status');

    await ensureIndex(db, 'emi_schedules', 'idx_emi_deleted', 'is_deleted');
    await ensureIndex(db, 'emi_schedules', 'idx_emi_status', 'status');

    // Perform Introducer to Nominee Migration
    try {
      const [customersWithReferer] = await db.query(
        `SELECT id, customer_code, name, mobile, referer_name, referer_mobile, nominee_id 
         FROM customers 
         WHERE is_deleted = 0 AND (referer_name IS NOT NULL AND referer_name != '')`
      );

      if (customersWithReferer.length > 0) {
        console.log(`Found ${customersWithReferer.length} customers with introducer info. Running migration...`);
        for (const cust of customersWithReferer) {
          const refName = (cust.referer_name || '').trim();
          const refMobile = (cust.referer_mobile || '').trim();

          if (!refName) continue;

          let nomineeId = null;

          if (refMobile) {
            const [existingByMobile] = await db.query(
              'SELECT id FROM customers WHERE mobile = ? AND is_deleted = 0 LIMIT 1',
              [refMobile]
            );
            if (existingByMobile.length > 0) {
              nomineeId = existingByMobile[0].id;
            }
          }

          if (!nomineeId) {
            const [existingByName] = await db.query(
              'SELECT id FROM customers WHERE name = ? AND is_deleted = 0 LIMIT 1',
              [refName]
            );
            if (existingByName.length > 0) {
              nomineeId = existingByName[0].id;
            }
          }

          if (!nomineeId) {
            const [lastCustomer] = await db.query('SELECT id FROM customers ORDER BY id DESC LIMIT 1');
            const nextId = lastCustomer.length > 0 ? lastCustomer[0].id + 1 : 1;
            const customer_code = `GFCUST${String(nextId).padStart(4, '0')}`;
            const placeholderMobile = refMobile || `0000000000`;

            const [insertResult] = await db.query(
              `INSERT INTO customers (customer_code, name, mobile, address, check_numbers, customer_type, created_by) 
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [customer_code, refName, placeholderMobile, 'Created automatically from Introducer details', null, 'default', null]
            );
            nomineeId = insertResult.insertId;
          }

          // Update the customer
          await db.query(
            'UPDATE customers SET nominee_id = ?, referer_name = NULL, referer_mobile = NULL WHERE id = ?',
            [nomineeId, cust.id]
          );
        }
        console.log('Introducer to Nominee migration completed successfully!');
      }
    } catch (migErr) {
      console.error('Introducer migration failed:', migErr.message);
    }

    console.log('Database tables verified/created successfully.');
    
    // Run seed data
    await seedDatabase();

    // Clear active sessions in development environment on startup
    if (process.env.NODE_ENV === 'development') {
      console.log('Development environment: clearing all user sessions on startup...');
      await db.query('UPDATE users SET last_token = NULL');
    }

  } catch (err) {
    console.error('Critical database initialization error:', err.message);
  }
};

module.exports = initDatabase;
