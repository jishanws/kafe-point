const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

/**
 * Split a SQL script that may contain `DELIMITER $$` directives into
 * individual executable SQL statements.
 */
function splitSqlStatements(sqlText) {
  const statements = [];
  let delimiter = ';';
  let buffer = '';

  for (const rawLine of sqlText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const delimMatch = trimmed.match(/^DELIMITER\s+(\S+)$/i);
    if (delimMatch) {
      if (buffer.trim()) {
        statements.push(buffer.trim());
        buffer = '';
      }
      delimiter = delimMatch[1];
      continue;
    }

    // Skip standalone SQL line comments when buffer is empty
    if (!buffer.trim() && (trimmed === '' || trimmed.startsWith('--'))) {
      continue;
    }

    buffer += rawLine + '\n';

    if (trimmed.endsWith(delimiter)) {
      const stmt = buffer.trim();
      const withoutDelim = stmt.slice(0, stmt.length - delimiter.length).trim();
      if (withoutDelim) {
        statements.push(withoutDelim);
      }
      buffer = '';
    }
  }

  if (buffer.trim()) {
    statements.push(buffer.trim());
  }
  return statements;
}

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    allowPublicKeyRetrieval: process.env.DB_SSL !== 'true',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined
  });

  try {
    const files = [
      '01_schema.sql',
      '02_seed_data.sql',
      '03_views_triggers_procedures.sql'
    ];

    for (const file of files) {
      const fullPath = path.join(__dirname, '..', 'sql', file);
      const sqlText = fs.readFileSync(fullPath, 'utf8');
      const statements = splitSqlStatements(sqlText);
      console.log(`Running ${file} (${statements.length} statements)...`);
      for (const stmt of statements) {
        await conn.query(stmt);
      }
    }

    const [counts] = await conn.query(`
      SELECT 'users' AS table_name, COUNT(*) AS row_count FROM kafelo_db.users
      UNION ALL SELECT 'categories', COUNT(*) FROM kafelo_db.categories
      UNION ALL SELECT 'products', COUNT(*) FROM kafelo_db.products
      UNION ALL SELECT 'orders', COUNT(*) FROM kafelo_db.orders
      UNION ALL SELECT 'order_items', COUNT(*) FROM kafelo_db.order_items
      UNION ALL SELECT 'payments', COUNT(*) FROM kafelo_db.payments
      UNION ALL SELECT 'order_tracking', COUNT(*) FROM kafelo_db.order_tracking
      UNION ALL SELECT 'reviews', COUNT(*) FROM kafelo_db.reviews
    `);

    console.log('\nDatabase initialized successfully! Row counts:');
    console.table(counts);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('Failed to initialize database:', err.message);
  process.exit(1);
});
