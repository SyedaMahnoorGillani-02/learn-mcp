import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

const TEST_AUTH_SECRET = "test-only-better-auth-secret-0123456789abcdef";

export default defineConfig(async () => {
	const migrations = await readD1Migrations("./migrations");
	return {
		plugins: [
			cloudflareTest({
				config: true,
				miniflare: {
					bindings: {
						BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
						TEST_MIGRATIONS: migrations,
					},
				},
			}),
		],
		test: {
			setupFiles: ["./test/setup.ts"],
		},
	};
});
