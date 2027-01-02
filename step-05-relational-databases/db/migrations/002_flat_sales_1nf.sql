-- Migration 002: First Normal Form (1NF)
--
-- Rule: every cell holds exactly one value; no repeating groups.
-- Broken column: product_name in staging.flat_sales packs several products
-- into one cell (comma-separated), for example 'Basmati Rice, Masoor Dal'.
-- Fix: split packed cells into one row per product, number lines per order
-- with row_number(), and take unit_price and product_category for split
-- products from single-product rows of the same org_id and product.
-- Assumption: the row's quantity applies to each split product.
-- unit_price is numeric(12,4) so prices keep four decimals.
-- Every table is owned by org_id and org_id is part of every key.

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.flat_sales_1nf (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	order_line_no INT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	product_name TEXT NOT NULL,
	product_category TEXT NOT NULL,
	unit_price numeric(12,4) NOT NULL,
	quantity INT NOT NULL CHECK (quantity > 0),
	order_date DATE NOT NULL,
	PRIMARY KEY (org_id, order_id, order_line_no)
);

-- One INSERT ... SELECT from staging.flat_sales. Single-product rows stay one
-- row each. Multi-product rows are split with regexp_split_to_table so each
-- product gets its own row. order_line_no is numbered per org_id and order_id
-- with row_number(). unit_price and product_category for split products come
-- from single-product rows of the same org_id and product (product_ref).
WITH product_ref AS (
	SELECT org_id, trim(product_name) AS product_name,
	       min(product_category) AS product_category,
	       min(unit_price::numeric(12,4)) AS unit_price
	FROM staging.flat_sales
	WHERE product_name NOT LIKE '%,%' AND org_id = 'demo-org-001'
	GROUP BY org_id, trim(product_name)
),
single_rows AS (
	SELECT fs.org_id, fs.order_id,
	       row_number() OVER (PARTITION BY fs.org_id, fs.order_id ORDER BY trim(fs.product_name)) AS order_line_no,
	       fs.customer_name, fs.customer_email, fs.customer_city,
	       trim(fs.product_name) AS product_name,
	       fs.unit_price, fs.quantity, fs.order_date
	FROM staging.flat_sales fs
	WHERE fs.product_name NOT LIKE '%,%' AND fs.org_id = 'demo-org-001'
),
multi_rows AS (
	SELECT fs.org_id, fs.order_id,
	       row_number() OVER (PARTITION BY fs.org_id, fs.order_id ORDER BY trim(split.product)) AS order_line_no,
	       fs.customer_name, fs.customer_email, fs.customer_city,
	       trim(split.product) AS product_name,
	       fs.unit_price, fs.quantity, fs.order_date
	FROM staging.flat_sales fs,
	LATERAL regexp_split_to_table(fs.product_name, ',') AS split(product)
	WHERE fs.product_name LIKE '%,%' AND fs.org_id = 'demo-org-001'
)
INSERT INTO app.flat_sales_1nf (
	org_id, order_id, order_line_no,
	customer_name, customer_email, customer_city,
	product_name, product_category, unit_price, quantity, order_date
)
SELECT
	s.org_id, s.order_id, s.order_line_no,
	s.customer_name, s.customer_email, s.customer_city,
	s.product_name,
	coalesce(r.product_category, 'Grocery') AS product_category,
	coalesce(r.unit_price, s.unit_price::numeric(12,4)) AS unit_price,
	s.quantity, s.order_date::DATE
FROM single_rows s
LEFT JOIN product_ref r ON r.org_id = s.org_id AND r.product_name = s.product_name

UNION ALL

SELECT
	p.org_id, p.order_id, p.order_line_no,
	p.customer_name, p.customer_email, p.customer_city,
	p.product_name,
	coalesce(r.product_category, 'Grocery') AS product_category,
	coalesce(r.unit_price, p.unit_price::numeric(12,4)) AS unit_price,
	p.quantity, p.order_date::DATE
FROM multi_rows p
LEFT JOIN product_ref r ON r.org_id = p.org_id AND r.product_name = p.product_name;
