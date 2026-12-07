# KafePoint — Viva & Line-by-Line Explanation Guide

Use this quick guide before your Viva so every team member can explain the schema, SQL automation, and code cleanly.

---

## 1. Architecture in 3 Sentences
- **Database (`MySQL 8.0`):** 8 normalized 3NF tables (`kafelo_db`) enforcing data integrity via `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK`, `TRIGGERS`, and a transaction-safe `STORED PROCEDURE`.
- **Backend (`server.js` + `db.js`):** A lightweight Node.js + Express API using `mysql2/promise` that executes raw parameterized SQL queries, views, and procedures directly—no ORM abstraction hiding the SQL.
- **Frontend (`public/`):** A single-page vanilla HTML/CSS/JS app with 3 tabs: **Menu & Order**, **Track & Review**, and **Café Admin & Insights**.

---

## 2. Database Features & How to Explain Each in Viva

### Simple app demonstration (customer → café admin → verified review)
1. Sign in as **Wahid Sadik**, **Neela Akter**, **Tulshi Das Ghosh**, or **Riyajul Jannat**, add a menu item, and place the order.
2. Use **Switch** to sign in as **ChaGunjan**. The active order queue opens automatically. Click **Confirm & Start Preparing**, then **Mark Delivered**. The API only permits the next stage, and the tracking trigger records each change.
3. Use **Switch** to return to the same customer. Their order and review form open automatically after delivery. Choose a star rating, write a comment, and post it. The database trigger verifies that the customer bought that item and the order is complete; the product rating updates on the menu.

The customer menu deliberately shows nine selected products in three categories. The larger seeded catalog stays in the database for the assignment's data-volume and query requirements. For an explanation of every SQL file and its main statements, see [`DATABASE_GUIDE.md`](DATABASE_GUIDE.md).

1. **Why store `unit_price` in `order_items` if `price_bdt` is already in `products`?**
   - If the café raises the price of *Iced Spanish Latte* from `৳290` to `৳320` next month, historical invoices must still show `৳290`. So `unit_price` captures the price at checkout time.

2. **How does `sp_add_order_item` + `START TRANSACTION` prevent overselling?**
   - In `POST /api/orders` (and `sp_place_quick_order`), we open a transaction (`conn.beginTransaction()`), insert the `orders` row, and call `CALL sp_add_order_item(...)` for each cart item.
   - Inside `sp_add_order_item`, `SELECT ... FOR UPDATE` locks the product row, verifies `is_available = 1` and `stock_qty >= p_quantity`, inserts into `order_items`, and deducts `stock_qty`.
   - If *any* item fails (e.g., item #2 is out of stock), `ROLLBACK` undoes the entire order and item #1's stock deduction so the database never enters a half-saved state.

3. **What do the 3 Triggers do?**
   - `trg_orders_after_insert`: Whenever an order is inserted, automatically inserts the initial `'Placed'` log row into `order_tracking`.
   - `trg_orders_after_update`: Whenever `orders.current_status` changes, automatically appends a stage row to `order_tracking`. If the new status is `'Cancelled'`, it also restores `products.stock_qty` via `JOIN order_items` and marks any `Paid` payment as `'Refunded'`.
   - `trg_reviews_before_insert`: Blocks fake or premature reviews at the database layer using `SIGNAL SQLSTATE '45000'` unless the order belongs to that customer, has status `'Completed'`, and contains that product.

4. **Why are Categories 18–20 empty in `02_seed_data.sql`, and why does Product 24 have 0 completed sales?**
   - So our `LEFT JOIN` (`categories` → `products`) and `RIGHT JOIN` (`order_items` → `products`) queries in `04_queries_ep4_roles.sql` produce meaningful non-trivial output during demonstration—showing empty categories and unsold items clearly.

5. **What are your EP4 Investigative Questions & Findings?**
   - **Q1 (Category Revenue vs. Satisfaction):** *Iced Coffee* (`৳2,070`, `5.00★`), *Cakes & Brownies* (`৳1,540`, `5.00★`), and *Cold Brew* (`৳1,075`, `5.00★`) lead revenue while maintaining top ratings, whereas packaged retail items (*Cookies & Biscotti*, *Loose Leaf Tea Tins*) lack verified reviews.
   - **Q2 (Time-of-Day & Service Type):** *Evening Adda (17:00–23:59)* drives the highest order count (8 of 18 completed orders) and higher Dine-In ticket sizes (`৳755.00` avg vs `৳483.33` in Morning), showing strong group hangout behavior in the evening.

---

## 3. Express Backend Walkthrough (`server.js`)
- **Lines 12–28:** Cookie helper `getUserIdFromCookie` reads `kafelo_uid` and fetches the signed-in user from `users`.
- **Lines 33–108:** Auth & Demo routes (`/api/health`, `/api/demo-users`, `/api/auth/login`, `/api/auth/register`, `/api/auth/logout`).
- **Lines 113–175:** Menu & Stock routes (`/api/categories`, `/api/products` querying `vw_product_catalog_ratings`, `/api/products/:id/reviews`, and barista inventory updates).
- **Lines 180–298:** Transactional Order placement (`POST /api/orders` using `CALL sp_add_order_item`), Order tracking detail (`GET /api/orders/:id`), and Status updates (`PATCH /api/orders/:id/status` triggering `trg_orders_after_update`).
- **Lines 303–326:** Verified Review submission (`POST /api/reviews` guarded by `trg_reviews_before_insert` and `uq_verified_review`).
- **Lines 331–381:** Live EP4 SQL Analytics endpoint (`GET /api/analytics`).
