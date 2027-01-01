import { bindings, defineConfig } from "cf/config";
import { publicOriginForMode } from "./src/canonical-origin.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig((ctx) => ({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-28",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			// KV is shared by every copy of the Worker; Worker memory would not be.
			NOTES: bindings.kv({ id: "d04a80e39840457e8ddfac2da0399a5f" }),
			// D1 holds Better Auth data only; notes stay in KV.
			AUTH_DB: bindings.d1({
				id: "722ad132-2e4c-4fc4-9f38-97e01f0f87b3",
				name: "learn-mcp-step-04-auth",
			}),
			// development -> http://localhost:8787, test -> https://example.com,
			// everything else (including production) -> the deployed Worker origin.
			PUBLIC_ORIGIN: bindings.text(publicOriginForMode(ctx.mode)),
		},
	},
}));
