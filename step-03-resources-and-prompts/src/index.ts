import { createMcpHandler } from "agents/mcp/server";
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
		if (url.pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}

		return handler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
