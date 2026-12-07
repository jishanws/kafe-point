-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- File:    03_views_triggers_procedures.sql
-- Purpose: Add saved queries and automatic rules used by the application.
-- Note:    Run AFTER 01_schema.sql and 02_seed_data.sql
-- ============================================================================

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- VIEW 1: Product details plus the average rating and number of reviews.
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS vw_product_catalog_ratings;
CREATE VIEW vw_product_catalog_ratings AS
SELECT
    p.product_id,
    p.category_id,
    c.category_name,
    p.product_name,
    p.description,
    p.price_bdt,
    p.stock_qty,
    p.track_stock,
    p.prep_minutes,
    p.is_available,
    ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
    COUNT(r.review_id) AS review_count
FROM products p
INNER JOIN categories c ON p.category_id = c.category_id
LEFT JOIN reviews r     ON p.product_id = r.product_id
GROUP BY
    p.product_id, p.category_id, c.category_name, p.product_name,
    p.description, p.price_bdt, p.stock_qty, p.track_stock, p.prep_minutes, p.is_available;

-- ----------------------------------------------------------------------------
-- VIEW 2: Order, customer, and optional payment details in one result.
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS vw_order_summary;
CREATE VIEW vw_order_summary AS
SELECT
    o.order_id,
    o.token_number,
    o.customer_id,
    u.full_name AS customer_name,
    u.phone     AS customer_phone,
    o.service_type,
    o.table_number,
    o.current_status,
    o.total_amount,
    o.special_note,
    o.created_at,
    pay.payment_method,
    pay.payment_status,
    pay.trx_reference
FROM orders o
INNER JOIN users u     ON o.customer_id = u.user_id
LEFT JOIN payments pay ON o.order_id = pay.order_id;

-- ----------------------------------------------------------------------------
-- TRIGGERS: Automatically record order changes and enforce review rules.
-- ----------------------------------------------------------------------------
DELIMITER $$

DROP TRIGGER IF EXISTS trg_orders_after_insert$$
CREATE TRIGGER trg_orders_after_insert
AFTER INSERT ON orders
FOR EACH ROW
BEGIN
    -- Save the initial status so every order has a tracking history.
    INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
    VALUES (
        NEW.order_id,
        NEW.current_status,
        NEW.customer_id,
        CASE
            WHEN NEW.service_type = 'Dine-In'
                THEN CONCAT('Order placed from Table ', COALESCE(NEW.table_number, 'Counter'))
            ELSE 'Takeaway order placed via KafePoint'
        END
    );
END$$

DROP TRIGGER IF EXISTS trg_orders_after_update$$
CREATE TRIGGER trg_orders_after_update
AFTER UPDATE ON orders
FOR EACH ROW
BEGIN
    -- Add history only when the status actually changes.
    IF OLD.current_status <> NEW.current_status THEN
        INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
        VALUES (
            NEW.order_id,
            NEW.current_status,
            NULL,
            CONCAT('Status updated from ', OLD.current_status, ' to ', NEW.current_status)
        );

        -- Restore stock and refund paid payments when an order is Cancelled
        IF NEW.current_status = 'Cancelled' THEN
            UPDATE products p
            INNER JOIN order_items oi ON p.product_id = oi.product_id
            SET p.stock_qty = p.stock_qty + oi.quantity
            WHERE oi.order_id = NEW.order_id AND oi.stock_tracked = 1;

            UPDATE payments
            SET payment_status = 'Refunded'
            WHERE order_id = NEW.order_id AND payment_status = 'Paid';
        END IF;
    END IF;
END$$

DROP TRIGGER IF EXISTS trg_reviews_before_insert$$
CREATE TRIGGER trg_reviews_before_insert
BEFORE INSERT ON reviews
FOR EACH ROW
BEGIN
    -- Confirm ownership, completion, and product purchase before saving a review.
    DECLARE v_order_status VARCHAR(20);
    DECLARE v_item_exists  INT DEFAULT 0;

    SELECT current_status INTO v_order_status
    FROM orders
    WHERE order_id = NEW.order_id AND customer_id = NEW.customer_id;

    IF v_order_status IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: order does not belong to this customer.';
    END IF;

    IF v_order_status <> 'Completed' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: you can only review Completed orders.';
    END IF;

    SELECT COUNT(*) INTO v_item_exists
    FROM order_items
    WHERE order_id = NEW.order_id AND product_id = NEW.product_id;

    IF v_item_exists = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: this product was not part of the order.';
    END IF;
END$$

-- ----------------------------------------------------------------------------
-- PROCEDURE 1: Add one item, safely deduct stock, and update the order total.
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_add_order_item$$
CREATE PROCEDURE sp_add_order_item(
    IN p_order_id   INT,
    IN p_product_id INT,
    IN p_quantity   INT
)
BEGIN
    -- Variables hold the product details read from the database.
    DECLARE v_price     DECIMAL(10, 2);
    DECLARE v_stock     INT;
    DECLARE v_available TINYINT(1);
    DECLARE v_track_stock TINYINT(1);

    IF p_quantity <= 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Quantity must be greater than zero.';
    END IF;

    -- Lock the product row so concurrent orders cannot use the same stock.
    SELECT price_bdt, stock_qty, is_available, track_stock
    INTO v_price, v_stock, v_available, v_track_stock
    FROM products
    WHERE product_id = p_product_id
    FOR UPDATE;

    IF v_price IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Product not found.';
    END IF;

    IF v_available = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Selected product is currently unavailable.';
    END IF;

    IF v_track_stock = 1 AND v_stock < p_quantity THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Insufficient stock for the requested quantity.';
    END IF;

    INSERT INTO order_items (order_id, product_id, quantity, unit_price, stock_tracked)
    VALUES (p_order_id, p_product_id, p_quantity, v_price, v_track_stock);

    IF v_track_stock = 1 THEN
        UPDATE products
        SET stock_qty = stock_qty - p_quantity
        WHERE product_id = p_product_id;
    END IF;

    UPDATE orders
    SET total_amount = total_amount + (v_price * p_quantity)
    WHERE order_id = p_order_id;
END$$

-- ----------------------------------------------------------------------------
-- PROCEDURE 2: Demonstrate a complete one-product checkout in one transaction.
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_place_quick_order$$
CREATE PROCEDURE sp_place_quick_order(
    IN  p_customer_id    INT,
    IN  p_service_type   VARCHAR(20),
    IN  p_table_number   VARCHAR(15),
    IN  p_payment_method VARCHAR(30),
    IN  p_trx_reference  VARCHAR(60),
    IN  p_special_note   VARCHAR(255),
    IN  p_product_id     INT,
    IN  p_quantity       INT,
    OUT p_order_id       INT,
    OUT p_token_number   VARCHAR(20)
)
BEGIN
    -- On any SQL error, undo all work and pass the error back to the caller.
    DECLARE v_total DECIMAL(10, 2);
    DECLARE v_pay_status VARCHAR(20);

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION; -- Begin the all-or-nothing checkout

    SET p_token_number = CONCAT('KFL-', FLOOR(1000 + RAND() * 8999));

    INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
    VALUES (p_customer_id, p_token_number, p_service_type, p_table_number, 'Placed', 0.00, p_special_note);

    SET p_order_id = LAST_INSERT_ID();

    CALL sp_add_order_item(p_order_id, p_product_id, p_quantity);

    SELECT total_amount INTO v_total FROM orders WHERE order_id = p_order_id;

    SET v_pay_status = IF(p_payment_method = 'Cash at Counter', 'Pending', 'Paid');

    INSERT INTO payments (order_id, payment_method, payment_status, paid_amount, trx_reference, paid_at)
    VALUES (
        p_order_id,
        p_payment_method,
        v_pay_status,
        v_total,
        p_trx_reference,
        IF(v_pay_status = 'Paid', NOW(), NULL)
    );

    COMMIT; -- Keep the order, item, stock change, and payment together
END$$

DELIMITER ;
