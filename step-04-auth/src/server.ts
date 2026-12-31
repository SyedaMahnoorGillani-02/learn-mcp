import { McpServer } from "@modelcontextprotocol/server";
import type { RequestIdentity } from "./membership.ts";
import { registerNotesPrompts } from "./prompts.ts";
import { registerNotesResources } from "./resources.ts";
import { registerCreateNoteTool } from "./tools/create-note.ts";
import { registerDeleteNoteTool } from "./tools/delete-note.ts";
import { registerGetNoteTool } from "./tools/get-note.ts";
import { registerListCompanyMembersTool } from "./tools/list-company-members.ts";
import { registerListNotesTool } from "./tools/list-notes.ts";

export type ServerEvents = {
	identity: RequestIdentity;
	notifyResourcesChanged?: () => void;
};

// Each call returns a fresh server so no request state lives in module scope.
export function createServer(events: ServerEvents): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "1.0.0",
	});

	registerNotesResources(server, events.identity);
	registerNotesPrompts(server);
	registerListNotesTool(server, events.identity);
	registerListCompanyMembersTool(server, events.identity);
	registerGetNoteTool(server, events.identity);
	registerCreateNoteTool(server, events.identity, events.notifyResourcesChanged);
	registerDeleteNoteTool(server, events.identity, events.notifyResourcesChanged);

	return server;
}
