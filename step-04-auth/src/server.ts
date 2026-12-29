import { McpServer } from "@modelcontextprotocol/server";
import { registerNotesPrompts } from "./prompts.ts";
import { registerNotesResources } from "./resources.ts";
import { registerCreateNoteTool } from "./tools/create-note.ts";
import { registerDeleteNoteTool } from "./tools/delete-note.ts";
import { registerGetNoteTool } from "./tools/get-note.ts";
import { registerListNotesTool } from "./tools/list-notes.ts";

export type ServerEvents = {
	notifyResourcesChanged?: () => void;
};

// Each call returns a fresh server so no request state lives in module scope.
export function createServer(events: ServerEvents = {}): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "1.0.0",
	});

	registerNotesResources(server);
	registerNotesPrompts(server);
	registerListNotesTool(server);
	registerGetNoteTool(server);
	registerCreateNoteTool(server, events.notifyResourcesChanged);
	registerDeleteNoteTool(server, events.notifyResourcesChanged);

	return server;
}
