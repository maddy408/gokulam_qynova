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

const ensureColumn = async (dbPool, tableName, columnName, columnDef) => {
  try {
    const [rows] = await dbPool.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
       LIMIT 1`,
      [tableName, columnName]
    );
    if (rows.length === 0) {
      console.log(`Adding column ${columnName} to ${tableName}...`);
      await dbPool.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
    }
  } catch (e) {
    console.error(`Failed to ensure column ${tableName}.${columnName}:`, e.message);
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

    // Execute each SQL statement (route CREATE INDEX IF NOT EXISTS through ensureIndex for MySQL 8 compatibility)
    for (const rawStatement of sqlStatements) {
      const statement = rawStatement.replace(/--[^\r\n]*/g, '').trim();
      if (!statement) continue;
      const idxMatch = statement.match(/^CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+(\w+)\s+ON\s+(\w+)\s*\((.+)\)$/is);
      if (idxMatch) {
        await ensureIndex(db, idxMatch[2], idxMatch[1], idxMatch[3]);
      } else {
        await db.query(statement);
      }
    }

    // Ensure database performance indexes
    console.log('Verifying performance indexes...');
    await ensureColumn(db, 'loans', 'chit_card_brought', 'TINYINT(1) DEFAULT 0');
    await ensureColumn(db, 'loans', 'chit_card_brought_at', 'DATETIME NULL');
    await ensureColumn(db, 'loans', 'chit_card_brought_by', 'INT NULL');
    await ensureColumn(db, 'loans', 'completed_at', 'DATETIME NULL');
    await ensureColumn(db, 'loans', 'is_recycled', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(db, 'loans', 'recycled_at', 'DATETIME NULL');
    await ensureColumn(db, 'loans', 'recycled_by', 'INT NULL');
    await ensureColumn(db, 'loans', 'recycle_reason', 'VARCHAR(50) NULL');
    await ensureColumn(db, 'loans', 'original_status', 'VARCHAR(50) NULL');
    await ensureIndex(db, 'loans', 'idx_loans_recycled', 'is_recycled, recycled_at');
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
    throw err;
  }
};

module.exports = initDatabase;
