import { McpServer } from "@modelcontextprotocol/server";
import { registerGetTimeTool } from "./tools/get-time.ts";
import { registerGreetTool } from "./tools/greet.ts";

// Each call returns a fresh server so no request state lives in module scope.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	registerGreetTool(server);
	registerGetTimeTool(server);

	return server;
}
