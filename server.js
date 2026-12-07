const path = require('path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const express = require('express');
const pool = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CAFE_MENU_PATH = '/cafes/chagunjan';
const demoAccountIds = [1, 2, 3, 4, 21];
const demoLoginPassword = process.env.DEMO_LOGIN_PASSWORD || '';
const sessionSecret = process.env.SESSION_SECRET
  || (process.env.NODE_ENV === 'production' ? '' : crypto.randomBytes(32).toString('hex'));
const allowDemoLogin = process.env.NODE_ENV !== 'production'
  || (process.env.ENABLE_DEMO_LOGIN === 'true' && demoLoginPassword.length >= 8);
const scrypt = promisify(crypto.scrypt);

if (!sessionSecret) {
  throw new Error('SESSION_SECRET must be configured in production.');
}

app.use(express.json({ limit: '32kb' }));
app.get('/', (_req, res) => res.redirect(308, CAFE_MENU_PATH));
app.get(CAFE_MENU_PATH, (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ----------------------------------------------------------------------------
// Signed session cookie and password helpers
// ----------------------------------------------------------------------------
function getUserIdFromCookie(req) {
  const match = (req.headers.cookie || '')
    .split(';')
    .map(value => value.trim())
    .find(value => value.startsWith('kafelo_uid='));
  if (!match) return null;

  const token = match.slice('kafelo_uid='.length);
  const separator = token.lastIndexOf('.');
  if (separator < 1) return null;

  const idText = token.slice(0, separator);
  const providedSignature = Buffer.from(token.slice(separator + 1), 'base64url');
  if (!/^[1-9]\d*$/.test(idText) || !providedSignature.length) return null;

  const expectedSignature = crypto.createHmac('sha256', sessionSecret)
    .update(idText)
    .digest();
  if (providedSignature.length !== expectedSignature.length
    || !crypto.timingSafeEqual(providedSignature, expectedSignature)) {
    return null;
  }

  const id = Number(idText);
  return Number.isSafeInteger(id) ? id : null;
}

async function getCurrentUser(req) {
  const userId = getUserIdFromCookie(req);
  if (!userId) return null;
  const [rows] = await pool.query(
    'SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = ?',
    [userId]
  );
  return rows[0] || null;
}

function setUserCookie(res, userId) {
  const id = String(userId);
  const signature = crypto.createHmac('sha256', sessionSecret).update(id).digest('base64url');
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `kafelo_uid=${id}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`
  );
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`;
}

async function verifyPassword(password, storedPassword) {
  const [scheme, saltText, keyText, extra] = String(storedPassword || '').split('$');
  if (scheme === 'scrypt' && saltText && keyText && !extra) {
    const salt = Buffer.from(saltText, 'base64url');
    const expectedKey = Buffer.from(keyText, 'base64url');
    if (!salt.length || !expectedKey.length) return false;

    const actualKey = await scrypt(password, salt, expectedKey.length);
    return actualKey.length === expectedKey.length
      && crypto.timingSafeEqual(actualKey, expectedKey);
  }

  return process.env.NODE_ENV !== 'production' && storedPassword === password;
}

function respondApiError(res, error, operation, status = 500, message = 'Request failed.') {
  console.error(`${operation} failed:`, error);
  const safeMessage = error?.sqlState === '45000' && typeof error.sqlMessage === 'string'
    ? error.sqlMessage
    : message;
  return res.status(status).json({ error: safeMessage });
}

// ----------------------------------------------------------------------------
// 1. Health & Auth Routes
// ----------------------------------------------------------------------------
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(503).json({ ok: false, error: 'Database unavailable.' });
  }
});

app.get('/api/demo-users', async (_req, res) => {
  if (!allowDemoLogin) return res.json({ users: [], passwordRequired: false });

  try {
    const [rows] = await pool.query(
      `SELECT user_id, full_name, email, role
       FROM users
       WHERE user_id IN (${demoAccountIds.join(', ')})
       ORDER BY FIELD(user_id, ${demoAccountIds.join(', ')})`
    );
    res.json({
      users: rows,
      passwordRequired: process.env.NODE_ENV === 'production'
    });
  } catch (err) {
    respondApiError(res, err, 'Loading demo users');
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    res.json({ user });
  } catch (err) {
    respondApiError(res, err, 'Loading current user');
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password, demoUserId } = req.body || {};
    let user;

    if (demoUserId) {
      if (!allowDemoLogin) {
        return res.status(403).json({ error: 'Demo sign-in is disabled.' });
      }

      const demoId = Number(demoUserId);
      if (!demoAccountIds.includes(demoId)) {
        return res.status(401).json({ error: 'Invalid demo account or access code.' });
      }

      if (process.env.NODE_ENV === 'production') {
        const expected = Buffer.from(demoLoginPassword);
        const provided = Buffer.from(typeof req.body?.demoPassword === 'string'
          ? req.body.demoPassword
          : '');
        if (expected.length !== provided.length
          || !crypto.timingSafeEqual(expected, provided)) {
          return res.status(401).json({ error: 'Invalid demo account or access code.' });
        }
      }

      const [rows] = await pool.query(
        'SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = ?',
        [demoId]
      );
      user = rows[0];
    } else {
      const [rows] = await pool.query(
        'SELECT user_id, full_name, email, phone, role, password FROM users WHERE email = ?',
        [String(email || '').trim().toLowerCase()]
      );
      const record = rows[0];
      if (record && typeof password === 'string'
        && await verifyPassword(password, record.password)) {
        const { password: _storedPassword, ...authenticatedUser } = record;
        user = authenticatedUser;
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    setUserCookie(res, user.user_id);
    res.json({ user });
  } catch (err) {
    console.error('Sign-in failed:', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { full_name, email, phone, password } = req.body || {};
    const fullName = String(full_name || '').trim();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const normalizedPhone = String(phone || '').trim();
    if (!fullName || !normalizedEmail || !normalizedPhone
      || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Name, email, phone, and a password of at least 8 characters are required.'
      });
    }

    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password, role)
       VALUES (?, ?, ?, ?, 'customer')`,
      [fullName, normalizedEmail, normalizedPhone, await hashPassword(password)]
    );

    const [rows] = await pool.query(
      'SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = ?',
      [result.insertId]
    );
    setUserCookie(res, rows[0].user_id);
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    console.error('Registration failed:', err);
    const msg = err.code === 'ER_DUP_ENTRY'
      ? 'Email or phone already registered.'
      : 'Unable to create the account right now.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `kafelo_uid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  );
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------
// 2. Categories, Menu Products & Reviews
// ----------------------------------------------------------------------------
app.get('/api/categories', async (req, res) => {
  try {
    const showAll = req.query.all === '1';
    const sql = showAll
      ? 'SELECT category_id, category_name, description FROM categories ORDER BY category_id'
      : `SELECT DISTINCT c.category_id, c.category_name, c.description
         FROM categories c
         INNER JOIN products p ON c.category_id = p.category_id
         ORDER BY c.category_id`;
    const [rows] = await pool.query(sql);
    res.json(rows);
  } catch (err) {
    respondApiError(res, err, 'Loading categories');
  }
});

app.get('/api/products', async (req, res) => {
  try {
    const includeUnavailable = req.query.includeUnavailable === '1';
    const whereClause = includeUnavailable ? '' : 'WHERE is_available = 1';
    const [rows] = await pool.query(
      `SELECT * FROM vw_product_catalog_ratings ${whereClause} ORDER BY category_id, product_id`
    );
    res.json(rows);
  } catch (err) {
    respondApiError(res, err, 'Loading products');
  }
});

app.get('/api/products/:id/reviews', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.review_id, r.rating, r.comment, r.created_at, u.full_name AS customer_name
       FROM reviews r
       INNER JOIN users u ON r.customer_id = u.user_id
       WHERE r.product_id = ?
       ORDER BY r.created_at DESC`,
      [Number(req.params.id)]
    );
    res.json(rows);
  } catch (err) {
    respondApiError(res, err, 'Loading product reviews');
  }
});

app.post('/api/products', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user || !['barista', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Barista or Admin access required.' });
    }

    const { category_id, product_name, description, price_bdt, stock_qty, prep_minutes } = req.body;
    const [result] = await pool.query(
      `INSERT INTO products (category_id, product_name, description, price_bdt, stock_qty, prep_minutes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [Number(category_id), product_name, description, Number(price_bdt), Number(stock_qty), Number(prep_minutes || 5)]
    );
    res.status(201).json({ product_id: result.insertId });
  } catch (err) {
    respondApiError(res, err, 'Creating product', 400, 'Unable to create product.');
  }
});

app.patch('/api/products/:id', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user || !['barista', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Barista or Admin access required.' });
    }

    const { stock_qty, track_stock, is_available } = req.body;
    const stockQuantity = Number(stock_qty);
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return res.status(400).json({ error: 'Stock quantity must be a non-negative whole number.' });
    }
    if (typeof track_stock !== 'boolean' || typeof is_available !== 'boolean') {
      return res.status(400).json({ error: 'Stock tracking and availability must be set.' });
    }

    await pool.query(
      'UPDATE products SET stock_qty = ?, track_stock = ?, is_available = ? WHERE product_id = ?',
      [stockQuantity, track_stock ? 1 : 0, is_available ? 1 : 0, Number(req.params.id)]
    );
    res.json({ ok: true });
  } catch (err) {
    respondApiError(res, err, 'Updating product', 400, 'Unable to update product.');
  }
});

// ----------------------------------------------------------------------------
// 3. Orders, Live Tracking & Transactions
// ----------------------------------------------------------------------------
app.post('/api/orders', async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in before placing an order.' });
  }
  if (user.role !== 'customer') {
    return res.status(403).json({ error: 'Only customer accounts can place orders.' });
  }

  const { service_type, table_number, payment_method, trx_reference, special_note, items } = req.body;
  if (!['Dine-In', 'Takeaway'].includes(service_type)) {
    return res.status(400).json({ error: 'Invalid service type.' });
  }
  if (!['Cash at Counter', 'bKash', 'Nagad', 'Card'].includes(payment_method)) {
    return res.status(400).json({ error: 'Invalid payment method.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty.' });
  }
  if (items.some(it => !Number.isInteger(Number(it.product_id)) || !Number.isInteger(Number(it.quantity)) || Number(it.quantity) <= 0)) {
    return res.status(400).json({ error: 'Invalid item or quantity in cart.' });
  }
  if (service_type === 'Dine-In' && (!table_number || !table_number.trim())) {
    return res.status(400).json({ error: 'Please enter your table number for Dine-In.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const tokenNumber = `KFL-${Math.floor(1000 + Math.random() * 8999)}`;
    const cleanTable = service_type === 'Dine-In' ? table_number.trim() : null;

    // Inserting into orders fires trg_orders_after_insert to record 'Placed'
    const [orderRes] = await conn.query(
      `INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
       VALUES (?, ?, ?, ?, 'Placed', 0.00, ?)`,
      [user.user_id, tokenNumber, service_type, cleanTable, special_note || null]
    );
    const orderId = orderRes.insertId;

    // Call Stored Procedure per item: checks stock, inserts order_items, updates stock & total
    for (const item of items) {
      await conn.query('CALL sp_add_order_item(?, ?, ?)', [
        orderId,
        Number(item.product_id),
        Number(item.quantity)
      ]);
    }

    const [[orderRow]] = await conn.query(
      'SELECT total_amount FROM orders WHERE order_id = ?',
      [orderId]
    );

    const payStatus = payment_method === 'Cash at Counter' ? 'Pending' : 'Paid';
    await conn.query(
      `INSERT INTO payments (order_id, payment_method, payment_status, paid_amount, trx_reference, paid_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        payment_method,
        payStatus,
        orderRow.total_amount,
        trx_reference || null,
        payStatus === 'Paid' ? new Date() : null
      ]
    );

    await conn.commit();
    res.status(201).json({ order_id: orderId, token_number: tokenNumber, total_amount: orderRow.total_amount });
  } catch (err) {
    await conn.rollback();
    respondApiError(res, err, 'Placing order', 400, 'Unable to place order.');
  } finally {
    conn.release();
  }
});

app.get('/api/orders', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) return res.json([]);

    const showAll = req.query.scope === 'all' && ['barista', 'admin'].includes(user.role);
    const sql = showAll
      ? `SELECT s.*,
                (SELECT GROUP_CONCAT(CONCAT(p.product_name, ' × ', oi.quantity)
                                     ORDER BY p.product_name SEPARATOR ', ')
                 FROM order_items oi JOIN products p ON p.product_id = oi.product_id
                 WHERE oi.order_id = s.order_id) AS item_summary
         FROM vw_order_summary s
         ORDER BY created_at ASC, order_id ASC`
      : `SELECT s.*,
                (SELECT GROUP_CONCAT(CONCAT(p.product_name, ' × ', oi.quantity)
                                     ORDER BY p.product_name SEPARATOR ', ')
                 FROM order_items oi JOIN products p ON p.product_id = oi.product_id
                 WHERE oi.order_id = s.order_id) AS item_summary
         FROM vw_order_summary s
         WHERE customer_id = ?
         ORDER BY created_at DESC, order_id DESC`;

    const [orders] = showAll ? await pool.query(sql) : await pool.query(sql, [user.user_id]);
    res.json(orders);
  } catch (err) {
    respondApiError(res, err, 'Loading orders');
  }
});

app.get('/api/orders/:id', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });

    const orderId = Number(req.params.id);
    const [[order]] = await pool.query('SELECT * FROM vw_order_summary WHERE order_id = ?', [orderId]);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    if (order.customer_id !== user.user_id && !['barista', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const [items] = await pool.query(
      `SELECT oi.order_item_id, oi.product_id, p.product_name, oi.quantity, oi.unit_price,
              EXISTS (
                SELECT 1 FROM reviews r
                WHERE r.order_id = oi.order_id
                  AND r.product_id = oi.product_id
                  AND r.customer_id = ?
              ) AS already_reviewed
       FROM order_items oi
       INNER JOIN products p ON oi.product_id = p.product_id
       WHERE oi.order_id = ?`,
      [order.customer_id, orderId]
    );

    const [tracking] = await pool.query(
      `SELECT tracking_id, status_stage, note, updated_at
       FROM order_tracking
       WHERE order_id = ?
       ORDER BY updated_at ASC, tracking_id ASC`,
      [orderId]
    );

    res.json({ order, items, tracking });
  } catch (err) {
    respondApiError(res, err, 'Loading order details');
  }
});

app.patch('/api/orders/:id/status', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required.' });

    const orderId = Number(req.params.id);
    const { status } = req.body;
    const validStatuses = ['Placed', 'Preparing', 'Ready', 'Completed', 'Cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const isStaff = ['barista', 'admin'].includes(user.role);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[order]] = await conn.query(
        'SELECT order_id, customer_id, current_status FROM orders WHERE order_id = ? FOR UPDATE',
        [orderId]
      );
      if (!order) {
        await conn.rollback();
        return res.status(404).json({ error: 'Order not found.' });
      }

      if (['Completed', 'Cancelled'].includes(order.current_status)) {
        await conn.rollback();
        return res.status(409).json({ error: `Order is already ${order.current_status} and cannot be changed.` });
      }

      const nextStage = { Placed: 'Preparing', Preparing: 'Completed', Ready: 'Completed' };
      const customerCancelling = order.customer_id === user.user_id
        && status === 'Cancelled'
        && order.current_status === 'Placed';
      const staffCancelling = isStaff
        && status === 'Cancelled'
        && ['Placed', 'Preparing', 'Ready'].includes(order.current_status);

      if (!isStaff && !customerCancelling) {
        await conn.rollback();
        return res.status(403).json({ error: 'Only café staff can advance an order. Customers can cancel their own order while it is Placed.' });
      }

      if (isStaff && status !== 'Cancelled' && nextStage[order.current_status] !== status) {
        await conn.rollback();
        return res.status(409).json({ error: `Move this order from ${order.current_status} to ${nextStage[order.current_status]} next.` });
      }

      if (status === 'Cancelled' && !customerCancelling && !staffCancelling) {
        await conn.rollback();
        return res.status(409).json({ error: 'Orders can only be cancelled before delivery.' });
      }

      // The trigger records stage history and restores stock/refunds on cancellation.
      await conn.query('UPDATE orders SET current_status = ? WHERE order_id = ?', [status, orderId]);

      // If an order is completed with Cash at Counter, settle it in the same transaction.
      if (status === 'Completed') {
        await conn.query(
          `UPDATE payments SET payment_status = 'Paid', paid_at = NOW()
           WHERE order_id = ? AND payment_status = 'Pending'`,
          [orderId]
        );
      }

      await conn.commit();
      res.json({ ok: true });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    respondApiError(res, err, 'Updating order status', 400, 'Unable to update order status.');
  }
});

// ----------------------------------------------------------------------------
// 4. Verified Reviews Route (Validated by MySQL Trigger trg_reviews_before_insert)
// ----------------------------------------------------------------------------
app.post('/api/reviews', async (req, res) => {
  try {
    const user = await getCurrentUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in first.' });

    const { order_id, product_id, rating, comment } = req.body;
    if (!comment || !comment.trim()) {
      return res.status(400).json({ error: 'Please write a short comment for your review.' });
    }

    await pool.query(
      `INSERT INTO reviews (order_id, product_id, customer_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)`,
      [Number(order_id), Number(product_id), user.user_id, Number(rating), comment.trim()]
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'You already reviewed this item for this order.' });
    }
    respondApiError(res, err, 'Submitting review', 400, 'Unable to submit review.');
  }
});

// ----------------------------------------------------------------------------
// 5. EP4 Investigative SQL Analytics Route
// ----------------------------------------------------------------------------
app.get('/api/analytics', async (_req, res) => {
  try {
    const [[kpis]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM orders WHERE current_status = 'Completed') AS completed_orders,
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE current_status = 'Completed') AS total_revenue_bdt,
        (SELECT ROUND(COALESCE(AVG(rating), 0), 2) FROM reviews) AS overall_avg_rating,
        (SELECT COUNT(*) FROM orders WHERE current_status IN ('Placed', 'Preparing', 'Ready')) AS active_queue_count
    `);

    const [categoryPerformance] = await pool.query(`
      SELECT
        c.category_name,
        SUM(oi.quantity) AS units_sold,
        SUM(oi.quantity * oi.unit_price) AS category_revenue_bdt,
        ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
        COUNT(DISTINCT r.review_id) AS verified_reviews
      FROM categories c
      INNER JOIN products p     ON c.category_id = p.category_id
      INNER JOIN order_items oi ON p.product_id = oi.product_id
      INNER JOIN orders o       ON oi.order_id = o.order_id
      LEFT JOIN reviews r       ON r.product_id = p.product_id AND r.order_id = o.order_id
      WHERE o.current_status = 'Completed'
      GROUP BY c.category_id, c.category_name
      ORDER BY category_revenue_bdt DESC
    `);

    const [timePatterns] = await pool.query(`
      SELECT
        CASE
          WHEN HOUR(created_at) BETWEEN 8  AND 11 THEN 'Morning (08:00-11:59)'
          WHEN HOUR(created_at) BETWEEN 12 AND 16 THEN 'Afternoon (12:00-16:59)'
          ELSE 'Evening Adda (17:00-23:59)'
        END AS time_window,
        service_type,
        COUNT(*) AS completed_orders,
        SUM(total_amount) AS total_revenue_bdt,
        ROUND(AVG(total_amount), 2) AS avg_order_value_bdt
      FROM orders
      WHERE current_status = 'Completed'
      GROUP BY time_window, service_type
      ORDER BY FIELD(time_window, 'Morning (08:00-11:59)', 'Afternoon (12:00-16:59)', 'Evening Adda (17:00-23:59)'),
               service_type
    `);

    res.json({ kpis, categoryPerformance, timePatterns });
  } catch (err) {
    respondApiError(res, err, 'Loading analytics');
  }
});

// Start local server when run directly; Vercel imports the Express app
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`KafePoint server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
