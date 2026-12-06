-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- Course:  DBMS Lab Mini Project (Group 2: E-Commerce Order Tracking & Review)
-- File:    01_schema.sql
-- Target:  MySQL 8.0+ (Compatible with MySQL Workbench)
-- Notes:   Normalized to 3NF with PK, FK, UNIQUE, CHECK, NOT NULL, and INDEXES
-- ============================================================================

DROP DATABASE IF EXISTS kafelo_db;
CREATE DATABASE kafelo_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- 1. USERS: Customers, Baristas, and Cafe Admins
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    user_id     INT AUTO_INCREMENT PRIMARY KEY,
    full_name   VARCHAR(100) NOT NULL,
    email       VARCHAR(120) NOT NULL UNIQUE,
    phone       VARCHAR(20)  NOT NULL UNIQUE,
    password    VARCHAR(100) NOT NULL,
    role        ENUM('customer', 'barista', 'admin') NOT NULL DEFAULT 'customer',
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- 2. CATEGORIES: Menu and Take-Home Product Categories
-- ----------------------------------------------------------------------------
CREATE TABLE categories (
    category_id    INT AUTO_INCREMENT PRIMARY KEY,
    category_name  VARCHAR(80) NOT NULL UNIQUE,
    description    VARCHAR(255) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 3. PRODUCTS: Drinks, Bakery Snacks, and Take-Home Coffee/Tea Items
-- ----------------------------------------------------------------------------
CREATE TABLE products (
    product_id     INT AUTO_INCREMENT PRIMARY KEY,
    category_id    INT NOT NULL,
    product_name   VARCHAR(120) NOT NULL UNIQUE,
    description    VARCHAR(255) NOT NULL,
    price_bdt      DECIMAL(10, 2) NOT NULL,
    stock_qty      INT NOT NULL DEFAULT 0,
    track_stock    TINYINT(1) NOT NULL DEFAULT 1,
    prep_minutes   INT NOT NULL DEFAULT 5,
    is_available   TINYINT(1) NOT NULL DEFAULT 1,
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories(category_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_products_price CHECK (price_bdt > 0),
    CONSTRAINT chk_products_stock CHECK (stock_qty >= 0),
    CONSTRAINT chk_products_track_stock CHECK (track_stock IN (0, 1)),
    CONSTRAINT chk_products_prep  CHECK (prep_minutes > 0)
);

-- ----------------------------------------------------------------------------
-- 4. ORDERS: In-Cafe Dine-In (Table #) or Counter Takeaway Orders
-- ----------------------------------------------------------------------------
CREATE TABLE orders (
    order_id        INT AUTO_INCREMENT PRIMARY KEY,
    customer_id     INT NOT NULL,
    token_number    VARCHAR(20) NOT NULL UNIQUE,
    service_type    ENUM('Dine-In', 'Takeaway') NOT NULL DEFAULT 'Dine-In',
    table_number    VARCHAR(15) NULL,
    current_status  ENUM('Placed', 'Preparing', 'Ready', 'Completed', 'Cancelled')
                    NOT NULL DEFAULT 'Placed',
    total_amount    DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    special_note    VARCHAR(255) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id) REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_orders_total CHECK (total_amount >= 0),
    CONSTRAINT chk_orders_table_rule CHECK (
        (service_type = 'Dine-In' AND table_number IS NOT NULL)
        OR (service_type = 'Takeaway')
    )
);

-- ----------------------------------------------------------------------------
-- 5. ORDER_ITEMS: Line Items (Resolves M:N; stores unit_price snapshot for 3NF)
-- ----------------------------------------------------------------------------
CREATE TABLE order_items (
    order_item_id  INT AUTO_INCREMENT PRIMARY KEY,
    order_id       INT NOT NULL,
    product_id     INT NOT NULL,
    quantity       INT NOT NULL,
    unit_price     DECIMAL(10, 2) NOT NULL,
    stock_tracked  TINYINT(1) NOT NULL DEFAULT 1,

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
-- 6. PAYMENTS: 1:1 Payment Record per Order (Local Bangladeshi Methods)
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
-- 7. ORDER_TRACKING: Timestamped Stage History for Live Order Tracking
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
-- 8. REVIEWS: Verified Purchase Reviews (Allowed only after Order Completed)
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
-- PERFORMANCE INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_orders_status     ON orders(current_status, created_at);
CREATE INDEX idx_orders_customer   ON orders(customer_id);
CREATE INDEX idx_tracking_order    ON order_tracking(order_id, updated_at);
CREATE INDEX idx_reviews_product   ON reviews(product_id);
-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- File:    02_seed_data.sql
-- Purpose: Populate 20+ realistic Bangladeshi-context records in EVERY table.
-- Note:    Run AFTER 01_schema.sql and BEFORE 03_views_triggers_procedures.sql
--          so historical timestamps remain intact.
-- ============================================================================

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- 1. USERS (22 records: 16 customers, 4 baristas, 2 admins)
-- ----------------------------------------------------------------------------
INSERT INTO users (user_id, full_name, email, phone, password, role) VALUES
(1,  'Wahid Sadik',       'wahid@kafelo.bd',     '01711000101', 'pass123', 'customer'),
(2,  'Neela Akter',       'neela@kafelo.bd',     '01711000102', 'pass123', 'customer'),
(3,  'Tulshi Das Ghosh',  'tulshi@kafelo.bd',    '01711000103', 'pass123', 'customer'),
(4,  'Riyajul Jannat',    'riyajul@kafelo.bd',   '01711000104', 'pass123', 'customer'),
(5,  'Nafis Rahman',      'nafis@kafelo.bd',     '01711000105', 'pass123', 'customer'),
(6,  'Samira Chowdhury',  'samira@kafelo.bd',    '01711000106', 'pass123', 'customer'),
(7,  'Rafiq Islam',       'rafiq@kafelo.bd',     '01711000107', 'pass123', 'customer'),
(8,  'Maliha Kabir',      'maliha@kafelo.bd',    '01711000108', 'pass123', 'customer'),
(9,  'Zayed Hossain',     'zayed@kafelo.bd',     '01711000109', 'pass123', 'customer'),
(10, 'Tasnim Akter',      'tasnim@kafelo.bd',    '01711000110', 'pass123', 'customer'),
(11, 'Arif Mahmud',       'arif@kafelo.bd',      '01711000111', 'pass123', 'customer'),
(12, 'Sabina Sultana',    'sabina@kafelo.bd',    '01711000112', 'pass123', 'customer'),
(13, 'Farhan Sadik',      'farhan@kafelo.bd',    '01711000113', 'pass123', 'customer'),
(14, 'Anika Tabassum',    'anika@kafelo.bd',     '01711000114', 'pass123', 'customer'),
(15, 'Mehedi Hasan',      'mehedi@kafelo.bd',    '01711000115', 'pass123', 'customer'),
(16, 'Ritu Barua',        'ritu@kafelo.bd',      '01711000116', 'pass123', 'customer'),
(17, 'Kamrul Hasan',      'kamrul@kafelo.bd',    '01811000201', 'barista123', 'barista'),
(18, 'Nishat Tasnim',     'nishat@kafelo.bd',    '01811000202', 'barista123', 'barista'),
(19, 'Shakib Alom',       'shakib@kafelo.bd',    '01811000203', 'barista123', 'barista'),
(20, 'Sumaiya Afrin',     'sumaiya@kafelo.bd',   '01811000204', 'barista123', 'barista'),
(21, 'ChaGunjan',         'admin@kafelo.bd',     '01911000301', 'admin123', 'admin'),
(22, 'Samiul Haque',      'manager@kafelo.bd',   '01911000302', 'admin123', 'admin');

-- ----------------------------------------------------------------------------
-- 2. CATEGORIES (20 records)
-- ----------------------------------------------------------------------------
INSERT INTO categories (category_id, category_name, description) VALUES
(1,  'Hot Espresso',         'Classic espresso-based hot coffee drinks'),
(2,  'Iced Coffee',          'Chilled espresso layered over ice and milk'),
(3,  'Cold Brew',            'Slow-steeped 18-hour single-origin cold coffee'),
(4,  'Desi Cha & Chai',      'Bangladeshi malai cha and spiced tea classics'),
(5,  'Matcha & Green Tea',   'Japanese matcha and calming green tea blends'),
(6,  'Frappes & Blended',    'Ice-blended creamy coffee and chocolate drinks'),
(7,  'Signature Lattes',     'House-crafted flavored lattes with oat or dairy milk'),
(8,  'Pour Over & Filter',   'Hand-brewed single-origin filter coffees'),
(9,  'Croissants & Danishes','Flaky butter and savory stuffed croissants'),
(10, 'Savory Puffs & Patties','Warm bakery puffs and Bangladeshi cafe snacks'),
(11, 'Cakes & Brownies',     'Rich baked desserts and cheesecakes'),
(12, 'Cafe Sandwiches',      'Freshly grilled sandwiches for lunch or adda'),
(13, 'Cookies & Biscotti',   'Crisp cookies made to pair with espresso'),
(14, 'Roasted Beans 250g',   'Take-home whole bean and ground coffee bags'),
(15, 'Drip Coffee Bags',     'Single-serve portable pour-over drip packs'),
(16, 'Loose Leaf Tea Tins',  'Srimangal and Sylhet estate packaged tea tins'),
(17, 'Brewing Gear',         'Home drippers, kettles, and glass servers'),
(18, 'Flavored Syrups',      'Take-home vanilla, caramel, and hazelnut syrups'),
(19, 'Bottled Concentrates', 'Chilled take-home cold brew concentrate bottles'),
(20, 'Seasonal Specials',    'Limited-edition festive drinks and treats');

-- ----------------------------------------------------------------------------
-- 3. PRODUCTS (30 records across categories; Categories 18-20 left empty for JOIN demos)
-- ----------------------------------------------------------------------------
INSERT INTO products (product_id, category_id, product_name, description, price_bdt, stock_qty, prep_minutes, is_available) VALUES
(1,  1,  'Double Espresso',              'Rich double shot pulled from Bandarban dark roast',          95.00, 50, 3, 1),
(2,  1,  'Classic Cappuccino',           'Velvety steamed milk foam over double espresso',           230.00, 45, 5, 1),
(3,  1,  'Cafe Americano',               'Smooth double espresso lengthened with hot filtered water', 180.00, 45, 4, 1),
(4,  2,  'Iced Spanish Latte',           'Sweetened condensed milk shaken with chilled espresso',    140.00, 40, 5, 1),
(5,  2,  'Iced Caramel Macchiato',       'Vanilla milk layered with espresso and caramel drizzle',   310.00, 35, 6, 1),
(6,  3,  'Sylhet Estate Cold Brew',      '18-hour slow steeped local roast, smooth and low-acid',   260.00, 30, 3, 1),
(7,  3,  'Vanilla Sweet Cream Cold Brew','Cold brew topped with house-whipped vanilla cream',        295.00, 28, 4, 1),
(8,  4,  'Old Dhaka Malai Cha',          'Creamy slow-simmered milk tea topped with rich malai',    55.00, 60, 5, 1),
(9,  4,  'Tandoori Masala Cha',          'Smoky clay-cup spiced cha infused with cardamom',         65.00, 50, 6, 1),
(10, 5,  'Iced Ceremonial Matcha',       'Whisked Uji matcha over cold milk and ice',              320.00, 25, 5, 1),
(11, 6,  'Dark Mocha Frappe',            'Ice-blended Belgian cocoa, espresso, and whipped cream', 340.00, 30, 6, 1),
(12, 7,  'Hazelnut Oat Latte',           'Roasted hazelnut syrup paired with creamy oat milk',     330.00, 25, 5, 1),
(13, 8,  'Bandarban V60 Pour Over',      'Clean floral filter brew from Chittagong Hill Tracts',   280.00, 22, 7, 1),
(14, 9,  'Butter Croissant',             'Golden flaky French-style laminated pastry',             180.00, 24, 2, 1),
(15, 9,  'Kala Bhuna Croissant',         'Signature Dhaka fusion croissant filled with spiced beef',260.00, 18, 4, 1),
(16, 10, 'Smoked Chicken Puff',          'Crisp puff pastry stuffed with peppered smoked chicken', 150.00, 30, 3, 1),
(17, 11, 'Belgian Fudge Brownie',        'Warm dense dark-chocolate brownie square',               210.00, 25, 2, 1),
(18, 11, 'Burnt Basque Cheesecake',      'Caramelized crust with creamy center cheesecake slice',  350.00, 16, 2, 1),
(19, 12, 'Grilled Chicken Club',         'Toasted sourdough club with herb chicken and cheddar',   320.00, 20, 8, 1),
(20, 13, 'Sea Salt Choco Cookie',        'Soft-baked dark chunk cookie dusted with flaky sea salt',140.00, 35, 2, 1),
(21, 14, 'Bandarban Arabica Beans 250g', 'Medium-roast whole beans grown in Bangladesh hills',     750.00, 15, 2, 1),
(22, 15, 'Dhaka Morning Drip Pack (10s)','Convenient single-cup filter bags for travel or office', 480.00, 20, 2, 1),
(23, 16, 'Srimangal Orthodox Tea Tin',   'Aromatic whole-leaf black tea packed in 150g tin',       420.00, 18, 2, 1),
(24, 17, 'Ceramic Pour-Over Dripper',    'Matte terracotta V60-style ceramic dripper cone',        950.00, 10, 2, 1),
(25, 10, 'Chicken Singara',              'Crisp pastry filled with spiced chicken and potato',       35.00, 30, 4, 1),
(26, 10, 'Vegetable Chop',               'Golden crumb-coated patty with potato and seasonal veg',   30.00, 30, 4, 1),
(27, 10, 'Beef Shami Kebab',             'Spiced beef and lentil kebab, pan-fried until crisp',     140.00, 25, 5, 1),
(28,  8, 'Black Coffee',                 'Plain brewed coffee served without milk',                  75.00, 30, 4, 1),
(29,  5, 'Green Tea',                    'Light green tea brewed from tea leaves',                   45.00, 30, 3, 1),
(30,  4, 'Rong Cha (Plain Tea)',         'Plain black tea brewed without milk',                      25.00, 40, 3, 1);

UPDATE products
SET track_stock = 0
WHERE product_id IN (1, 4, 8, 9, 28, 29, 30);

-- ----------------------------------------------------------------------------
-- 4. ORDERS (25 records spanning Morning, Afternoon, and Evening Adda)
-- ----------------------------------------------------------------------------
INSERT INTO orders (order_id, customer_id, token_number, service_type, table_number, current_status, total_amount, special_note, created_at) VALUES
(1,  1,  'KFL-101', 'Dine-In',  'T-01', 'Completed', 470.00,  'Less ice in latte please',      '2026-12-01 09:15:00'),
(2,  2,  'KFL-102', 'Takeaway', NULL,   'Completed', 520.00,  'No sugar',                      '2026-12-01 09:40:00'),
(3,  3,  'KFL-103', 'Dine-In',  'T-04', 'Completed', 540.00,  'Serve puffs warm',              '2026-12-01 10:10:00'),
(4,  4,  'KFL-104', 'Dine-In',  'T-02', 'Completed', 440.00,  'Extra cocoa dust on cappuccino','2026-12-01 10:55:00'),
(5,  5,  'KFL-105', 'Takeaway', NULL,   'Completed', 440.00,  'Pack cookies separately',       '2026-12-01 11:20:00'),
(6,  6,  'KFL-106', 'Dine-In',  'T-06', 'Completed', 610.00,  'Cut sandwich in halves',        '2026-12-02 12:30:00'),
(7,  7,  'KFL-107', 'Dine-In',  'T-03', 'Completed', 440.00,  NULL,                            '2026-12-02 13:15:00'),
(8,  8,  'KFL-108', 'Takeaway', NULL,   'Completed', 1010.00, 'Grind beans for French press',  '2026-12-02 14:05:00'),
(9,  9,  'KFL-109', 'Dine-In',  'T-05', 'Completed', 890.00,  'Extra whipped cream',           '2026-12-02 15:10:00'),
(10, 10, 'KFL-110', 'Dine-In',  'T-08', 'Completed', 670.00,  'Light sweet matcha',            '2026-12-02 15:45:00'),
(11, 1,  'KFL-111', 'Dine-In',  'T-04', 'Completed', 680.00,  'Extra cardamom in cha',         '2026-12-03 17:15:00'),
(12, 11, 'KFL-112', 'Dine-In',  'T-07', 'Completed', 930.00,  'Bring two forks for cake',      '2026-12-03 17:40:00'),
(13, 12, 'KFL-113', 'Takeaway', NULL,   'Completed', 775.00,  NULL,                            '2026-12-03 18:10:00'),
(14, 13, 'KFL-114', 'Dine-In',  'T-01', 'Completed', 920.00,  'Less caramel drizzle',          '2026-12-03 18:35:00'),
(15, 2,  'KFL-115', 'Dine-In',  'T-09', 'Completed', 650.00,  'Extra hot latte',               '2026-12-04 19:05:00'),
(16, 14, 'KFL-116', 'Takeaway', NULL,   'Completed', 660.00,  'Gift wrap tea tin if possible', '2026-12-04 19:30:00'),
(17, 15, 'KFL-117', 'Dine-In',  'T-02', 'Completed', 640.00,  'Medium brew strength',          '2026-12-04 20:00:00'),
(18, 16, 'KFL-118', 'Dine-In',  'T-06', 'Completed', 710.00,  'Warm the brownies',             '2026-12-04 20:45:00'),
(19, 3,  'KFL-119', 'Takeaway', NULL,   'Cancelled', 950.00,  'Wanted black color instead',    '2026-12-05 14:45:00'),
(20, 4,  'KFL-120', 'Dine-In',  'T-03', 'Cancelled', 480.00,  'Friend had to leave early',     '2026-12-05 18:50:00'),
(21, 5,  'KFL-121', 'Dine-In',  'T-05', 'Ready',     550.00,  'Extra tissue at table',         '2026-12-05 21:05:00'),
(22, 6,  'KFL-122', 'Takeaway', NULL,   'Ready',     390.00,  'Double cup for hot cha',        '2026-12-05 21:12:00'),
(23, 7,  'KFL-123', 'Dine-In',  'T-07', 'Preparing', 610.00,  NULL,                            '2026-12-05 21:20:00'),
(24, 8,  'KFL-124', 'Dine-In',  'T-02', 'Preparing', 600.00,  'No mayo in sandwich',           '2026-12-05 21:25:00'),
(25, 1,  'KFL-125', 'Takeaway', NULL,   'Placed',    520.00,  NULL,                            '2026-12-05 21:30:00');

-- ----------------------------------------------------------------------------
-- 5. ORDER_ITEMS (49 records; totals match orders.total_amount exactly)
-- ----------------------------------------------------------------------------
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
(1,  4,  1, 290.00), (1,  14, 1, 180.00),
(2,  6,  2, 260.00),
(3,  8,  2, 120.00), (3,  16, 2, 150.00),
(4,  2,  1, 230.00), (4,  17, 1, 210.00),
(5,  1,  1, 160.00), (5,  20, 2, 140.00),
(6,  19, 1, 320.00), (6,  4,  1, 290.00),
(7,  15, 1, 260.00), (7,  3,  1, 180.00),
(8,  21, 1, 750.00), (8,  6,  1, 260.00),
(9,  11, 2, 340.00), (9,  17, 1, 210.00),
(10, 10, 1, 320.00), (10, 18, 1, 350.00),
(11, 9,  2, 140.00), (11, 15, 1, 260.00), (11, 20, 1, 140.00),
(12, 4,  2, 290.00), (12, 18, 1, 350.00),
(13, 22, 1, 480.00), (13, 7,  1, 295.00),
(14, 5,  2, 310.00), (14, 16, 2, 150.00),
(15, 12, 1, 330.00), (15, 19, 1, 320.00),
(16, 23, 1, 420.00), (16, 8,  2, 120.00),
(17, 13, 1, 280.00), (17, 14, 2, 180.00),
(18, 4,  1, 290.00), (18, 17, 2, 210.00),
(19, 24, 1, 950.00),
(20, 11, 1, 340.00), (20, 20, 1, 140.00),
(21, 4,  1, 290.00), (21, 15, 1, 260.00),
(22, 8,  2, 120.00), (22, 16, 1, 150.00),
(23, 6,  1, 260.00), (23, 18, 1, 350.00),
(24, 9,  2, 140.00), (24, 19, 1, 320.00),
(25, 2,  1, 230.00), (25, 4,  1, 290.00);

-- ----------------------------------------------------------------------------
-- 6. PAYMENTS (25 records, 1:1 with orders)
-- ----------------------------------------------------------------------------
INSERT INTO payments (order_id, payment_method, payment_status, paid_amount, trx_reference, paid_at) VALUES
(1,  'bKash',           'Paid',     470.00,  'BKX-901201', '2026-12-01 09:15:10'),
(2,  'Nagad',           'Paid',     520.00,  'NGD-441002', '2026-12-01 09:40:15'),
(3,  'Cash at Counter', 'Paid',     540.00,  NULL,         '2026-12-01 10:25:00'),
(4,  'bKash',           'Paid',     440.00,  'BKX-901204', '2026-12-01 10:55:20'),
(5,  'Card',            'Paid',     440.00,  'CRD-778105', '2026-12-01 11:20:30'),
(6,  'bKash',           'Paid',     610.00,  'BKX-901206', '2026-12-02 12:30:10'),
(7,  'Cash at Counter', 'Paid',     440.00,  NULL,         '2026-12-02 13:28:00'),
(8,  'Card',            'Paid',     1010.00, 'CRD-778108', '2026-12-02 14:05:25'),
(9,  'Nagad',           'Paid',     890.00,  'NGD-441009', '2026-12-02 15:10:15'),
(10, 'bKash',           'Paid',     670.00,  'BKX-901210', '2026-12-02 15:45:10'),
(11, 'bKash',           'Paid',     680.00,  'BKX-901211', '2026-12-03 17:15:12'),
(12, 'Nagad',           'Paid',     930.00,  'NGD-441012', '2026-12-03 17:40:18'),
(13, 'Card',            'Paid',     775.00,  'CRD-778113', '2026-12-03 18:10:05'),
(14, 'Cash at Counter', 'Paid',     920.00,  NULL,         '2026-12-03 18:52:00'),
(15, 'bKash',           'Paid',     650.00,  'BKX-901215', '2026-12-04 19:05:20'),
(16, 'Nagad',           'Paid',     660.00,  'NGD-441016', '2026-12-04 19:30:10'),
(17, 'bKash',           'Paid',     640.00,  'BKX-901217', '2026-12-04 20:00:14'),
(18, 'Cash at Counter', 'Paid',     710.00,  NULL,         '2026-12-04 20:58:00'),
(19, 'bKash',           'Refunded', 950.00,  'BKX-901219', '2026-12-05 14:45:10'),
(20, 'Cash at Counter', 'Pending',  480.00,  NULL,         NULL),
(21, 'bKash',           'Paid',     550.00,  'BKX-901221', '2026-12-05 21:05:10'),
(22, 'Nagad',           'Paid',     390.00,  'NGD-441022', '2026-12-05 21:12:15'),
(23, 'bKash',           'Paid',     610.00,  'BKX-901223', '2026-12-05 21:20:08'),
(24, 'Cash at Counter', 'Pending',  600.00,  NULL,         NULL),
(25, 'Cash at Counter', 'Pending',  520.00,  NULL,         NULL);

-- ----------------------------------------------------------------------------
-- 7. ORDER_TRACKING (87 records: full stage progression history)
-- ----------------------------------------------------------------------------
INSERT INTO order_tracking (order_id, status_stage, updated_by, note, updated_at) VALUES
(1,  'Placed',    1,  'Order placed from Table T-01',              '2026-12-01 09:15:00'),
(1,  'Preparing', 17, 'Barista Kamrul started brewing',            '2026-12-01 09:16:30'),
(1,  'Ready',     17, 'Ready to serve at Table T-01',              '2026-12-01 09:21:00'),
(1,  'Completed', 17, 'Served to customer',                        '2026-12-01 09:23:00'),
(2,  'Placed',    2,  'Takeaway order placed via KafePoint',      '2026-12-01 09:40:00'),
(2,  'Preparing', 18, 'Barista Nishat bottling cold brew',         '2026-12-01 09:41:00'),
(2,  'Ready',     18, 'Ready at Pickup Counter',                   '2026-12-01 09:44:00'),
(2,  'Completed', 18, 'Picked up by customer',                     '2026-12-01 09:46:00'),
(3,  'Placed',    3,  'Order placed from Table T-04',              '2026-12-01 10:10:00'),
(3,  'Preparing', 17, 'Simmering Malai Cha and warming puffs',     '2026-12-01 10:11:30'),
(3,  'Ready',     17, 'Tray ready for Table T-04',                 '2026-12-01 10:17:00'),
(3,  'Completed', 17, 'Served and counter payment settled',        '2026-12-01 10:25:00'),
(4,  'Placed',    4,  'Order placed from Table T-02',              '2026-12-01 10:55:00'),
(4,  'Preparing', 19, 'Steaming cappuccino and plating brownie',   '2026-12-01 10:56:00'),
(4,  'Ready',     19, 'Ready for Table T-02',                      '2026-12-01 11:01:00'),
(4,  'Completed', 19, 'Delivered to table',                        '2026-12-01 11:03:00'),
(5,  'Placed',    5,  'Takeaway order placed via KafePoint',      '2026-12-01 11:20:00'),
(5,  'Preparing', 20, 'Pulling espresso shot and boxing cookies',  '2026-12-01 11:21:00'),
(5,  'Ready',     20, 'Ready at Pickup Counter',                   '2026-12-01 11:24:30'),
(5,  'Completed', 20, 'Picked up at counter',                      '2026-12-01 11:26:00'),
(6,  'Placed',    6,  'Order placed from Table T-06',              '2026-12-02 12:30:00'),
(6,  'Preparing', 18, 'Grilling club sandwich and shaking latte',  '2026-12-02 12:31:30'),
(6,  'Ready',     18, 'Ready for Table T-06',                      '2026-12-02 12:40:00'),
(6,  'Completed', 18, 'Served to table',                           '2026-12-02 12:42:00'),
(7,  'Placed',    7,  'Order placed from Table T-03',              '2026-12-02 13:15:00'),
(7,  'Preparing', 17, 'Warming Kala Bhuna Croissant',              '2026-12-02 13:16:30'),
(7,  'Ready',     17, 'Ready for Table T-03',                      '2026-12-02 13:21:00'),
(7,  'Completed', 17, 'Served to table',                           '2026-12-02 13:28:00'),
(8,  'Placed',    8,  'Takeaway order placed via KafePoint',      '2026-12-02 14:05:00'),
(8,  'Preparing', 19, 'Grinding Bandarban beans for French press', '2026-12-02 14:06:30'),
(8,  'Ready',     19, 'Bagged and ready at Pickup Counter',        '2026-12-02 14:10:00'),
(8,  'Completed', 19, 'Handed over to customer',                   '2026-12-02 14:12:00'),
(9,  'Placed',    9,  'Order placed from Table T-05',              '2026-12-02 15:10:00'),
(9,  'Preparing', 20, 'Blending two Dark Mocha Frappes',           '2026-12-02 15:12:00'),
(9,  'Ready',     20, 'Ready for Table T-05',                      '2026-12-02 15:18:30'),
(9,  'Completed', 20, 'Served to table',                           '2026-12-02 15:20:00'),
(10, 'Placed',    10, 'Order placed from Table T-08',              '2026-12-02 15:45:00'),
(10, 'Preparing', 18, 'Whisking ceremonial matcha',                '2026-12-02 15:46:30'),
(10, 'Ready',     18, 'Ready for Table T-08',                      '2026-12-02 15:52:00'),
(10, 'Completed', 18, 'Served to table',                           '2026-12-02 15:54:00'),
(11, 'Placed',    1,  'Order placed from Table T-04',              '2026-12-03 17:15:00'),
(11, 'Preparing', 17, 'Preparing Tandoori Cha and croissant',      '2026-12-03 17:17:00'),
(11, 'Ready',     17, 'Ready for Table T-04',                      '2026-12-03 17:24:00'),
(11, 'Completed', 17, 'Served to table',                           '2026-12-03 17:26:00'),
(12, 'Placed',    11, 'Order placed from Table T-07',              '2026-12-03 17:40:00'),
(12, 'Preparing', 19, 'Shaking two Iced Spanish Lattes',           '2026-12-03 17:42:00'),
(12, 'Ready',     19, 'Ready for Table T-07',                      '2026-12-03 17:48:00'),
(12, 'Completed', 19, 'Served to table',                           '2026-12-03 17:50:00'),
(13, 'Placed',    12, 'Takeaway order placed via KafePoint',      '2026-12-03 18:10:00'),
(13, 'Preparing', 20, 'Packing drip box and preparing cold brew',  '2026-12-03 18:11:30'),
(13, 'Ready',     20, 'Ready at Pickup Counter',                   '2026-12-03 18:16:00'),
(13, 'Completed', 20, 'Picked up by customer',                     '2026-12-03 18:18:00'),
(14, 'Placed',    13, 'Order placed from Table T-01',              '2026-12-03 18:35:00'),
(14, 'Preparing', 18, 'Making Caramel Macchiatos and puffs',       '2026-12-03 18:37:00'),
(14, 'Ready',     18, 'Ready for Table T-01',                      '2026-12-03 18:45:00'),
(14, 'Completed', 18, 'Served and cash settled',                   '2026-12-03 18:52:00'),
(15, 'Placed',    2,  'Order placed from Table T-09',              '2026-12-04 19:05:00'),
(15, 'Preparing', 17, 'Steaming oat milk and grilling club',       '2026-12-04 19:07:00'),
(15, 'Ready',     17, 'Ready for Table T-09',                      '2026-12-04 19:16:00'),
(15, 'Completed', 17, 'Served to table',                           '2026-12-04 19:18:00'),
(16, 'Placed',    14, 'Takeaway order placed via KafePoint',      '2026-12-04 19:30:00'),
(16, 'Preparing', 19, 'Brewing Malai Cha and packing tea tin',     '2026-12-04 19:31:30'),
(16, 'Ready',     19, 'Ready at Pickup Counter',                   '2026-12-04 19:37:00'),
(16, 'Completed', 19, 'Picked up by customer',                     '2026-12-04 19:39:00'),
(17, 'Placed',    15, 'Order placed from Table T-02',              '2026-12-04 20:00:00'),
(17, 'Preparing', 20, 'Hand-pouring Bandarban V60 coffee',         '2026-12-04 20:02:00'),
(17, 'Ready',     20, 'Ready for Table T-02',                      '2026-12-04 20:10:00'),
(17, 'Completed', 20, 'Served to table',                           '2026-12-04 20:12:00'),
(18, 'Placed',    16, 'Order placed from Table T-06',              '2026-12-04 20:45:00'),
(18, 'Preparing', 18, 'Warming brownies and pouring latte',        '2026-12-04 20:47:00'),
(18, 'Ready',     18, 'Ready for Table T-06',                      '2026-12-04 20:53:00'),
(18, 'Completed', 18, 'Served and cash collected',                 '2026-12-04 20:58:00'),
(19, 'Placed',    3,  'Takeaway gear order placed',                '2026-12-05 14:45:00'),
(19, 'Cancelled', 3,  'Cancelled by customer; bKash refunded',     '2026-12-05 14:47:00'),
(20, 'Placed',    4,  'Order placed from Table T-03',              '2026-12-05 18:50:00'),
(20, 'Cancelled', 4,  'Cancelled before prep started',             '2026-12-05 18:51:30'),
(21, 'Placed',    5,  'Order placed from Table T-05',              '2026-12-05 21:05:00'),
(21, 'Preparing', 17, 'Shaking Iced Spanish Latte',                '2026-12-05 21:06:30'),
(21, 'Ready',     17, 'Ready to serve at Table T-05',              '2026-12-05 21:11:00'),
(22, 'Placed',    6,  'Takeaway order placed via KafePoint',      '2026-12-05 21:12:00'),
(22, 'Preparing', 18, 'Pouring Malai Cha and packing puff',        '2026-12-05 21:13:00'),
(22, 'Ready',     18, 'Ready at Pickup Counter',                   '2026-12-05 21:18:00'),
(23, 'Placed',    7,  'Order placed from Table T-07',              '2026-12-05 21:20:00'),
(23, 'Preparing', 19, 'Plating Basque Cheesecake and cold brew',   '2026-12-05 21:21:30'),
(24, 'Placed',    8,  'Order placed from Table T-02',              '2026-12-05 21:25:00'),
(24, 'Preparing', 20, 'Grilling sandwich and heating Tandoori Cha','2026-12-05 21:26:30'),
(25, 'Placed',    1,  'Takeaway order placed; awaiting barista',   '2026-12-05 21:30:00');

-- ----------------------------------------------------------------------------
-- 8. REVIEWS (22 verified reviews from Completed orders 1..18)
-- ----------------------------------------------------------------------------
INSERT INTO reviews (order_id, product_id, customer_id, rating, comment, created_at) VALUES
(1,  4,  1,  5, 'Best Iced Spanish Latte in Dhanmondi—creamy and balanced!',            '2026-12-01 09:45:00'),
(1,  14, 1,  4, 'Super flaky butter croissant, tasted great with the latte.',           '2026-12-01 09:46:00'),
(2,  6,  2,  5, 'Sylhet Estate Cold Brew is super smooth with zero bitterness.',        '2026-12-01 10:15:00'),
(3,  8,  3,  5, 'Old Dhaka Malai Cha reminds me of classic adda spots, thick malai!',    '2026-12-01 10:50:00'),
(3,  16, 3,  4, 'Chicken puff was crispy and warm, good portion for the price.',        '2026-12-01 10:52:00'),
(4,  2,  4,  5, 'Cappuccino microfoam was spot on.',                                    '2026-12-01 11:30:00'),
(4,  17, 4,  5, 'Rich dark chocolate fudge brownie, not overly sweet.',                 '2026-12-01 11:32:00'),
(5,  1,  5,  4, 'Strong punchy double espresso, great morning pick-me-up.',              '2026-12-01 12:00:00'),
(6,  19, 6,  5, 'Grilled Chicken Club was filling and fresh.',                          '2026-12-02 13:10:00'),
(6,  4,  6,  5, 'Spanish Latte came out fast even during lunch rush.',                  '2026-12-02 13:12:00'),
(7,  15, 7,  5, 'Kala Bhuna Croissant is genius—spiced beef inside buttery pastry!',    '2026-12-02 13:55:00'),
(8,  21, 8,  5, 'Bandarban Arabica beans smell amazing in my French press at home.',    '2026-12-02 19:00:00'),
(9,  11, 9,  4, 'Dark Mocha Frappe was delicious though slightly thick at the end.',    '2026-12-02 16:00:00'),
(10, 10, 10, 5, 'Authentic earthy matcha flavor without feeling chalky.',               '2026-12-02 16:30:00'),
(10, 18, 10, 5, 'Basque Cheesecake center was velvety and rich.',                       '2026-12-02 16:32:00'),
(11, 9,  1,  5, 'Tandoori Masala Cha had a lovely smoky aroma.',                        '2026-12-03 18:00:00'),
(11, 15, 1,  4, 'Loved the Kala Bhuna filling; would order again.',                     '2026-12-03 18:02:00'),
(12, 4,  11, 5, 'Ordered two Spanish Lattes for adda—both consistent and cold.',        '2026-12-03 18:20:00'),
(12, 18, 11, 5, 'Worth every taka, best cheesecake slice around.',                     '2026-12-03 18:22:00'),
(13, 22, 12, 4, 'Drip bags are super convenient for office mornings.',                  '2026-12-04 10:00:00'),
(15, 12, 2,  5, 'Hazelnut Oat Latte is great for dairy-free coffee lovers.',            '2026-12-04 19:50:00'),
(17, 13, 15, 5, 'Clean citrus notes in the Bandarban V60 pour over.',                   '2026-12-04 20:40:00');
-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- File:    03_views_triggers_procedures.sql
-- Purpose: Views, Triggers, and Transaction-safe Stored Procedures
-- Note:    Run AFTER 01_schema.sql and 02_seed_data.sql
-- ============================================================================

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- VIEW 1: Product Catalog with Live Average Rating and Review Count
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS vw_product_catalog_ratings;
CREATE VIEW vw_product_catalog_ratings AS
SELECT
    p.product_id,
    p.category_id,
    c.category_name,
    p.product_name,
    p.description,
    p.price_bdt,
    p.stock_qty,
    p.track_stock,
    p.prep_minutes,
    p.is_available,
    ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
    COUNT(r.review_id) AS review_count
FROM products p
INNER JOIN categories c ON p.category_id = c.category_id
LEFT JOIN reviews r     ON p.product_id = r.product_id
GROUP BY
    p.product_id, p.category_id, c.category_name, p.product_name,
    p.description, p.price_bdt, p.stock_qty, p.track_stock, p.prep_minutes, p.is_available;

-- ----------------------------------------------------------------------------
-- VIEW 2: Unified Order & Payment Summary (Used by Tracker & Barista Queue)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS vw_order_summary;
CREATE VIEW vw_order_summary AS
SELECT
    o.order_id,
    o.token_number,
    o.customer_id,
    u.full_name AS customer_name,
    u.phone     AS customer_phone,
    o.service_type,
    o.table_number,
    o.current_status,
    o.total_amount,
    o.special_note,
    o.created_at,
    pay.payment_method,
    pay.payment_status,
    pay.trx_reference
FROM orders o
INNER JOIN users u     ON o.customer_id = u.user_id
LEFT JOIN payments pay ON o.order_id = pay.order_id;

-- ----------------------------------------------------------------------------
-- TRIGGERS: Automated Order Tracking, Stock Restoration & Verified Reviews
-- ----------------------------------------------------------------------------
DELIMITER $$

DROP TRIGGER IF EXISTS trg_orders_after_insert$$
CREATE TRIGGER trg_orders_after_insert
AFTER INSERT ON orders
FOR EACH ROW
BEGIN
    INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
    VALUES (
        NEW.order_id,
        NEW.current_status,
        NEW.customer_id,
        CASE
            WHEN NEW.service_type = 'Dine-In'
                THEN CONCAT('Order placed from Table ', COALESCE(NEW.table_number, 'Counter'))
            ELSE 'Takeaway order placed via KafePoint'
        END
    );
END$$

DROP TRIGGER IF EXISTS trg_orders_after_update$$
CREATE TRIGGER trg_orders_after_update
AFTER UPDATE ON orders
FOR EACH ROW
BEGIN
    IF OLD.current_status <> NEW.current_status THEN
        INSERT INTO order_tracking (order_id, status_stage, updated_by, note)
        VALUES (
            NEW.order_id,
            NEW.current_status,
            NULL,
            CONCAT('Status updated from ', OLD.current_status, ' to ', NEW.current_status)
        );

        -- Restore stock and refund paid payments when an order is Cancelled
        IF NEW.current_status = 'Cancelled' THEN
            UPDATE products p
            INNER JOIN order_items oi ON p.product_id = oi.product_id
            SET p.stock_qty = p.stock_qty + oi.quantity
            WHERE oi.order_id = NEW.order_id AND oi.stock_tracked = 1;

            UPDATE payments
            SET payment_status = 'Refunded'
            WHERE order_id = NEW.order_id AND payment_status = 'Paid';
        END IF;
    END IF;
END$$

DROP TRIGGER IF EXISTS trg_reviews_before_insert$$
CREATE TRIGGER trg_reviews_before_insert
BEFORE INSERT ON reviews
FOR EACH ROW
BEGIN
    DECLARE v_order_status VARCHAR(20);
    DECLARE v_item_exists  INT DEFAULT 0;

    SELECT current_status INTO v_order_status
    FROM orders
    WHERE order_id = NEW.order_id AND customer_id = NEW.customer_id;

    IF v_order_status IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: order does not belong to this customer.';
    END IF;

    IF v_order_status <> 'Completed' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: you can only review Completed orders.';
    END IF;

    SELECT COUNT(*) INTO v_item_exists
    FROM order_items
    WHERE order_id = NEW.order_id AND product_id = NEW.product_id;

    IF v_item_exists = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Review rejected: this product was not part of the order.';
    END IF;
END$$

-- ----------------------------------------------------------------------------
-- STORED PROCEDURE 1: Add an Order Item & Deduct Stock Atomically
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_add_order_item$$
CREATE PROCEDURE sp_add_order_item(
    IN p_order_id   INT,
    IN p_product_id INT,
    IN p_quantity   INT
)
BEGIN
    DECLARE v_price     DECIMAL(10, 2);
    DECLARE v_stock     INT;
    DECLARE v_available TINYINT(1);
    DECLARE v_track_stock TINYINT(1);

    IF p_quantity <= 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Quantity must be greater than zero.';
    END IF;

    SELECT price_bdt, stock_qty, is_available, track_stock
    INTO v_price, v_stock, v_available, v_track_stock
    FROM products
    WHERE product_id = p_product_id
    FOR UPDATE;

    IF v_price IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Product not found.';
    END IF;

    IF v_available = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Selected product is currently unavailable.';
    END IF;

    IF v_track_stock = 1 AND v_stock < p_quantity THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Insufficient stock for the requested quantity.';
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

-- ----------------------------------------------------------------------------
-- STORED PROCEDURE 2: Full Transactional Single-Item Checkout (SQL Demo)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_place_quick_order$$
CREATE PROCEDURE sp_place_quick_order(
    IN  p_customer_id    INT,
    IN  p_service_type   VARCHAR(20),
    IN  p_table_number   VARCHAR(15),
    IN  p_payment_method VARCHAR(30),
    IN  p_trx_reference  VARCHAR(60),
    IN  p_special_note   VARCHAR(255),
    IN  p_product_id     INT,
    IN  p_quantity       INT,
    OUT p_order_id       INT,
    OUT p_token_number   VARCHAR(20)
)
BEGIN
    DECLARE v_total DECIMAL(10, 2);
    DECLARE v_pay_status VARCHAR(20);

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    SET p_token_number = CONCAT('KFL-', FLOOR(1000 + RAND() * 8999));

    INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
    VALUES (p_customer_id, p_token_number, p_service_type, p_table_number, 'Placed', 0.00, p_special_note);

    SET p_order_id = LAST_INSERT_ID();

    CALL sp_add_order_item(p_order_id, p_product_id, p_quantity);

    SELECT total_amount INTO v_total FROM orders WHERE order_id = p_order_id;

    SET v_pay_status = IF(p_payment_method = 'Cash at Counter', 'Pending', 'Paid');

    INSERT INTO payments (order_id, payment_method, payment_status, paid_amount, trx_reference, paid_at)
    VALUES (
        p_order_id,
        p_payment_method,
        v_pay_status,
        v_total,
        p_trx_reference,
        IF(v_pay_status = 'Paid', NOW(), NULL)
    );

    COMMIT;
END$$

DELIMITER ;
-- ============================================================================
-- Project: KafePoint: An In-Cafe E-Commerce Order Tracking & Review System
-- File:    04_queries_ep4_roles.sql
-- Purpose: 12+ Required SQL Queries, EP4 Investigation Queries & DB Roles
-- ============================================================================

USE kafelo_db;

-- ----------------------------------------------------------------------------
-- VERIFICATION: Confirm >= 20 records exist in EVERY table
-- ----------------------------------------------------------------------------
SELECT 'users'          AS table_name, COUNT(*) AS row_count FROM users
UNION ALL SELECT 'categories',     COUNT(*) FROM categories
UNION ALL SELECT 'products',       COUNT(*) FROM products
UNION ALL SELECT 'orders',         COUNT(*) FROM orders
UNION ALL SELECT 'order_items',    COUNT(*) FROM order_items
UNION ALL SELECT 'payments',       COUNT(*) FROM payments
UNION ALL SELECT 'order_tracking', COUNT(*) FROM order_tracking
UNION ALL SELECT 'reviews',        COUNT(*) FROM reviews;

-- ============================================================================
-- PART 1: CORE & COMPLEX SQL QUERIES (Section C Requirements)
-- ============================================================================

-- Q1 [Basic SELECT + WHERE + ORDER BY]:
-- Find all available items priced at or below 260 BDT with healthy stock (>= 20)
SELECT product_id, product_name, price_bdt, stock_qty, prep_minutes
FROM products
WHERE is_available = 1
  AND track_stock = 1
  AND price_bdt <= 260.00
  AND stock_qty >= 20
ORDER BY price_bdt ASC;

-- Q2 [GROUP BY + HAVING]:
-- Revenue and order count per payment method for Paid transactions (> 1,500 BDT total)
SELECT
    payment_method,
    COUNT(*) AS total_orders,
    SUM(paid_amount) AS total_revenue_bdt,
    ROUND(AVG(paid_amount), 2) AS avg_ticket_bdt
FROM payments
WHERE payment_status = 'Paid'
GROUP BY payment_method
HAVING SUM(paid_amount) > 1500.00
ORDER BY total_revenue_bdt DESC;

-- Q3 [INNER JOIN - Multi-Table]:
-- Complete itemized receipt view for Completed orders
SELECT
    o.token_number,
    u.full_name AS customer_name,
    o.service_type,
    c.category_name,
    p.product_name,
    oi.quantity,
    oi.unit_price,
    (oi.quantity * oi.unit_price) AS line_total_bdt
FROM orders o
INNER JOIN users u       ON o.customer_id = u.user_id
INNER JOIN order_items oi ON o.order_id = oi.order_id
INNER JOIN products p    ON oi.product_id = p.product_id
INNER JOIN categories c  ON p.category_id = c.category_id
WHERE o.current_status = 'Completed'
ORDER BY o.order_id ASC, oi.order_item_id ASC;

-- Q4 [LEFT JOIN]:
-- List ALL 20 categories and how many products belong to each (highlights empty categories)
SELECT
    c.category_id,
    c.category_name,
    COUNT(p.product_id) AS product_count,
    COALESCE(SUM(CASE WHEN p.track_stock = 1 THEN p.stock_qty ELSE 0 END), 0) AS total_stock
FROM categories c
LEFT JOIN products p ON c.category_id = p.category_id
GROUP BY c.category_id, c.category_name
ORDER BY product_count DESC, c.category_id ASC;

-- Q5 [RIGHT JOIN]:
-- Audit all products against Completed order items to spot items with 0 completed sales
SELECT
    p.product_id,
    p.product_name,
    p.price_bdt,
    COALESCE(SUM(CASE WHEN o.current_status = 'Completed' THEN oi.quantity ELSE 0 END), 0) AS completed_units_sold
FROM order_items oi
INNER JOIN orders o ON oi.order_id = o.order_id
RIGHT JOIN products p ON oi.product_id = p.product_id
GROUP BY p.product_id, p.product_name, p.price_bdt
ORDER BY completed_units_sold ASC, p.product_id ASC;

-- Q6 [Nested Subquery]:
-- Customers whose total completed spend is above the average customer total spend
SELECT
    u.user_id,
    u.full_name,
    u.email,
    SUM(o.total_amount) AS lifetime_spend_bdt
FROM users u
INNER JOIN orders o ON u.user_id = o.customer_id
WHERE o.current_status = 'Completed'
GROUP BY u.user_id, u.full_name, u.email
HAVING SUM(o.total_amount) > (
    SELECT AVG(customer_total)
    FROM (
        SELECT SUM(total_amount) AS customer_total
        FROM orders
        WHERE current_status = 'Completed'
        GROUP BY customer_id
    ) AS per_customer_totals
)
ORDER BY lifetime_spend_bdt DESC;

-- Q7 [Correlated Subquery]:
-- Find products with an average rating higher than the overall store average rating
SELECT
    p.product_id,
    p.product_name,
    ROUND((SELECT AVG(r2.rating) FROM reviews r2 WHERE r2.product_id = p.product_id), 2) AS product_avg_rating,
    (SELECT COUNT(*) FROM reviews r3 WHERE r3.product_id = p.product_id) AS review_count
FROM products p
WHERE (
    SELECT AVG(r2.rating)
    FROM reviews r2
    WHERE r2.product_id = p.product_id
) > (
    SELECT AVG(rating) FROM reviews
)
ORDER BY product_avg_rating DESC;

-- Q8 [VIEW Usage]:
-- Query the pre-built views for active cafe queue and top-rated catalog items
SELECT product_name, category_name, price_bdt, avg_rating, review_count
FROM vw_product_catalog_ratings
WHERE review_count > 0
ORDER BY avg_rating DESC, review_count DESC
LIMIT 10;

SELECT token_number, customer_name, service_type, table_number, current_status, total_amount, payment_status
FROM vw_order_summary
WHERE current_status IN ('Placed', 'Preparing', 'Ready')
ORDER BY created_at ASC;

-- Q9 [Order Tracking Audit]:
-- Calculate preparation + service lead time (in minutes) for Completed orders
SELECT
    o.token_number,
    o.service_type,
    MIN(CASE WHEN ot.status_stage = 'Placed'    THEN ot.updated_at END) AS placed_at,
    MAX(CASE WHEN ot.status_stage = 'Completed' THEN ot.updated_at END) AS completed_at,
    TIMESTAMPDIFF(
        MINUTE,
        MIN(CASE WHEN ot.status_stage = 'Placed'    THEN ot.updated_at END),
        MAX(CASE WHEN ot.status_stage = 'Completed' THEN ot.updated_at END)
    ) AS total_minutes
FROM orders o
INNER JOIN order_tracking ot ON o.order_id = ot.order_id
WHERE o.current_status = 'Completed'
GROUP BY o.order_id, o.token_number, o.service_type
ORDER BY total_minutes DESC;

-- Q10 [TRANSACTION + STORED PROCEDURE Demo - Safe Rollback Example]:
-- Demonstrates transaction atomicity when placing an order and rolling back for test
START TRANSACTION;
INSERT INTO orders (customer_id, token_number, service_type, table_number, current_status, total_amount, special_note)
VALUES (1, 'KFL-TEST-999', 'Dine-In', 'T-10', 'Placed', 0.00, 'Transaction rollback demo');
SET @demo_order_id = LAST_INSERT_ID();
CALL sp_add_order_item(@demo_order_id, 1, 1);
SELECT * FROM orders WHERE order_id = @demo_order_id;
ROLLBACK; -- Undoes test order and stock deduction cleanly

-- Note: To test trg_reviews_before_insert rejection manually in Workbench, run:
-- INSERT INTO reviews (order_id, product_id, customer_id, rating, comment)
-- VALUES (25, 2, 1, 5, 'Should fail because order 25 is still Placed, not Completed');

-- ============================================================================
-- PART 2: EP4 INVESTIGATIVE ANALYSIS QUERIES
-- ============================================================================

-- EP4-Q1: Which product categories drive the highest revenue and unit volume,
--         and do high-volume categories maintain strong customer ratings (>= 4.5)?
SELECT
    c.category_name,
    SUM(oi.quantity) AS units_sold,
    SUM(oi.quantity * oi.unit_price) AS category_revenue_bdt,
    ROUND(COALESCE(AVG(r.rating), 0), 2) AS avg_rating,
    COUNT(DISTINCT r.review_id) AS verified_reviews
FROM categories c
INNER JOIN products p     ON c.category_id = p.category_id
INNER JOIN order_items oi ON p.product_id = oi.product_id
INNER JOIN orders o       ON oi.order_id = o.order_id
LEFT JOIN reviews r       ON r.product_id = p.product_id AND r.order_id = o.order_id
WHERE o.current_status = 'Completed'
GROUP BY c.category_id, c.category_name
ORDER BY category_revenue_bdt DESC;

-- EP4-Q2: How do order volume and average spend differ across Dine-In vs. Takeaway
--         and across cafe time-of-day windows (Morning, Afternoon, Evening Adda)?
SELECT
    CASE
        WHEN HOUR(created_at) BETWEEN 8  AND 11 THEN 'Morning (08:00-11:59)'
        WHEN HOUR(created_at) BETWEEN 12 AND 16 THEN 'Afternoon (12:00-16:59)'
        ELSE 'Evening Adda (17:00-23:59)'
    END AS time_window,
    service_type,
    COUNT(*) AS completed_orders,
    SUM(total_amount) AS total_revenue_bdt,
    ROUND(AVG(total_amount), 2) AS avg_order_value_bdt
FROM orders
WHERE current_status = 'Completed'
GROUP BY time_window, service_type
ORDER BY FIELD(time_window, 'Morning (08:00-11:59)', 'Afternoon (12:00-16:59)', 'Evening Adda (17:00-23:59)'),
         service_type;

-- ============================================================================
-- PART 3: SYSTEM ROLES & PRIVILEGES (Section D - Optional DB Security)
-- ============================================================================
-- Run with an admin/root MySQL account to enforce least-privilege access:
-- CREATE ROLE IF NOT EXISTS 'kafelo_customer', 'kafelo_barista', 'kafelo_admin';
-- GRANT SELECT ON kafelo_db.vw_product_catalog_ratings TO 'kafelo_customer';
-- GRANT SELECT, INSERT ON kafelo_db.reviews TO 'kafelo_customer';
-- GRANT EXECUTE ON PROCEDURE kafelo_db.sp_place_quick_order TO 'kafelo_customer';
-- GRANT SELECT, UPDATE ON kafelo_db.orders TO 'kafelo_barista';
-- GRANT SELECT, UPDATE ON kafelo_db.payments TO 'kafelo_barista';
-- GRANT ALL PRIVILEGES ON kafelo_db.* TO 'kafelo_admin';
