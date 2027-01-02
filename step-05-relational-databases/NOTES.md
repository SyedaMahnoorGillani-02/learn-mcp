# Step 05: Relational Databases — Notes

## Walkthrough

### Migration 001: staging.flat_sales
Created `staging.flat_sales` with one row per order line. Customer name, email, city and product name, category, price repeat on every row. A few rows pack several products into `product_name` (for example `'Basmati Rice, Masoor Dal'`). This is the flat spreadsheet design — it causes update, insert and delete anomalies. Loaded 40 rows for demo company `demo-org-001` across Jan–Dec 2026, with several December 2026 orders.

### Migration 002: First Normal Form (1NF)
Rule: every cell holds exactly one value, no repeating groups. `product_name` broke it because it packed multiple products into one cell. Split packed cells with `regexp_split_to_table`, numbered lines per order with `row_number()` into `order_line_no`, and kept `unit_price` on each order line as a copy on purpose (the sale price must not change when the catalog price changes). Primary key: `(org_id, order_id, order_line_no)`.

### Migration 003: Second Normal Form (2NF)
Rule: every non-key column must depend on the whole key, not part of it. `customer_name`, `customer_email`, `customer_city`, `order_date` depended only on `(org_id, order_id)`, part of the key. Split into `app.orders` (key `(org_id, order_id)`) and `app.order_items` (key `(org_id, order_id, order_line_no)`). `unit_price` stays on order_items as a copy on purpose.

### Migration 004: Third Normal Form (3NF)
Rule: no non-key column may depend on another non-key column (no transitive dependencies). `customer_email` and `customer_city` depended on `customer_name` in `app.orders`; `product_category` depended on `product_name` in `app.order_items`. Extracted `app.customers`, `app.categories`, `app.products`. Replaced customer columns in `orders` with `customer_id` FK and product columns in `order_items` with `product_id` FK. `unit_price` stays on order_items as a copy on purpose.

Final tables: `app.customers`, `app.categories`, `app.products`, `app.orders`, `app.order_items`. Every row is owned by `org_id`, and `org_id` is in every primary and foreign key. `staging.flat_sales` is kept — not dropped — so you can compare the flat and normalized designs.

## Seed script
`npm run seed <org-id>` copies the demo company's data (`demo-org-001`) into your company in one transaction, safe to run twice. Run it after you sign up on the deployed server and your company exists.

## ER diagram

```mermaid
erDiagram
    app.customers ||--o{ app.orders : "places"
    app.orders ||--|{ app.order_items : "contains"
    app.products ||--|{ app.order_items : "included in"
    app.categories ||--o{ app.products : "groups"

    app.customers {
        text org_id PK
        text customer_id PK
        text name
        text email
        text city
    }
    app.categories {
        text org_id PK
        text category_id PK
        text name
    }
    app.products {
        text org_id PK
        text product_id PK
        text name
        text category_id FK
        numeric list_price
    }
    app.orders {
        text org_id PK
        text order_id PK
        text customer_id FK
        date order_date
    }
    app.order_items {
        text org_id PK
        text order_id PK
        int order_line_no PK
        text product_id FK
        numeric unit_price
        int quantity
    }
```