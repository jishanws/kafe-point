# KafePoint Database Guide

The database has eight tables. The SQL files create those tables and add the
sample records. The website uses simple SQL queries to read and change data.

## Load the database

1. Run `sql/01_schema.sql` to create the tables. This file drops and recreates
   `kafepoint_db`, so it deletes the old database first.
2. Run `sql/02_seed_data.sql` to add the sample accounts, menu, orders, payments,
   tracking history, and reviews.
3. Run `sql/03_database_features.sql` to add one view, one trigger, and one
   procedure for the course requirements.
4. Run `sql/04_queries_ep4_roles.sql` to see the course queries and examples.
5. On an existing database, select it in MySQL Workbench and run
   `sql/07_rename_legacy_database.sql`, then rerun file 03. This moves the
   tables and updates demo account emails.

`deliverables/kafepoint_complete.sql` combines the schema, sample data, and queries.

## What the tables store

| Table | Stores |
|---|---|
| `users` | Customers and café staff |
| `categories` | Menu categories |
| `products` | Drinks, snacks, and retail items |
| `orders` | Customer orders and their current status |
| `order_items` | Products and quantities in each order |
| `payments` | Payment method and status for an order |
| `order_tracking` | The status history of each order |
| `reviews` | A customer's rating and comment |

IDs connect the tables. For example, `orders.customer_id` points to a user,
and `order_items.order_id` points to an order. A primary key identifies a row.
A foreign key links a row to another table. `NOT NULL` requires a value, and
`UNIQUE` prevents duplicates.

## How the website handles actions

The website uses ordinary `SELECT`, `INSERT`, and `UPDATE` statements. When a
customer places an order, the API creates the order, its items, payment, and
initial tracking row. When staff changes the status, the API updates the order
and adds a tracking row. When a customer writes a review, the API checks that
the order belongs to them, is completed, and contains the product before it
saves the review.

The API uses direct SQL for the app flow. The course objects in file 03 are
small examples: a view combines order and payment details, a trigger blocks an
invalid review, and a procedure adds one order item and updates the total.

## Query examples

`sql/04_queries_ep4_roles.sql` shows how to read the data:

- `WHERE` keeps rows that match a condition.
- `JOIN` combines related tables, such as orders and customers.
- `GROUP BY` collects rows so `COUNT`, `SUM`, and `AVG` can calculate totals.
- A transaction groups order changes so the API can save or undo them together.
