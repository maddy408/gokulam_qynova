const fs = require('fs');
const path = require('path');
const db = require('./db');
const seedDatabase = require('./seed');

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
    
    console.log('Database tables verified/created successfully.');
    
    // Run seed data
    await seedDatabase();

  } catch (err) {
    console.error('Critical database initialization error:', err.message);
  }
};

module.exports = initDatabase;
