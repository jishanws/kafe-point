const path = require('path');
const http = require('http');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../db');
const app = require('../server');

async function verifyDatabase() {
  console.log('Checking table row counts (>= 20 in each table)...');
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

  const [objects] = await pool.query(`
    SELECT 'view' AS object_type, COUNT(*) AS object_count
    FROM information_schema.views
    WHERE table_schema = DATABASE() AND table_name = 'vw_order_summary'
    UNION ALL
    SELECT 'trigger', COUNT(*)
    FROM information_schema.triggers
    WHERE trigger_schema = DATABASE() AND trigger_name = 'trg_check_review'
    UNION ALL
    SELECT 'procedure', COUNT(*)
    FROM information_schema.routines
    WHERE routine_schema = DATABASE() AND routine_name = 'sp_add_order_item'
      AND routine_type = 'PROCEDURE'
  `);
  console.log('Checking required SQL objects...');
  console.table(objects);
  if (objects.some(object => object.object_count !== 1)) {
    throw new Error('A required view, trigger, or procedure is missing.');
  }
}

async function verifyApi() {
  console.log('Checking Express API endpoints against MySQL...');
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
