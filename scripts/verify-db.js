const path = require('path');
const http = require('http');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../db');
const app = require('../server');

async function verifyDatabase() {
  console.log('1. Checking table row counts (>= 20 in each table)...');
  const [counts] = await pool.query(`
    SELECT 'users' AS table_name, COUNT(*) AS row_count FROM users
    UNION ALL SELECT 'categories', COUNT(*) FROM categories
    UNION ALL SELECT 'products', COUNT(*) FROM products
    UNION ALL SELECT 'orders', COUNT(*) FROM orders
    UNION ALL SELECT 'order_items', COUNT(*) FROM order_items
    UNION ALL SELECT 'payments', COUNT(*) FROM payments
    UNION ALL SELECT 'order_tracking', COUNT(*) FROM order_tracking
    UNION ALL SELECT 'reviews', COUNT(*) FROM reviews
  `);
  console.table(counts);
  for (const row of counts) {
    if (row.row_count < 20) {
      throw new Error(`Expected >= 20 rows in ${row.table_name}, got ${row.row_count}`);
    }
  }

  console.log('2. Testing transaction + sp_add_order_item + ROLLBACK...');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[productRow]] = await conn.query('SELECT price_bdt FROM products WHERE product_id = 1');
    const [orderRes] = await conn.query(
      `INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
       VALUES (1, 'KFL-VERIFY-999', 'Dine-In', 'T-10', 'Placed', 0.00, 'Verification rollback test')`
    );
    await conn.query('CALL sp_add_order_item(?, ?, ?)', [orderRes.insertId, 1, 1]);
    const [[created]] = await conn.query('SELECT total_amount FROM orders WHERE order_id = ?', [orderRes.insertId]);
    if (Number(created.total_amount) !== Number(productRow.price_bdt)) {
      throw new Error(`Expected order total ${productRow.price_bdt} from sp_add_order_item, got ${created.total_amount}`);
    }
    await conn.rollback();
    console.log('   OK: Stored procedure + rollback verified.');
  } finally {
    conn.release();
  }

  console.log('3. Testing trg_reviews_before_insert blocks reviews on non-Completed orders...');
  let triggerBlocked = false;
  try {
    await pool.query(
      `INSERT INTO reviews (order_id, product_id, customer_id, rating, comment)
       VALUES (25, 2, 1, 5, 'Should be rejected by trigger')`
    );
  } catch (err) {
    if (err.sqlState === '45000') {
      triggerBlocked = true;
      console.log(`   OK: Trigger rejected invalid review (${err.sqlMessage}).`);
    } else {
      throw err;
    }
  }
  if (!triggerBlocked) {
    throw new Error('Expected trg_reviews_before_insert to reject review on Placed order 25.');
  }
}

async function verifyApi() {
  console.log('4. Testing Express API endpoints against live MySQL...');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const check = async (urlPath) => {
      const res = await fetch(`${baseUrl}${urlPath}`);
      const data = await res.json();
      if (!res.ok) throw new Error(`${urlPath} failed (${res.status}): ${JSON.stringify(data)}`);
      return data;
    };

    const health = await check('/api/health');
    const demos = await check('/api/demo-users');
    const categories = await check('/api/categories');
    const products = await check('/api/products');
    const analytics = await check('/api/analytics');

    console.log(`   /api/health -> ${JSON.stringify(health)}`);
    console.log(`   /api/demo-users -> ${demos.users.length} demo accounts`);
    console.log(`   /api/categories -> ${categories.length} non-empty categories`);
    console.log(`   /api/products -> ${products.length} available products`);
    console.log(`   /api/analytics -> ${analytics.kpis.completed_orders} completed orders, ৳${analytics.kpis.total_revenue_bdt} revenue`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  try {
    await verifyDatabase();
    await verifyApi();
    console.log('\nAll database and API checks passed!');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('\nVerification failed:', err.message);
  process.exit(1);
});
