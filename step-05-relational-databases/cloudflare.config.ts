import { bindings, defineConfig } from "cf/config";
import { publicOriginForMode } from "./src/canonical-origin.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig((ctx) => ({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-31",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			// KV is shared by every copy of the Worker; Worker memory would not be.
			NOTES: bindings.kv({ id: "f9b15f6969fe4d95999275665b7822cc" }),
			// D1 holds Better Auth data only; notes stay in KV.
			AUTH_DB: bindings.d1({
				id: "004c01c1-ae64-44ab-8034-64e7c411bcce",
				name: "learn-mcp-step-05-auth",
			}),
			// development -> http://localhost:8787, test -> https://example.com,
			// everything else (including production) -> the deployed Worker origin.
			PUBLIC_ORIGIN: bindings.text(publicOriginForMode(ctx.mode)),
			// Neon connection string for business data; set as a Worker secret.
			DATABASE_URL: bindings.secret(),
		},
	},
}));
