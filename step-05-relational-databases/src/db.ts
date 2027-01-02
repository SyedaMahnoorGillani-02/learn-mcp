import { Client } from "pg";

// Creates a pg Client wired to Neon. Every client gets an error listener so a
// dropped connection is logged instead of surfacing as an unhandled error that
// crashes the request. Call `await client.connect()` before use and
// `await client.end()` when done.
export function createDbClient(connectionString: string): Client {
	const client = new Client({ connectionString });
	client.on("error", (err: Error) => {
		console.error("pg client error:", err.message);
	});
	return client;
}
