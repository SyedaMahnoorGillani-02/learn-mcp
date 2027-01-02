CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
	order_id TEXT,
	customer_name TEXT,
	customer_email TEXT,
	customer_city TEXT,
	product_name TEXT,
	product_category TEXT,
	unit_price TEXT,
	quantity INT,
	order_date TEXT,
	org_id TEXT NOT NULL
);
