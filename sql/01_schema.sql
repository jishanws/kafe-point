-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- Course:  DBMS Lab Mini Project (Group 2: E-Commerce Order Tracking & Review)
-- File:    01_schema.sql
-- Target:  MySQL 8.0+ (Compatible with MySQL Workbench)
-- Purpose: Rebuild the database tables and their data-integrity rules.
-- Warning: This file drops kafelo_db and deletes its existing data.
-- ============================================================================

DROP DATABASE IF EXISTS kafelo_db;
CREATE DATABASE kafelo_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- 1. USERS: One row per customer or staff account.
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    user_id     INT AUTO_INCREMENT PRIMARY KEY, -- Unique account ID
    full_name   VARCHAR(100) NOT NULL,
    email       VARCHAR(120) NOT NULL UNIQUE,
    phone       VARCHAR(20)  NOT NULL UNIQUE,
    password    VARCHAR(100) NOT NULL,
    role        ENUM('customer', 'barista', 'admin') NOT NULL DEFAULT 'customer', -- Account type
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP -- Account creation time
);

-- ----------------------------------------------------------------------------
-- 2. CATEGORIES: One row per menu category.
-- ----------------------------------------------------------------------------
CREATE TABLE categories (
    category_id    INT AUTO_INCREMENT PRIMARY KEY, -- Unique category ID
    category_name  VARCHAR(80) NOT NULL UNIQUE,
    description    VARCHAR(255) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 3. PRODUCTS: One row per drink, snack, or retail item.
-- ----------------------------------------------------------------------------
CREATE TABLE products (
    product_id     INT AUTO_INCREMENT PRIMARY KEY, -- Unique product ID
    category_id    INT NOT NULL, -- Category that contains this product
    product_name   VARCHAR(120) NOT NULL UNIQUE,
    description    VARCHAR(255) NOT NULL,
    price_bdt      DECIMAL(10, 2) NOT NULL, -- Current price in Bangladeshi taka
    stock_qty      INT NOT NULL DEFAULT 0, -- Units currently in stock
    track_stock    TINYINT(1) NOT NULL DEFAULT 1, -- Whether orders reduce stock
    prep_minutes   INT NOT NULL DEFAULT 5, -- Estimated preparation time
    is_available   TINYINT(1) NOT NULL DEFAULT 1, -- Whether customers can order it
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, -- Product creation time

    -- A product must belong to an existing category.
    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories(category_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    -- These checks reject invalid prices, stock, tracking flags, and prep times.
    CONSTRAINT chk_products_price CHECK (price_bdt > 0),
    CONSTRAINT chk_products_stock CHECK (stock_qty >= 0),
    CONSTRAINT chk_products_track_stock CHECK (track_stock IN (0, 1)),
    CONSTRAINT chk_products_prep  CHECK (prep_minutes > 0)
);

-- ----------------------------------------------------------------------------
-- 4. ORDERS: One row per customer purchase.
-- ----------------------------------------------------------------------------
CREATE TABLE orders (
    order_id        INT AUTO_INCREMENT PRIMARY KEY, -- Unique order ID
    customer_id     INT NOT NULL, -- Customer who placed the order
    token_number    VARCHAR(20) NOT NULL UNIQUE,
    service_type    ENUM('Dine-In', 'Takeaway') NOT NULL DEFAULT 'Dine-In',
    table_number    VARCHAR(15) NULL,
    current_status  ENUM('Placed', 'Preparing', 'Ready', 'Completed', 'Cancelled') -- Current step
                    NOT NULL DEFAULT 'Placed',
    total_amount    DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    special_note    VARCHAR(255) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id) REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_orders_total CHECK (total_amount >= 0),
    -- Dine-In needs a table number; Takeaway does not.
    CONSTRAINT chk_orders_table_rule CHECK (
        (service_type = 'Dine-In' AND table_number IS NOT NULL)
        OR (service_type = 'Takeaway')
    )
);

-- ----------------------------------------------------------------------------
-- 5. ORDER_ITEMS: Products in each order; unit_price preserves the checkout price.
-- ----------------------------------------------------------------------------
CREATE TABLE order_items (
    order_item_id  INT AUTO_INCREMENT PRIMARY KEY, -- Unique order-line ID
    order_id       INT NOT NULL,
    product_id     INT NOT NULL,
    quantity       INT NOT NULL,
    unit_price     DECIMAL(10, 2) NOT NULL, -- Product price when the order was placed
    stock_tracked  TINYINT(1) NOT NULL DEFAULT 1, -- Whether this line reduced stock

    CONSTRAINT fk_items_order
        FOREIGN KEY (order_id) REFERENCES orders(order_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_items_product
        FOREIGN KEY (product_id) REFERENCES products(product_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT uq_order_product UNIQUE (order_id, product_id),
    CONSTRAINT chk_items_qty   CHECK (quantity > 0),
    CONSTRAINT chk_items_price CHECK (unit_price > 0),
    CONSTRAINT chk_items_stock_tracked CHECK (stock_tracked IN (0, 1))
);

-- ----------------------------------------------------------------------------
-- 6. PAYMENTS: Payment information; UNIQUE(order_id) allows one per order.
-- ----------------------------------------------------------------------------
CREATE TABLE payments (
    payment_id      INT AUTO_INCREMENT PRIMARY KEY,
    order_id        INT NOT NULL UNIQUE,
    payment_method  ENUM('Cash at Counter', 'bKash', 'Nagad', 'Card') NOT NULL,
    payment_status  ENUM('Pending', 'Paid', 'Refunded') NOT NULL DEFAULT 'Pending',
    paid_amount     DECIMAL(10, 2) NOT NULL,
    trx_reference   VARCHAR(60) NULL,
    paid_at         DATETIME NULL,

    CONSTRAINT fk_payments_order
        FOREIGN KEY (order_id) REFERENCES orders(order_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT chk_payments_amount CHECK (paid_amount >= 0)
);

-- ----------------------------------------------------------------------------
-- 7. ORDER_TRACKING: One timestamped row for each order status change.
-- ----------------------------------------------------------------------------
CREATE TABLE order_tracking (
    tracking_id   INT AUTO_INCREMENT PRIMARY KEY,
    order_id      INT NOT NULL,
    status_stage  ENUM('Placed', 'Preparing', 'Ready', 'Completed', 'Cancelled') NOT NULL,
    updated_by    INT NULL,
    note          VARCHAR(255) NOT NULL,
    updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_tracking_order
        FOREIGN KEY (order_id) REFERENCES orders(order_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_tracking_staff
        FOREIGN KEY (updated_by) REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE SET NULL
);

-- ----------------------------------------------------------------------------
-- 8. REVIEWS: One customer's rating and comment about an ordered product.
-- ----------------------------------------------------------------------------
CREATE TABLE reviews (
    review_id    INT AUTO_INCREMENT PRIMARY KEY,
    order_id     INT NOT NULL,
    product_id   INT NOT NULL,
    customer_id  INT NOT NULL,
    rating       TINYINT NOT NULL,
    comment      VARCHAR(500) NOT NULL,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_reviews_order
        FOREIGN KEY (order_id) REFERENCES orders(order_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_reviews_product
        FOREIGN KEY (product_id) REFERENCES products(product_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_reviews_customer
        FOREIGN KEY (customer_id) REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT uq_verified_review UNIQUE (order_id, product_id, customer_id),
    CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5)
);

-- ----------------------------------------------------------------------------
-- Indexes speed up common category, status, customer, tracking, and review lookups.
-- ----------------------------------------------------------------------------
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_orders_status     ON orders(current_status, created_at);
CREATE INDEX idx_orders_customer   ON orders(customer_id);
CREATE INDEX idx_tracking_order    ON order_tracking(order_id, updated_at);
CREATE INDEX idx_reviews_product   ON reviews(product_id);
