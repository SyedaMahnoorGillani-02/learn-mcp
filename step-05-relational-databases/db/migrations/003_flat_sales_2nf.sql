-- Migration 003: Second Normal Form (2NF)
--
-- Rule: every non-key column must depend on the whole key, not just part of it.
-- The key of app.flat_sales_1nf is (org_id, order_id, order_line_no).
--
-- Columns that break 2NF (they depend only on (org_id, order_id), part of the key):
--   customer_name, customer_email, customer_city, order_date
-- These describe an order, not an order line, so they repeat on every line of
-- the same order.
--
-- Fix: split into app.orders (key: org_id, order_id) and app.order_items
-- (key: org_id, order_id, order_line_no). unit_price stays on order_items as a
-- copy on purpose — the price paid that day must not change when the catalog
-- price changes.
--
-- org_id is in every primary and foreign key so a row can never belong to
-- another company.

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.orders (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	order_date DATE NOT NULL,
	PRIMARY KEY (org_id, order_id)
);

CREATE TABLE IF NOT EXISTS app.order_items (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	order_line_no INT NOT NULL,
	product_name TEXT NOT NULL,
	product_category TEXT NOT NULL,
	unit_price numeric(12,4) NOT NULL,
	quantity INT NOT NULL CHECK (quantity > 0),
	PRIMARY KEY (org_id, order_id, order_line_no),
	FOREIGN KEY (org_id, order_id) REFERENCES app.orders (org_id, order_id)
);

-- Move one row per order into app.orders.
INSERT INTO app.orders (
	org_id, order_id, customer_name, customer_email, customer_city, order_date
)
SELECT DISTINCT
	org_id, order_id, customer_name, customer_email, customer_city, order_date
FROM app.flat_sales_1nf;

-- Move one row per order line into app.order_items.
-- unit_price is kept as a copy on purpose.
INSERT INTO app.order_items (
	org_id, order_id, order_line_no, product_name, product_category, unit_price, quantity
)
SELECT
	org_id, order_id, order_line_no, product_name, product_category, unit_price, quantity
FROM app.flat_sales_1nf;
