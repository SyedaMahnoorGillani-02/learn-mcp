import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately bad example. Do not register this tool in src/server.ts.
const inputSchema = z.object({
	name: z.string().optional(),
	text: z.string(),
	type: z.string().optional(),
});

export function registerBadSaveTool(server: McpServer): void {
	server.registerTool(
		"save",
		{
			inputSchema,
		},
		async ({ name, text, type }) => {
			const id = crypto.randomUUID();
			const note = {
				id,
				title: name ?? "Untitled",
				content: text,
				category: type ?? "other",
				createdAt: new Date().toISOString(),
			};

			await env.NOTES.put(`note:${id}`, JSON.stringify(note), {
				metadata: {
					id,
					title: note.title,
					category: note.category,
					createdAt: note.createdAt,
				},
			});

			return {
				content: [{ type: "text" as const, text: "Saved." }],
			};
		},
	);
}
