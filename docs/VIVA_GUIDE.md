# KafePoint Viva Guide

## Explain the database briefly

KafePoint stores café accounts, products, orders, payments, order history, and
reviews in eight related MySQL tables. IDs connect rows between tables. The
database uses primary keys, foreign keys, and simple checks to keep the data
consistent.

## What each table does

- `users`: customer and staff accounts.
- `categories`: menu sections.
- `products`: menu and retail products.
- `orders`: one customer's order and its current status.
- `order_items`: the products and quantities in an order.
- `payments`: payment method and payment status.
- `order_tracking`: a row for each order status update.
- `reviews`: a customer's rating and comment for a product.

## Walkthrough

1. Sign in as a customer and place an order. The API writes the order, items,
   payment, and first tracking row.
2. Sign in as ChaGunjan and move the order through Preparing, Ready, and
   Completed. Each change updates the order and adds a tracking row.
3. Return to the customer account and review a product from the completed
   order. The API checks the order and product before saving the review.

## Common questions

**Why does `order_items` store `unit_price`?**

It saves the price at the time of purchase. If the menu price changes later,
the old order still shows its original price.

**What is a foreign key?**

A foreign key connects a row to a real row in another table. For example,
`orders.customer_id` must match an ID in `users`.

**What does a transaction do?**

It groups order changes together. The API commits them if the order succeeds and
rolls them back if a step fails.

**Where is the order logic?**

Most app actions are in `server.js`, using regular `SELECT`, `INSERT`, and
`UPDATE` statements. The database also includes three small course examples:

- `vw_order_summary` joins orders with their customer and payment.
- `trg_check_review` checks that a review is for the customer's completed order.
- `sp_add_order_item` saves one item and adds its price to the order total.
