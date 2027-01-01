import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RequestIdentity } from "../membership.ts";
import { formatNoteText, noteCategorySchema, noteSchema, saveNote } from "../notes.ts";
import { hasScope, missingScopeMessage, NOTES_WRITE_SCOPE } from "../scopes.ts";
import { toolError } from "../tool-result.ts";

const inputSchema = z.object({
	title: z
		.string()
		.trim()
		.min(1)
		.max(120)
		.describe("Short title for the note (1 to 120 characters)."),
	content: z
		.string()
		.trim()
		.min(1)
		.max(2000)
		.describe("The note text to save (1 to 2000 characters)."),
	category: noteCategorySchema
		.default("other")
		.describe("Note category. Defaults to other when omitted."),
});

const outputSchema = z.object({
	note: noteSchema.describe("The newly created note, including its server-generated ID."),
});

export function registerCreateNoteTool(
	server: McpServer,
	identity: RequestIdentity,
	notifyResourcesChanged?: () => void,
): void {
	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Save a new customer account note. Use this when the user asks to add, record, or create a note. The server generates the note ID and creation time; use the returned ID for get_note or delete_note. Never invent an ID.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
			},
		},
		async ({ title, content, category }) => {
			if (!hasScope(identity.scopes, NOTES_WRITE_SCOPE)) {
				return toolError(missingScopeMessage(NOTES_WRITE_SCOPE));
			}
			try {
				const note = {
					id: crypto.randomUUID(),
					title,
					content,
					category,
					createdAt: new Date().toISOString(),
				};

				await saveNote(env.NOTES, identity, note);
				notifyResourcesChanged?.();

				return {
					content: [
						{
							type: "text" as const,
							text: `Created note ${note.id}:\n${formatNoteText(note)}`,
						},
					],
					structuredContent: { note },
				};
			} catch {
				return toolError("Could not save the note right now. Try again.");
			}
		},
	);
}
