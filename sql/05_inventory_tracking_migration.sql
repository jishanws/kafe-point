-- Apply once to an existing database, then rerun 03_views_triggers_procedures.sql.
-- Select the existing project database; this migration does not recreate it.
USE kafelo_db;

-- Add a switch that lets each product opt in or out of stock tracking.
ALTER TABLE products
    ADD COLUMN track_stock TINYINT(1) NOT NULL DEFAULT 1 AFTER stock_qty,
    ADD CONSTRAINT chk_products_track_stock CHECK (track_stock IN (0, 1));

-- Remember whether each old or new order line affected product stock.
ALTER TABLE order_items
    ADD COLUMN stock_tracked TINYINT(1) NOT NULL DEFAULT 1 AFTER unit_price,
    ADD CONSTRAINT chk_items_stock_tracked CHECK (stock_tracked IN (0, 1));

-- Drinks are not tracked; snacks and retail items keep the default tracking.
UPDATE products
SET track_stock = 0
WHERE product_id IN (1, 4, 8, 9, 28, 29, 30);
