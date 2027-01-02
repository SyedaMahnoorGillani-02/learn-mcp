import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RequestIdentity } from "../membership.ts";
import { deleteNote, noteIdSchema } from "../notes.ts";
import { hasScope, missingScopeMessage, NOTES_WRITE_SCOPE } from "../scopes.ts";
import { toolError } from "../tool-result.ts";

const inputSchema = z.object({
	id: noteIdSchema,
});

const outputSchema = z.object({
	id: z.string().describe("The ID of the deleted note."),
	deleted: z.literal(true).describe("True when the note was deleted."),
});

export function registerDeleteNoteTool(
	server: McpServer,
	identity: RequestIdentity,
	notifyResourcesChanged?: () => void,
): void {
	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete a saved note by its ID. Use only when the user explicitly asks to delete or remove a specific note. If you do not know the ID, call list_notes first. This cannot be undone.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
			},
		},
		async ({ id }) => {
			if (!hasScope(identity.scopes, NOTES_WRITE_SCOPE)) {
				return toolError(missingScopeMessage(NOTES_WRITE_SCOPE));
			}
			try {
				const deleted = await deleteNote(env.NOTES, identity, id);
				if (!deleted) {
					return toolError(
						`Note "${id}" was not found, so nothing was deleted. Use list_notes to find valid note IDs.`,
					);
				}

				notifyResourcesChanged?.();

				return {
					content: [{ type: "text" as const, text: `Deleted note ${id}.` }],
					structuredContent: { id, deleted: true as const },
				};
			} catch {
				return toolError("Could not delete the note right now. Try again.");
			}
		},
	);
}
