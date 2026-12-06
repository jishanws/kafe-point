# KafePoint — ER Diagram, Cardinalities & 3NF Normalization

## 1. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    USERS ||--o{ ORDERS : "places (1:N)"
    USERS ||--o{ ORDER_TRACKING : "updates (1:N)"
    USERS ||--o{ REVIEWS : "writes (1:N)"
    CATEGORIES ||--o{ PRODUCTS : "contains (1:N)"
    ORDERS ||--|{ ORDER_ITEMS : "includes (1:N)"
    PRODUCTS ||--o{ ORDER_ITEMS : "ordered in (1:N)"
    ORDERS ||--|| PAYMENTS : "settled by (1:1)"
    ORDERS ||--|{ ORDER_TRACKING : "tracks stages (1:N)"
    ORDERS ||--o{ REVIEWS : "verifies (1:N)"
    PRODUCTS ||--o{ REVIEWS : "receives (1:N)"

    USERS {
        int user_id PK
        varchar full_name
        varchar email UK
        varchar phone UK
        enum role
    }
    CATEGORIES {
        int category_id PK
        varchar category_name UK
        varchar description
    }
    PRODUCTS {
        int product_id PK
        int category_id FK
        varchar product_name UK
        decimal price_bdt
        int stock_qty
        tinyint track_stock
        tinyint is_available
    }
    ORDERS {
        int order_id PK
        int customer_id FK
        varchar token_number UK
        enum service_type
        varchar table_number
        enum current_status
        decimal total_amount
    }
    ORDER_ITEMS {
        int order_item_id PK
        int order_id FK
        int product_id FK
        int quantity
        decimal unit_price
        tinyint stock_tracked
    }
    PAYMENTS {
        int payment_id PK
        int order_id FK,UK
        enum payment_method
        enum payment_status
        decimal paid_amount
        varchar trx_reference
    }
    ORDER_TRACKING {
        int tracking_id PK
        int order_id FK
        enum status_stage
        int updated_by FK
        varchar note
        datetime updated_at
    }
    REVIEWS {
        int review_id PK
        int order_id FK
        int product_id FK
        int customer_id FK
        tinyint rating
        varchar comment
    }
```

## 2. Relationship Cardinalities
- **USERS (1) ↔ ORDERS (N):** One customer can place many orders; each order belongs to one customer.
- **CATEGORIES (1) ↔ PRODUCTS (N):** One category holds many products; each product belongs to one category.
- **ORDERS (M) ↔ PRODUCTS (N) via `ORDER_ITEMS`:** Resolved into two `1:N` relationships with `UNIQUE (order_id, product_id)`.
- **ORDERS (1) ↔ PAYMENTS (1):** Each order has at most one payment record (`order_id` is `UNIQUE` in `payments`).
- **ORDERS (1) ↔ ORDER_TRACKING (N):** Each order records a full chronological log of stage transitions.
- **ORDERS (1) + PRODUCTS (1) + USERS (1) ↔ REVIEWS (N):** A customer can post one verified review per product per completed order (`UNIQUE (order_id, product_id, customer_id)`).

## 3. Normalization Proof (1NF → 2NF → 3NF)

1. **First Normal Form (1NF — Atomic Values & No Repeating Groups):**
   - Every column holds a single atomic value (no comma-separated product lists inside `orders`).
   - Repeating ordered items are separated into `order_items`; repeating stage updates are separated into `order_tracking`.
   - Every table has an explicit single-column `PRIMARY KEY`.

2. **Second Normal Form (2NF — No Partial Dependencies):**
   - All 8 tables use single-column surrogate primary keys (`user_id`, `category_id`, `product_id`, `order_id`, `order_item_id`, `payment_id`, `tracking_id`, `review_id`), and composite business uniqueness is enforced with `UNIQUE` constraints.
   - Therefore, no non-key attribute can partially depend on part of a composite key. For example, `product_name` lives only in `products`, not duplicated inside `order_items`.

3. **Third Normal Form (3NF — No Transitive Dependencies):**
   - Every non-key attribute depends *only* on its table's primary key:
     - `category_name` and `description` are isolated in `categories` instead of stored in `products` (`product_id → category_id → category_name` eliminated).
     - Customer `full_name` and `phone` live in `users` instead of `orders` (`order_id → customer_id → full_name` eliminated).
     - Payment details (`payment_method`, `trx_reference`) are separated into `payments` rather than cluttering `orders`.
     - **Important design note on `order_items.unit_price`:** Storing `unit_price` at purchase time is *not* a 3NF violation—it is a historical price snapshot required so past receipts remain accurate when `products.price_bdt` changes later.
