USE kafepoint_db;

DROP VIEW IF EXISTS vw_order_summary;
CREATE VIEW vw_order_summary AS
SELECT o.order_id, o.token_number, o.customer_id, u.full_name AS customer_name,
       o.service_type, o.table_number, o.current_status, o.total_amount,
       o.special_note, o.created_at, p.payment_method, p.payment_status
FROM orders o
INNER JOIN users u ON o.customer_id = u.user_id
LEFT JOIN payments p ON o.order_id = p.order_id;

DELIMITER $$

DROP TRIGGER IF EXISTS trg_check_review$$
CREATE TRIGGER trg_check_review
BEFORE INSERT ON reviews
FOR EACH ROW
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM orders o
        INNER JOIN order_items i ON o.order_id = i.order_id
        WHERE o.order_id = NEW.order_id
          AND o.customer_id = NEW.customer_id
          AND o.current_status = 'Completed'
          AND i.product_id = NEW.product_id
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review must match a completed order and product.';
    END IF;
END$$

DROP PROCEDURE IF EXISTS sp_add_order_item$$
CREATE PROCEDURE sp_add_order_item(
    IN p_order_id INT,
    IN p_product_id INT,
    IN p_quantity INT
)
BEGIN
    DECLARE v_price DECIMAL(10, 2);
    DECLARE v_stock INT;
    DECLARE v_track_stock TINYINT;
    DECLARE v_available TINYINT;

    IF p_quantity <= 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Quantity must be greater than zero.';
    END IF;

    SELECT price_bdt, stock_qty, track_stock, is_available
    INTO v_price, v_stock, v_track_stock, v_available
    FROM products
    WHERE product_id = p_product_id;

    IF v_price IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Product not found.';
    END IF;
    IF v_available = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Product is unavailable.';
    END IF;
    IF v_track_stock = 1 AND v_stock < p_quantity THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Not enough stock.';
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

DELIMITER ;
