import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}

		return handler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
