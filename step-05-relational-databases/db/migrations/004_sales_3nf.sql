-- Migration 004: Third Normal Form (3NF)
--
-- Rule: no non-key column may depend on another non-key column (no transitive
-- dependencies). Each fact is stored once, in the table it describes.
--
-- Columns breaking 3NF:
--   app.orders: customer_email and customer_city depend on customer_name
--               (a non-key column), not on the whole key (org_id, order_id).
--   app.order_items: product_category depends on product_name (a non-key
--                    column), not on the whole key (org_id, order_id,
--                    order_line_no).
--
-- Fix: extract app.customers, app.categories, app.products. Replace
-- customer_name/email/city in orders with customer_id FK; replace
-- product_name/product_category in order_items with product_id FK.
-- unit_price stays on order_items as a copy on purpose — the price paid that
-- day must not change when the catalog price changes.
-- org_id is in every primary and foreign key, plus NOT NULL, CHECK and UNIQUE.

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.customers (
	org_id TEXT NOT NULL,
	customer_id TEXT NOT NULL,
	name TEXT NOT NULL,
	email TEXT NOT NULL,
	city TEXT NOT NULL,
	PRIMARY KEY (org_id, customer_id),
	UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS app.categories (
	org_id TEXT NOT NULL,
	category_id TEXT NOT NULL,
	name TEXT NOT NULL,
	PRIMARY KEY (org_id, category_id),
	UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS app.products (
	org_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	name TEXT NOT NULL,
	category_id TEXT NOT NULL,
	list_price numeric(12,4) NOT NULL CHECK (list_price >= 0),
	PRIMARY KEY (org_id, product_id),
	UNIQUE (org_id, name),
	FOREIGN KEY (org_id, category_id) REFERENCES app.categories (org_id, category_id)
);

-- Populate customers from distinct customer facts in app.orders.
INSERT INTO app.customers (org_id, customer_id, name, email, city)
SELECT
	org_id,
	'cust-' || row_number() OVER (ORDER BY customer_name),
	customer_name,
	customer_email,
	customer_city
FROM (
	SELECT DISTINCT org_id, customer_name, customer_email, customer_city
	FROM app.orders
) d;

-- Populate categories from distinct categories in app.order_items.
INSERT INTO app.categories (org_id, category_id, name)
SELECT
	org_id,
	'cat-' || row_number() OVER (ORDER BY name),
	name
FROM (
	SELECT DISTINCT org_id, product_category AS name
	FROM app.order_items
) d;

-- Populate products from distinct products in app.order_items.
-- list_price comes from unit_price (a copy on purpose); min() picks the
-- catalog price seen for the product.
INSERT INTO app.products (org_id, product_id, name, category_id, list_price)
SELECT
	o.org_id,
	'prod-' || row_number() OVER (ORDER BY o.product_name),
	o.product_name,
	c.category_id,
	min(o.unit_price) AS list_price
FROM app.order_items o
JOIN app.categories c
  ON c.org_id = o.org_id AND c.name = o.product_category
GROUP BY o.org_id, o.product_name, c.category_id;

-- Link orders to customers.
ALTER TABLE app.orders ADD COLUMN IF NOT EXISTS customer_id TEXT;
UPDATE app.orders o
SET customer_id = c.customer_id
FROM app.customers c
WHERE c.org_id = o.org_id
  AND c.name = o.customer_name
  AND c.email = o.customer_email
  AND c.city = o.customer_city;
ALTER TABLE app.orders ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE app.orders
ADD CONSTRAINT fk_orders_customers
FOREIGN KEY (org_id, customer_id) REFERENCES app.customers (org_id, customer_id);

-- Drop redundant customer columns from orders (fact now lives in customers).
ALTER TABLE app.orders DROP COLUMN IF EXISTS customer_name;
ALTER TABLE app.orders DROP COLUMN IF EXISTS customer_email;
ALTER TABLE app.orders DROP COLUMN IF EXISTS customer_city;

-- Link order items to products.
ALTER TABLE app.order_items ADD COLUMN IF NOT EXISTS product_id TEXT;
UPDATE app.order_items oi
SET product_id = p.product_id
FROM app.products p
WHERE p.org_id = oi.org_id
  AND p.name = oi.product_name;
ALTER TABLE app.order_items ALTER COLUMN product_id SET NOT NULL;
ALTER TABLE app.order_items
ADD CONSTRAINT fk_order_items_products
FOREIGN KEY (org_id, product_id) REFERENCES app.products (org_id, product_id);

ALTER TABLE app.order_items
ADD CONSTRAINT chk_order_items_unit_price CHECK (unit_price >= 0);

-- Drop redundant product columns from order_items (fact now lives in products).
-- unit_price is kept as a copy on purpose.
ALTER TABLE app.order_items DROP COLUMN IF EXISTS product_name;
ALTER TABLE app.order_items DROP COLUMN IF EXISTS product_category;
