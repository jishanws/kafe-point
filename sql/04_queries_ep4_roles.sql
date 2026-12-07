-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- File:    04_queries_ep4_roles.sql
-- Purpose: 12+ Required SQL Queries, EP4 Investigation Queries & DB Roles
-- Guide: Each query comment states the question; SELECT returns columns,
--        FROM chooses tables, JOIN combines related rows, and WHERE filters.
-- ============================================================================

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- VERIFICATION: Confirm >= 20 records exist in EVERY table
-- UNION ALL stacks the eight row counts into one result.
-- ----------------------------------------------------------------------------
SELECT 'users'          AS table_name, COUNT(*) AS row_count FROM users
UNION ALL SELECT 'categories',     COUNT(*) FROM categories
UNION ALL SELECT 'products',       COUNT(*) FROM products
UNION ALL SELECT 'orders',         COUNT(*) FROM orders
UNION ALL SELECT 'order_items',    COUNT(*) FROM order_items
UNION ALL SELECT 'payments',       COUNT(*) FROM payments
UNION ALL SELECT 'order_tracking', COUNT(*) FROM order_tracking
UNION ALL SELECT 'reviews',        COUNT(*) FROM reviews;

-- ============================================================================
-- PART 1: CORE & COMPLEX SQL QUERIES (Section C Requirements)
-- ============================================================================

-- Q1 [Basic SELECT + WHERE + ORDER BY]:
-- Find all available items priced at or below 260 BDT with healthy stock (>= 20)
SELECT product_id, product_name, price_bdt, stock_qty, prep_minutes
FROM products
WHERE is_available = 1
  AND track_stock = 1
  AND price_bdt <= 260.00
  AND stock_qty >= 20
ORDER BY price_bdt ASC;

-- Q2 [GROUP BY + HAVING]:
-- Revenue and order count per payment method for Paid transactions (> 1,500 BDT total)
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

-- Q3 [INNER JOIN - Multi-Table]:
-- Complete itemized receipt view for Completed orders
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

-- Q4 [LEFT JOIN]:
-- List ALL 20 categories and how many products belong to each (highlights empty categories)
SELECT
    c.category_id,
    c.category_name,
    COUNT(p.product_id) AS product_count,
    COALESCE(SUM(CASE WHEN p.track_stock = 1 THEN p.stock_qty ELSE 0 END), 0) AS total_stock
FROM categories c
LEFT JOIN products p ON c.category_id = p.category_id
GROUP BY c.category_id, c.category_name
ORDER BY product_count DESC, c.category_id ASC;

-- Q5 [RIGHT JOIN]:
-- Audit all products against Completed order items to spot items with 0 completed sales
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

-- Q6 [Nested Subquery]:
-- Customers whose total completed spend is above the average customer total spend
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

-- Q7 [Correlated Subquery]:
-- Find products with an average rating higher than the overall store average rating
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

-- Q8 [VIEW Usage]:
-- Query the pre-built views for active cafe queue and top-rated catalog items
SELECT product_name, category_name, price_bdt, avg_rating, review_count
FROM vw_product_catalog_ratings
WHERE review_count > 0
ORDER BY avg_rating DESC, review_count DESC
LIMIT 10;

SELECT token_number, customer_name, service_type, table_number, current_status, total_amount, payment_status
FROM vw_order_summary
WHERE current_status IN ('Placed', 'Preparing', 'Ready')
ORDER BY created_at ASC;

-- Q9 [Order Tracking Audit]:
-- Calculate preparation + service lead time (in minutes) for Completed orders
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

-- Q10 [TRANSACTION + STORED PROCEDURE Demo - Safe Rollback Example]:
-- Demonstrates transaction atomicity when placing an order and rolling back for test
-- ROLLBACK below intentionally removes this test order and restores its stock.
START TRANSACTION;
INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
VALUES (1, 'KFL-TEST-999', 'Dine-In', 'T-10', 'Placed', 0.00, 'Transaction rollback demo');
SET @demo_order_id = LAST_INSERT_ID();
CALL sp_add_order_item(@demo_order_id, 1, 1);
SELECT * FROM orders WHERE order_id = @demo_order_id;
ROLLBACK; -- Undoes test order and stock deduction cleanly

-- Note: To test trg_reviews_before_insert rejection manually in Workbench, run:
-- INSERT INTO reviews (order_id, product_id, customer_id, rating, comment)
-- VALUES (25, 2, 1, 5, 'Should fail because order 25 is still Placed, not Completed');

-- ============================================================================
-- PART 2: EP4 INVESTIGATIVE ANALYSIS QUERIES
-- ============================================================================

-- EP4-Q1: Which product categories drive the highest revenue and unit volume,
--         and do high-volume categories maintain strong customer ratings (>= 4.5)?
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

-- EP4-Q2: How do order volume and average spend differ across Dine-In vs. Takeaway
--         and across cafe time-of-day windows (Morning, Afternoon, Evening Adda)?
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

-- ============================================================================
-- PART 3: SYSTEM ROLES & PRIVILEGES (Section D - Optional DB Security)
-- ============================================================================
-- Run with an admin/root MySQL account to enforce least-privilege access:
-- CREATE ROLE IF NOT EXISTS 'kafelo_customer', 'kafelo_barista', 'kafelo_admin';
-- GRANT SELECT ON kafelo_db.vw_product_catalog_ratings TO 'kafelo_customer';
-- GRANT SELECT, INSERT ON kafelo_db.reviews TO 'kafelo_customer';
-- GRANT EXECUTE ON PROCEDURE kafelo_db.sp_place_quick_order TO 'kafelo_customer';
-- GRANT SELECT, UPDATE ON kafelo_db.orders TO 'kafelo_barista';
-- GRANT SELECT, UPDATE ON kafelo_db.payments TO 'kafelo_barista';
-- GRANT ALL PRIVILEGES ON kafelo_db.* TO 'kafelo_admin';
