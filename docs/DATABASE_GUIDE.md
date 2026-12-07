# KafePoint Database Guide

This guide explains the SQL in plain language. The SQL files remain the source
of truth; the guide tells you what each statement or block does and why it is
there. Seed rows are explained by table because each row follows the same
`INSERT` pattern.

## Run order

1. `sql/01_schema.sql` creates the database and its tables. **It starts by
   dropping `kafelo_db`, so it deletes that database's existing data.**
2. `sql/02_seed_data.sql` inserts the coursework demo records.
3. `sql/03_views_triggers_procedures.sql` adds saved queries and automatic
   database rules.
4. `sql/04_queries_ep4_roles.sql` contains demonstration and analysis queries.
5. `sql/05_inventory_tracking_migration.sql` is only for an older database
   that does not yet have the stock-tracking columns. Run it once, then rerun
   file 03.

Never run file 01 or `npm run db:init` against a database whose data you need.

## File 01: database and tables

`DROP DATABASE IF EXISTS kafelo_db` removes the old project database if it
exists. `CREATE DATABASE` makes a fresh one; `utf8mb4` supports international
text and `utf8mb4_unicode_ci` sets case-insensitive Unicode comparisons. `USE`
selects it for the statements that follow.

Each `CREATE TABLE` block defines a kind of data. `INT AUTO_INCREMENT` creates
an integer ID automatically. `PRIMARY KEY` makes that ID unique. `NOT NULL`
requires a value; `DEFAULT` supplies one when none is given. `UNIQUE` rejects
duplicates. `ENUM` limits a column to the listed choices. `DATETIME` stores a
date and time, and `CURRENT_TIMESTAMP` fills in the current time by default.

| Table | What one row represents | Main relationships |
|---|---|---|
| `users` | A customer or café staff account | Referenced by orders, tracking, and reviews |
| `categories` | A menu category | One category can contain many products |
| `products` | A drink, snack, or retail item | Belongs to one category |
| `orders` | One customer purchase | Belongs to one user; has items and a payment |
| `order_items` | One product and quantity in an order | Connects orders to products; saves the checkout price |
| `payments` | Payment details for an order | `UNIQUE(order_id)` makes it one payment per order |
| `order_tracking` | One timestamped status update | Belongs to an order; may identify staff who updated it |
| `reviews` | One customer's rating of an ordered product | Tied to an order, product, and customer |

`FOREIGN KEY` requires the referenced row to exist. `ON UPDATE CASCADE` carries
an ID change to related rows. `ON DELETE RESTRICT` prevents deletion when a
related row still depends on it; `CASCADE` deletes dependent rows; `SET NULL`
keeps the tracking record but clears its staff ID. `CHECK` rejects values
outside a rule, such as a negative price or a rating outside 1–5. The order
table's table rule requires a table number for Dine-In orders. The final
`CREATE INDEX` statements help MySQL find commonly searched rows faster.

## File 02: sample data

Each `INSERT INTO table (columns...) VALUES (...)` block adds the listed sample
rows to that table. The column list shows what each value means; each tuple is
one record. Explicit IDs keep the references between sample records readable.
The data covers users, categories, products, 25 example orders, their items,
payments, status history, and verified reviews. Categories 18–20 are empty on
purpose for the LEFT JOIN demonstration. An `UPDATE products` sets
`track_stock = 0` for drinks that do not use inventory tracking.

## File 03: views, triggers, and procedures

`DELIMITER $$` temporarily changes the statement ending marker. That lets a
trigger or procedure contain normal semicolons. `DELIMITER ;` restores the
usual marker at the end.

### Views (saved SELECT queries)

- `vw_product_catalog_ratings` joins products to categories and reviews. It
  returns product details, average rating, and review count. `LEFT JOIN`
  keeps products with no reviews. `AVG`, `COUNT`, `ROUND`, and `COALESCE`
  calculate the rating values and show zero instead of NULL.
- `vw_order_summary` joins orders with customer details and optional payment
  details. `LEFT JOIN` keeps orders that do not have a payment row yet.

### Triggers (automatic rules)

- `trg_orders_after_insert` runs after each order is created and writes its
  initial status to `order_tracking`.
- `trg_orders_after_update` checks whether the status changed. If it did, it
  records the new status. If the order was cancelled, it returns tracked stock
  and marks a paid payment as refunded.
- `trg_reviews_before_insert` runs before a review is saved. It checks that the
  order belongs to the reviewer, is Completed, and contains that product.
  `SIGNAL SQLSTATE '45000'` stops the insert with a readable error if a check
  fails.

`NEW` means the row being inserted or the updated row; `OLD` means the row
before an update. `IF ... THEN` runs a block only when its condition is true.

### Stored procedures (reusable SQL operations)

- `sp_add_order_item` accepts an order, product, and quantity. It rejects a
  non-positive quantity, locks the product row with `FOR UPDATE`, checks that
  the product exists and can be sold, saves the current price in
  `order_items`, reduces tracked stock, and updates the order total. The row
  lock prevents two simultaneous checkouts from spending the same stock.
- `sp_place_quick_order` demonstrates a complete one-item checkout. It starts
  a transaction, creates an order, calls `sp_add_order_item`, creates its
  payment, and commits. If any SQL statement fails, the exception handler
  rolls the whole transaction back and `RESIGNAL` returns the error.

`IN` parameters are inputs and `OUT` parameters return values. `LAST_INSERT_ID`
gets the new order ID. `COMMIT` saves all transaction changes together;
`ROLLBACK` undoes them together.

## File 04: queries and security examples

The first `UNION ALL` query counts rows in every table. Queries Q1–Q9 show
filters, grouping, joins, subqueries, views, and tracking-time calculations.
Q10 deliberately starts a transaction and rolls it back after demonstrating an
order-item insert, so its sample order and stock change are not kept. EP4-Q1
compares category sales and ratings; EP4-Q2 compares order value by service
type and time of day. The role and `GRANT` statements are comments: remove the
leading `--` and run them as a MySQL administrator only if you want database
roles configured.

## File 05: stock migration

This one-time migration adds `track_stock` to products and `stock_tracked` to
order items, with default values and checks. The final `UPDATE` marks selected
drinks as not stock-tracked. It changes the existing database in place and
does not recreate it.
