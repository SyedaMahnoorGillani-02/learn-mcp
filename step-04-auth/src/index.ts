import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth.ts";
import { consentPage, loginPage } from "./auth-pages.ts";
import { createServer } from "./server.ts";

// Tools publish resource changes through the handler's notify controls, so open
// subscriptions/listen streams on this handler hear about creates and deletes.
const handler = createMcpHandler(
	() => createServer({ notifyResourcesChanged: () => handler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === "/login") return loginPage();
		if (url.pathname === "/consent") return consentPage();

		// Better Auth serves its API under /api/auth and, through plugin
		// onRequest hooks, the OAuth discovery metadata under /.well-known.
		if (url.pathname.startsWith("/api/auth") || url.pathname.startsWith("/.well-known/")) {
			// BETTER_AUTH_SECRET is a Worker secret, so it isn't in generated Env.
			const authEnv = env as Env & { BETTER_AUTH_SECRET: string };
			return createAuth(authEnv, url.origin).handler(request);
		}

		if (url.pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}

		return handler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
