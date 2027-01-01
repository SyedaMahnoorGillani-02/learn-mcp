import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RequestIdentity } from "../membership.ts";
import { formatNoteText, getNote, noteIdSchema, noteSchema } from "../notes.ts";
import { hasScope, missingScopeMessage, NOTES_READ_SCOPE } from "../scopes.ts";
import { toolError } from "../tool-result.ts";

const inputSchema = z.object({
	id: noteIdSchema,
});

const outputSchema = z.object({
	note: noteSchema.describe("The full saved note."),
});

export function registerGetNoteTool(server: McpServer, identity: RequestIdentity): void {
	server.registerTool(
		"get_note",
		{
			title: "Get a note",
			description:
				"Get the full text of one saved note by its ID. Use after list_notes or create_note when the user wants to read a specific note. Does not search by title or text; use list_notes to find note IDs.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
			},
		},
		async ({ id }) => {
			if (!hasScope(identity.scopes, NOTES_READ_SCOPE)) {
				return toolError(missingScopeMessage(NOTES_READ_SCOPE));
			}
			try {
				const note = await getNote(env.NOTES, identity, id);
				if (note === null) {
					return toolError(
						`Note "${id}" was not found. Use list_notes to find valid note IDs.`,
					);
				}

				return {
					content: [{ type: "text" as const, text: formatNoteText(note) }],
					structuredContent: { note },
				};
			} catch {
				return toolError("Could not read the note from storage right now. Try again.");
			}
		},
	);
}
