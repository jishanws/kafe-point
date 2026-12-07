-- Apply once to an existing database, then rerun 03_views_triggers_procedures.sql.
USE kafelo_db;

ALTER TABLE products
    ADD COLUMN track_stock TINYINT(1) NOT NULL DEFAULT 1 AFTER stock_qty,
    ADD CONSTRAINT chk_products_track_stock CHECK (track_stock IN (0, 1));

ALTER TABLE order_items
    ADD COLUMN stock_tracked TINYINT(1) NOT NULL DEFAULT 1 AFTER unit_price,
    ADD CONSTRAINT chk_items_stock_tracked CHECK (stock_tracked IN (0, 1));

UPDATE products
SET track_stock = 0
WHERE product_id IN (1, 4, 8, 9, 28, 29, 30);
