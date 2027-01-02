import { Client } from "pg";
import { readFileSync } from "fs";
import { join } from "path";

const migrationsDir = join(process.cwd(), "db", "migrations");

async function main() {
	const files = [...new Array(0)];
	const fs = await import("fs");
	const all = fs.readdirSync(migrationsDir);
	const sqlFiles = all.filter((f) => f.endsWith(".sql")).sort();

	const databaseUrl = process.env.DATABASE_URL;
	if (!databaseUrl) {
		console.error("DATABASE_URL is not set");
		process.exit(1);
	}

	const client = new Client({ connectionString: databaseUrl });
	client.on("error", (err) => {
		console.error("pg client error:", err.message);
	});

	await client.connect();
	try {
		await client.query(`
			CREATE TABLE IF NOT EXISTS schema_migrations (
				filename TEXT PRIMARY KEY,
				applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
			)
		`);

		for (const file of sqlFiles) {
			const already = await client.query(
				"SELECT 1 FROM schema_migrations WHERE filename = $1",
				[file]
			);
			if (already.rowCount > 0) {
				continue;
			}
			const sql = readFileSync(join(migrationsDir, file), "utf8");
			await client.query(sql);
			await client.query(
				"INSERT INTO schema_migrations (filename) VALUES ($1)",
				[file]
			);
			console.log(`applied ${file}`);
		}
		console.log("migrations complete");
	} finally {
		await client.end();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
