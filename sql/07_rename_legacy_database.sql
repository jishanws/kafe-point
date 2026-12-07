SET @source_db = DATABASE();

DROP VIEW IF EXISTS vw_product_catalog_ratings;
DROP VIEW IF EXISTS vw_order_summary;
DROP TRIGGER IF EXISTS trg_orders_after_insert;
DROP TRIGGER IF EXISTS trg_orders_after_update;
DROP TRIGGER IF EXISTS trg_reviews_before_insert;
DROP TRIGGER IF EXISTS trg_check_review;
DROP PROCEDURE IF EXISTS sp_add_order_item;
DROP PROCEDURE IF EXISTS sp_place_quick_order;

CREATE DATABASE kafepoint_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

SET @move_tables = CONCAT(
  'RENAME TABLE `', @source_db, '`.users TO kafepoint_db.users, ',
  '`', @source_db, '`.categories TO kafepoint_db.categories, ',
  '`', @source_db, '`.products TO kafepoint_db.products, ',
  '`', @source_db, '`.orders TO kafepoint_db.orders, ',
  '`', @source_db, '`.order_items TO kafepoint_db.order_items, ',
  '`', @source_db, '`.payments TO kafepoint_db.payments, ',
  '`', @source_db, '`.order_tracking TO kafepoint_db.order_tracking, ',
  '`', @source_db, '`.reviews TO kafepoint_db.reviews'
);
PREPARE move_tables FROM @move_tables;
EXECUTE move_tables;
DEALLOCATE PREPARE move_tables;

UPDATE kafepoint_db.users
SET email = CONCAT(SUBSTRING_INDEX(email, '@', 1), '@kafepoint.bd')
WHERE user_id BETWEEN 1 AND 22;

SET @drop_old_database = CONCAT('DROP DATABASE `', @source_db, '`');
PREPARE drop_old_database FROM @drop_old_database;
EXECUTE drop_old_database;
DEALLOCATE PREPARE drop_old_database;
