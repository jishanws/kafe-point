USE kafelo_db;

SELECT 'users'          AS table_name, COUNT(*) AS row_count FROM users
UNION ALL SELECT 'categories',     COUNT(*) FROM categories
UNION ALL SELECT 'products',       COUNT(*) FROM products
UNION ALL SELECT 'orders',         COUNT(*) FROM orders
UNION ALL SELECT 'order_items',    COUNT(*) FROM order_items
UNION ALL SELECT 'payments',       COUNT(*) FROM payments
UNION ALL SELECT 'order_tracking', COUNT(*) FROM order_tracking
UNION ALL SELECT 'reviews',        COUNT(*) FROM reviews;

SELECT product_id, product_name, price_bdt, stock_qty, prep_minutes
FROM products
WHERE is_available = 1
  AND track_stock = 1
  AND price_bdt <= 260.00
  AND stock_qty >= 20
ORDER BY price_bdt ASC;

SELECT
    payment_method,
    COUNT(*) AS total_orders,
    SUM(paid_amount) AS total_revenue_bdt,
    ROUND(AVG(paid_amount), 2) AS avg_ticket_bdt
FROM payments
WHERE payment_status = 'Paid'
GROUP BY payment_method
HAVING SUM(paid_amount) > 1500.00
ORDER BY total_revenue_bdt DESC;

SELECT
    o.token_number,
    u.full_name AS customer_name,
    o.service_type,
    c.category_name,
    p.product_name,
    oi.quantity,
    oi.unit_price,
    (oi.quantity * oi.unit_price) AS line_total_bdt
FROM orders o
INNER JOIN users u       ON o.customer_id = u.user_id
INNER JOIN order_items oi ON o.order_id = oi.order_id
INNER JOIN products p    ON oi.product_id = p.product_id
INNER JOIN categories c  ON p.category_id = c.category_id
WHERE o.current_status = 'Completed'
ORDER BY o.order_id ASC, oi.order_item_id ASC;

SELECT
    c.category_id,
    c.category_name,
    COUNT(p.product_id) AS product_count,
    COALESCE(SUM(CASE WHEN p.track_stock = 1 THEN p.stock_qty ELSE 0 END), 0) AS total_stock
FROM categories c
LEFT JOIN products p ON c.category_id = p.category_id
GROUP BY c.category_id, c.category_name
ORDER BY product_count DESC, c.category_id ASC;

SELECT
    p.product_id,
    p.product_name,
    p.price_bdt,
    COALESCE(SUM(CASE WHEN o.current_status = 'Completed' THEN oi.quantity ELSE 0 END), 0) AS completed_units_sold
FROM order_items oi
INNER JOIN orders o ON oi.order_id = o.order_id
RIGHT JOIN products p ON oi.product_id = p.product_id
GROUP BY p.product_id, p.product_name, p.price_bdt
ORDER BY completed_units_sold ASC, p.product_id ASC;

SELECT
    u.user_id,
    u.full_name,
    u.email,
    SUM(o.total_amount) AS lifetime_spend_bdt
FROM users u
INNER JOIN orders o ON u.user_id = o.customer_id
WHERE o.current_status = 'Completed'
GROUP BY u.user_id, u.full_name, u.email
HAVING SUM(o.total_amount) > (
    SELECT AVG(customer_total)
    FROM (
        SELECT SUM(total_amount) AS customer_total
        FROM orders
        WHERE current_status = 'Completed'
        GROUP BY customer_id
    ) AS per_customer_totals
)
ORDER BY lifetime_spend_bdt DESC;

SELECT
    p.product_id,
    p.product_name,
    ROUND((SELECT AVG(r2.rating) FROM reviews r2 WHERE r2.product_id = p.product_id), 2) AS product_avg_rating,
    (SELECT COUNT(*) FROM reviews r3 WHERE r3.product_id = p.product_id) AS review_count
FROM products p
WHERE (
    SELECT AVG(r2.rating)
    FROM reviews r2
    WHERE r2.product_id = p.product_id
) > (
    SELECT AVG(rating) FROM reviews
)
ORDER BY product_avg_rating DESC;

SELECT p.product_name, c.category_name, p.price_bdt,
       ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
       COUNT(r.review_id) AS review_count
FROM products p
INNER JOIN categories c ON p.category_id = c.category_id
LEFT JOIN reviews r ON p.product_id = r.product_id
GROUP BY p.product_id, p.product_name, c.category_name, p.price_bdt
HAVING COUNT(r.review_id) > 0
ORDER BY avg_rating DESC, review_count DESC
LIMIT 10;

SELECT o.token_number, u.full_name AS customer_name, o.service_type,
       o.table_number, o.current_status, o.total_amount, pay.payment_status
FROM orders o
INNER JOIN users u ON o.customer_id = u.user_id
LEFT JOIN payments pay ON o.order_id = pay.order_id
WHERE o.current_status IN ('Placed', 'Preparing', 'Ready')
ORDER BY o.created_at ASC;

SELECT
    o.token_number,
    o.service_type,
    MIN(CASE WHEN ot.status_stage = 'Placed'    THEN ot.updated_at END) AS placed_at,
    MAX(CASE WHEN ot.status_stage = 'Completed' THEN ot.updated_at END) AS completed_at,
    TIMESTAMPDIFF(
        MINUTE,
        MIN(CASE WHEN ot.status_stage = 'Placed'    THEN ot.updated_at END),
        MAX(CASE WHEN ot.status_stage = 'Completed' THEN ot.updated_at END)
    ) AS total_minutes
FROM orders o
INNER JOIN order_tracking ot ON o.order_id = ot.order_id
WHERE o.current_status = 'Completed'
GROUP BY o.order_id, o.token_number, o.service_type
ORDER BY total_minutes DESC;

START TRANSACTION;
INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
VALUES (1, 'KFL-TEST-999', 'Dine-In', 'T-10', 'Placed', 0.00, 'Transaction rollback demo');
SET @demo_order_id = LAST_INSERT_ID();
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT @demo_order_id, product_id, 1, price_bdt FROM products WHERE product_id = 1;
UPDATE orders SET total_amount = (SELECT unit_price FROM order_items WHERE order_id = @demo_order_id)
WHERE order_id = @demo_order_id;
SELECT * FROM orders WHERE order_id = @demo_order_id;
ROLLBACK;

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
ORDER BY category_revenue_bdt DESC;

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
         service_type;
