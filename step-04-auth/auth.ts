import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth.ts";

// Better Auth's CLI loads this file with Node to inspect the schema. Give the
// CLI an empty in-memory SQLite database so it can generate SQLite DDL for D1.
// The Worker never imports this file; it creates auth with the real D1 binding.
const cliDatabase = new DatabaseSync(":memory:");

export const auth = createAuth(
	{
		AUTH_DB: cliDatabase as unknown as D1Database,
		BETTER_AUTH_SECRET: "schema-generation-only-placeholder-not-used-at-runtime-00000000",
	},
	"http://localhost:8787",
);
