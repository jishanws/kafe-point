const path = require('path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const express = require('express');
const pool = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const CAFE_MENU_PATH = '/cafes/chagunjan';
const DEMO_ACCOUNT_IDS = [1, 2, 3, 4, 21];
const DEMO_LOGIN_PASSWORD = process.env.DEMO_LOGIN_PASSWORD || '';
const ALLOW_DEMO_LOGIN = !IS_PRODUCTION
  || (process.env.ENABLE_DEMO_LOGIN === 'true' && DEMO_LOGIN_PASSWORD.length >= 8);
const SESSION_SECRET = process.env.SESSION_SECRET
  || (IS_PRODUCTION ? '' : crypto.randomBytes(32).toString('hex'));

if (!SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be configured in production.');
}

const scrypt = promisify(crypto.scrypt);
const COOKIE_NAME = 'kafepoint_uid';
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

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
// Helpers: Sessions, Passwords, Auth & Errors
// ----------------------------------------------------------------------------
function safeEqualBuffers(a, b) {
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function isStaff(user) {
  return Boolean(user && (user.role === 'barista' || user.role === 'admin'));
}

function signUserId(userId) {
  const id = String(userId);
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('base64url');
  return `${id}.${sig}`;
}

function getUserIdFromCookie(req) {
  const pair = (req.headers.cookie || '')
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(`${COOKIE_NAME}=`));
  if (!pair) return null;

  const token = pair.slice(COOKIE_NAME.length + 1);
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;

  const idText = token.slice(0, dot);
  if (!/^[1-9]\d*$/.test(idText)) return null;

  const providedSig = Buffer.from(token.slice(dot + 1), 'base64url');
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(idText).digest();
  if (!safeEqualBuffers(providedSig, expectedSig)) return null;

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

async function requireUser(req, res, message = 'Sign in required.') {
  const user = await getCurrentUser(req);
  if (!user) {
    res.status(401).json({ error: message });
    return null;
  }
  return user;
}

async function requireStaff(req, res) {
  const user = await requireUser(req, res);
  if (!user) return null;
  if (!isStaff(user)) {
    res.status(403).json({ error: 'Barista or Admin access required.' });
    return null;
  }
  return user;
}

function setUserCookie(res, userId) {
  res.cookie(COOKIE_NAME, signUserId(userId), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PRODUCTION,
    maxAge: COOKIE_MAX_AGE_MS
  });
}

function clearUserCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PRODUCTION
  });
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
    return safeEqualBuffers(actualKey, expectedKey);
  }
  return !IS_PRODUCTION && storedPassword === password;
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
  if (!ALLOW_DEMO_LOGIN) return res.json({ users: [], passwordRequired: false });

  try {
    const idList = DEMO_ACCOUNT_IDS.join(', ');
    const [rows] = await pool.query(
      `SELECT user_id, full_name, email, role
       FROM users
       WHERE user_id IN (${idList})
       ORDER BY FIELD(user_id, ${idList})`
    );
    res.json({ users: rows, passwordRequired: IS_PRODUCTION });
  } catch (err) {
    respondApiError(res, err, 'Loading demo users');
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    res.json({ user: await getCurrentUser(req) });
  } catch (err) {
    respondApiError(res, err, 'Loading current user');
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password, demoUserId, demoPassword } = req.body || {};
    let user = null;

    if (demoUserId) {
      if (!ALLOW_DEMO_LOGIN) {
        return res.status(403).json({ error: 'Demo sign-in is disabled.' });
      }
      const demoId = parsePositiveInt(demoUserId);
      if (!demoId || !DEMO_ACCOUNT_IDS.includes(demoId)) {
        return res.status(401).json({ error: 'Invalid demo account or access code.' });
      }
      if (IS_PRODUCTION && !safeEqualBuffers(
        Buffer.from(DEMO_LOGIN_PASSWORD),
        Buffer.from(typeof demoPassword === 'string' ? demoPassword : '')
      )) {
        return res.status(401).json({ error: 'Invalid demo account or access code.' });
      }

      const [rows] = await pool.query(
        'SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = ?',
        [demoId]
      );
      user = rows[0] || null;
    } else {
      const [rows] = await pool.query(
        'SELECT user_id, full_name, email, phone, role, password FROM users WHERE email = ?',
        [String(email || '').trim().toLowerCase()]
      );
      const record = rows[0];
      if (record && typeof password === 'string' && await verifyPassword(password, record.password)) {
        const { password: _pw, ...safeUser } = record;
        user = safeUser;
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    setUserCookie(res, user.user_id);
    res.json({ user });
  } catch (err) {
    respondApiError(res, err, 'Sign-in', 500, 'Unable to sign in right now.');
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { full_name, email, phone, password } = req.body || {};
    const fullName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();

    if (!fullName || !cleanEmail || !cleanPhone || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Name, email, phone, and a password of at least 8 characters are required.'
      });
    }

    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password, role)
       VALUES (?, ?, ?, ?, 'customer')`,
      [fullName, cleanEmail, cleanPhone, await hashPassword(password)]
    );

    const [rows] = await pool.query(
      'SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = ?',
      [result.insertId]
    );
    setUserCookie(res, rows[0].user_id);
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    const msg = err.code === 'ER_DUP_ENTRY'
      ? 'Email or phone already registered.'
      : 'Unable to create the account right now.';
    respondApiError(res, err, 'Registration', 400, msg);
  }
});

app.post('/api/auth/logout', (_req, res) => {
  clearUserCookie(res);
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------
// 2. Categories, Menu Products & Reviews
// ----------------------------------------------------------------------------
app.get('/api/categories', async (req, res) => {
  try {
    const sql = req.query.all === '1'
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
    const whereClause = req.query.includeUnavailable === '1' ? '' : 'WHERE p.is_available = 1';
    const [rows] = await pool.query(
      `SELECT p.product_id, p.category_id, c.category_name, p.product_name,
              p.description, p.price_bdt, p.stock_qty, p.track_stock,
              p.prep_minutes, p.is_available,
              ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
              COUNT(r.review_id) AS review_count
       FROM products p
       INNER JOIN categories c ON p.category_id = c.category_id
       LEFT JOIN reviews r ON p.product_id = r.product_id
       ${whereClause}
       GROUP BY p.product_id, p.category_id, c.category_name, p.product_name,
                p.description, p.price_bdt, p.stock_qty, p.track_stock,
                p.prep_minutes, p.is_available
       ORDER BY p.category_id, p.product_id`
    );
    res.json(rows);
  } catch (err) {
    respondApiError(res, err, 'Loading products');
  }
});

app.get('/api/products/:id/reviews', async (req, res) => {
  const productId = parsePositiveInt(req.params.id);
  if (!productId) return res.status(400).json({ error: 'Invalid product ID.' });

  try {
    const [rows] = await pool.query(
      `SELECT r.review_id, r.rating, r.comment, r.created_at, u.full_name AS customer_name
       FROM reviews r
       INNER JOIN users u ON r.customer_id = u.user_id
       WHERE r.product_id = ?
       ORDER BY r.created_at DESC`,
      [productId]
    );
    res.json(rows);
  } catch (err) {
    respondApiError(res, err, 'Loading product reviews');
  }
});

app.patch('/api/products/:id', async (req, res) => {
  try {
    if (!await requireStaff(req, res)) return;
    const productId = parsePositiveInt(req.params.id);
    if (!productId) return res.status(400).json({ error: 'Invalid product ID.' });

    const { stock_qty, track_stock, is_available } = req.body || {};
    const stockQuantity = Number(stock_qty);
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return res.status(400).json({ error: 'Stock quantity must be a non-negative whole number.' });
    }
    if (typeof track_stock !== 'boolean' || typeof is_available !== 'boolean') {
      return res.status(400).json({ error: 'Stock tracking and availability must be set.' });
    }

    await pool.query(
      'UPDATE products SET stock_qty = ?, track_stock = ?, is_available = ? WHERE product_id = ?',
      [stockQuantity, track_stock ? 1 : 0, is_available ? 1 : 0, productId]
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
  const user = await requireUser(req, res, 'Please sign in before placing an order.');
  if (!user) return;
  if (user.role !== 'customer') {
    return res.status(403).json({ error: 'Only customer accounts can place orders.' });
  }

  const { service_type, table_number, payment_method, trx_reference, special_note, items } = req.body || {};
  if (!['Dine-In', 'Takeaway'].includes(service_type)) {
    return res.status(400).json({ error: 'Invalid service type.' });
  }
  if (!['Cash at Counter', 'bKash', 'Nagad', 'Card'].includes(payment_method)) {
    return res.status(400).json({ error: 'Invalid payment method.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty.' });
  }
  if (items.some(it => !parsePositiveInt(it?.product_id) || !parsePositiveInt(it?.quantity))) {
    return res.status(400).json({ error: 'Invalid item or quantity in cart.' });
  }
  if (service_type === 'Dine-In' && !String(table_number || '').trim()) {
    return res.status(400).json({ error: 'Please enter your table number for Dine-In.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const tokenNumber = `KFL-${Math.floor(1000 + Math.random() * 8999)}`;
    const cleanTable = service_type === 'Dine-In' ? table_number.trim() : null;

    const [orderRes] = await conn.query(
      `INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
       VALUES (?, ?, ?, ?, 'Placed', 0.00, ?)`,
      [user.user_id, tokenNumber, service_type, cleanTable, special_note || null]
    );
    const orderId = orderRes.insertId;
    const [[firstStage]] = await conn.query(
      'SELECT tracking_id FROM order_tracking WHERE order_id = ? AND status_stage = \'Placed\' LIMIT 1',
      [orderId]
    );
    if (!firstStage) {
      await conn.query(
        `INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
         VALUES (?, 'Placed', ?, ?)`,
        [orderId, user.user_id, service_type === 'Dine-In'
          ? `Order placed from Table ${cleanTable || 'Counter'}`
          : 'Takeaway order placed via KafePoint']
      );
    }

    for (const item of items) {
      const [[product]] = await conn.query(
        `SELECT price_bdt, stock_qty, track_stock, is_available
         FROM products WHERE product_id = ?`,
        [Number(item.product_id)]
      );
      if (!product) throw new Error('Product not found.');
      if (!product.is_available) throw new Error('Selected product is currently unavailable.');
      if (product.track_stock && product.stock_qty < Number(item.quantity)) {
        throw new Error('Insufficient stock for the requested quantity.');
      }
      await conn.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price, stock_tracked)
         VALUES (?, ?, ?, ?, ?)`,
        [orderId, Number(item.product_id), Number(item.quantity), product.price_bdt, product.track_stock]
      );
      if (product.track_stock) {
        await conn.query(
          'UPDATE products SET stock_qty = stock_qty - ? WHERE product_id = ?',
          [Number(item.quantity), Number(item.product_id)]
        );
      }
      await conn.query(
        'UPDATE orders SET total_amount = total_amount + ? WHERE order_id = ?',
        [Number(product.price_bdt) * Number(item.quantity), orderId]
      );
    }

    const [[orderRow]] = await conn.query('SELECT total_amount FROM orders WHERE order_id = ?', [orderId]);
    const payStatus = payment_method === 'Cash at Counter' ? 'Pending' : 'Paid';
    await conn.query(
      `INSERT INTO payments (order_id, payment_method, payment_status, paid_amount, trx_reference, paid_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [orderId, payment_method, payStatus, orderRow.total_amount, trx_reference || null, payStatus === 'Paid' ? new Date() : null]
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

    const showAll = req.query.scope === 'all' && isStaff(user);
    const whereClause = showAll ? '' : 'WHERE s.customer_id = ?';
    const orderDir = showAll ? 'ASC' : 'DESC';

    const sql = `
      SELECT s.*, u.full_name AS customer_name, u.phone AS customer_phone,
             pay.payment_method, pay.payment_status, pay.trx_reference,
             (SELECT GROUP_CONCAT(CONCAT(p.product_name, ' × ', oi.quantity)
                                  ORDER BY p.product_name SEPARATOR ', ')
              FROM order_items oi
              INNER JOIN products p ON p.product_id = oi.product_id
              WHERE oi.order_id = s.order_id) AS item_summary
      FROM orders s
      INNER JOIN users u ON s.customer_id = u.user_id
      LEFT JOIN payments pay ON s.order_id = pay.order_id
      ${whereClause}
      ORDER BY s.created_at ${orderDir}, s.order_id ${orderDir}
    `;
    const [orders] = await pool.query(sql, showAll ? [] : [user.user_id]);
    res.json(orders);
  } catch (err) {
    respondApiError(res, err, 'Loading orders');
  }
});

app.get('/api/orders/:id', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) return res.status(400).json({ error: 'Invalid order ID.' });

    const [[order]] = await pool.query(
      `SELECT o.*, u.full_name AS customer_name, u.phone AS customer_phone,
              pay.payment_method, pay.payment_status, pay.trx_reference
       FROM orders o
       INNER JOIN users u ON o.customer_id = u.user_id
       LEFT JOIN payments pay ON o.order_id = pay.order_id
       WHERE o.order_id = ?`,
      [orderId]
    );
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.customer_id !== user.user_id && !isStaff(user)) {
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
    const user = await requireUser(req, res);
    if (!user) return;
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) return res.status(400).json({ error: 'Invalid order ID.' });

    const { status } = req.body || {};
    const nextStage = { Placed: 'Preparing', Preparing: 'Ready', Ready: 'Completed' };
    if (!['Preparing', 'Ready', 'Completed', 'Cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const staff = isStaff(user);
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
      if (order.current_status === 'Completed' || order.current_status === 'Cancelled') {
        await conn.rollback();
        return res.status(409).json({ error: `Order is already ${order.current_status} and cannot be changed.` });
      }

      if (status === 'Cancelled') {
        const canCancel = staff || (order.customer_id === user.user_id && order.current_status === 'Placed');
        if (!canCancel) {
          await conn.rollback();
          return res.status(403).json({
            error: 'Only café staff can cancel after preparation starts. Customers can cancel while Placed.'
          });
        }
      } else {
        if (!staff) {
          await conn.rollback();
          return res.status(403).json({ error: 'Only café staff can advance an order.' });
        }
        if (nextStage[order.current_status] !== status) {
          await conn.rollback();
          return res.status(409).json({
            error: `Move this order from ${order.current_status} to ${nextStage[order.current_status]} next.`
          });
        }
      }

      await conn.query('UPDATE orders SET current_status = ? WHERE order_id = ?', [status, orderId]);
      const [[statusEntry]] = await conn.query(
        'SELECT tracking_id FROM order_tracking WHERE order_id = ? AND status_stage = ? LIMIT 1',
        [orderId, status]
      );
      if (!statusEntry) {
        await conn.query(
          `INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
           VALUES (?, ?, ?, ?)`,
          [orderId, status, user.user_id, `Status updated from ${order.current_status} to ${status}`]
        );
      }

      if (status === 'Cancelled' && !statusEntry) {
        await conn.query(
          `UPDATE products p
           INNER JOIN order_items oi ON p.product_id = oi.product_id
           SET p.stock_qty = p.stock_qty + oi.quantity
           WHERE oi.order_id = ? AND oi.stock_tracked = 1`,
          [orderId]
        );
        await conn.query(
          `UPDATE payments SET payment_status = 'Refunded'
           WHERE order_id = ? AND payment_status = 'Paid'`,
          [orderId]
        );
      }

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
// 4. Verified Reviews Route
// ----------------------------------------------------------------------------
app.post('/api/reviews', async (req, res) => {
  try {
    const user = await requireUser(req, res, 'Please sign in first.');
    if (!user) return;

    const { order_id, product_id, rating, comment } = req.body || {};
    const orderId = parsePositiveInt(order_id);
    const productId = parsePositiveInt(product_id);
    const stars = Number(rating);
    const cleanComment = String(comment || '').trim();

    if (!orderId || !productId || !Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'Valid order, product, and rating (1-5) are required.' });
    }
    if (!cleanComment) {
      return res.status(400).json({ error: 'Please write a short comment for your review.' });
    }

    const [[order]] = await pool.query(
      'SELECT current_status FROM orders WHERE order_id = ? AND customer_id = ?',
      [orderId, user.user_id]
    );
    if (!order) return res.status(400).json({ error: 'Review rejected: order does not belong to this customer.' });
    if (order.current_status !== 'Completed') {
      return res.status(400).json({ error: 'Review rejected: you can only review Completed orders.' });
    }
    const [[item]] = await pool.query(
      'SELECT order_item_id FROM order_items WHERE order_id = ? AND product_id = ?',
      [orderId, productId]
    );
    if (!item) return res.status(400).json({ error: 'Review rejected: this product was not part of the order.' });

    await pool.query(
      `INSERT INTO reviews (order_id, product_id, customer_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)`,
      [orderId, productId, user.user_id, stars, cleanComment]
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

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`KafePoint server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
