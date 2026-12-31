import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNoteTool } from "./tools/create-note.ts";
import { registerDeleteNoteTool } from "./tools/delete-note.ts";
import { registerGetNoteTool } from "./tools/get-note.ts";
import { registerListNotesTool } from "./tools/list-notes.ts";

// Each call returns a fresh server so no request state lives in module scope.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "1.0.0",
	});

	registerListNotesTool(server);
	registerGetNoteTool(server);
	registerCreateNoteTool(server);
	registerDeleteNoteTool(server);

	return server;
}
