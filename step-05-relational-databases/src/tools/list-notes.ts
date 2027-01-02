import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RequestIdentity } from "../membership.ts";
import { listNotes, noteCategorySchema, noteSummarySchema } from "../notes.ts";
import { hasScope, missingScopeMessage, NOTES_READ_SCOPE } from "../scopes.ts";
import { toolError } from "../tool-result.ts";

const inputSchema = z.object({
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.default(20)
		.describe("Maximum number of note summaries to return (1 to 50). Defaults to 20."),
	category: noteCategorySchema
		.optional()
		.describe("Only return notes in this category. Omit to return all categories."),
});

const outputSchema = z.object({
	count: z.number().int().min(0).describe("Number of note summaries returned."),
	notes: z.array(noteSummarySchema).describe("Note summaries, newest first."),
});

export function registerListNotesTool(server: McpServer, identity: RequestIdentity): void {
	server.registerTool(
		"list_notes",
		{
			title: "List notes",
			description:
				"List saved customer account notes, newest first. Use this when the user asks what notes exist, wants an overview, or needs a note's ID before calling get_note or delete_note. Returns short summaries only (ID, title, category, createdAt), not the full note text.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
			},
		},
		async ({ limit, category }) => {
			if (!hasScope(identity.scopes, NOTES_READ_SCOPE)) {
				return toolError(missingScopeMessage(NOTES_READ_SCOPE));
			}
			try {
				const notes = await listNotes(env.NOTES, identity, { limit, category });
				const lines =
					notes.length === 0
						? ["No notes found."]
						: [
								`Found ${notes.length} note${notes.length === 1 ? "" : "s"}:`,
								...notes.map(
									(note) => `- ${note.id}: ${note.title} [${note.category}] (${note.createdAt})`,
								),
							];

				return {
					content: [{ type: "text" as const, text: lines.join("\n") }],
					structuredContent: { count: notes.length, notes },
				};
			} catch {
				return toolError("Could not read notes from storage right now. Try again.");
			}
		},
	);
}
