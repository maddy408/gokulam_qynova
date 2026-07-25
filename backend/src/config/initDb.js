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

    await ensureIndex(db, 'collections', 'idx_coll_deleted', 'is_deleted');
    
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
