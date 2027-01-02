import { Client } from "pg";

// Copies the demo company's data (demo-org-001) into your company in one
// transaction. Safe to run twice: ON CONFLICT ... DO NOTHING skips rows that
// already exist for your org_id. Pass your org_id as the first argument.
// DATABASE_URL is read from the environment (set by `node --env-file=.dev.vars`
// or the Worker secret), never from .dev.vars directly.
const targetOrgId = process.argv[2];
if (!targetOrgId) {
	console.error("Usage: node scripts/seed-company.js <org-id>");
	process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error("DATABASE_URL is not set");
	process.exit(1);
}

const client = new Client({ connectionString: databaseUrl });
client.on("error", (err) => {
	console.error("pg client error:", err.message);
});

async function main() {
	await client.connect();
	try {
		await client.query("BEGIN");

		// Customers first (orders reference them).
		await client.query(
			`INSERT INTO app.customers (org_id, customer_id, name, email, city)
			 SELECT $1, customer_id, name, email, city
			 FROM app.customers
			 WHERE org_id = 'demo-org-001'
			 ON CONFLICT (org_id, customer_id) DO NOTHING`,
			[targetOrgId]
		);

		// Categories next (products reference them).
		await client.query(
			`INSERT INTO app.categories (org_id, category_id, name)
			 SELECT $1, category_id, name
			 FROM app.categories
			 WHERE org_id = 'demo-org-001'
			 ON CONFLICT (org_id, category_id) DO NOTHING`,
			[targetOrgId]
		);

		// Products (order_items reference them).
		await client.query(
			`INSERT INTO app.products (org_id, product_id, name, category_id, list_price)
			 SELECT $1, product_id, name, category_id, list_price
			 FROM app.products
			 WHERE org_id = 'demo-org-001'
			 ON CONFLICT (org_id, product_id) DO NOTHING`,
			[targetOrgId]
		);

		// Orders (order_items reference them).
		await client.query(
			`INSERT INTO app.orders (org_id, order_id, customer_id, order_date)
			 SELECT $1, order_id, customer_id, order_date
			 FROM app.orders
			 WHERE org_id = 'demo-org-001'
			 ON CONFLICT (org_id, order_id) DO NOTHING`,
			[targetOrgId]
		);

		// Order items last.
		await client.query(
			`INSERT INTO app.order_items (org_id, order_id, order_line_no, product_id, unit_price, quantity)
			 SELECT $1, order_id, order_line_no, product_id, unit_price, quantity
			 FROM app.order_items
			 WHERE org_id = 'demo-org-001'
			 ON CONFLICT (org_id, order_id, order_line_no) DO NOTHING`,
			[targetOrgId]
		);

		await client.query("COMMIT");
		console.log(`Seeded company ${targetOrgId} from demo-org-001 (safe to re-run).`);
	} catch (err) {
		await client.query("ROLLBACK").catch(() => {});
		console.error(err);
		process.exit(1);
	} finally {
		await client.end();
	}
}

main();
