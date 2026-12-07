USE kafelo_db;

DROP VIEW IF EXISTS vw_product_catalog_ratings;
DROP VIEW IF EXISTS vw_order_summary;

DROP TRIGGER IF EXISTS trg_orders_after_insert;
DROP TRIGGER IF EXISTS trg_orders_after_update;
DROP TRIGGER IF EXISTS trg_reviews_before_insert;

DROP PROCEDURE IF EXISTS sp_add_order_item;
DROP PROCEDURE IF EXISTS sp_place_quick_order;
