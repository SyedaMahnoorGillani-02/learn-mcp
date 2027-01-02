import { env } from "cloudflare:workers";
import {
	ResourceNotFoundError,
	ResourceTemplate,
	type McpServer,
} from "@modelcontextprotocol/server";
import type { RequestIdentity } from "./membership.ts";
import { formatNoteText, getNote, listNotes } from "./notes.ts";
import { hasScope, missingScopeMessage, NOTES_READ_SCOPE } from "./scopes.ts";

// resources/list sends one page here, so cap it to keep the response small.
const RESOURCE_LIST_LIMIT = 200;

export function registerNotesResources(server: McpServer, identity: RequestIdentity): void {
	const notesTemplate = new ResourceTemplate("note://{id}", {
		list: async () => {
			if (!hasScope(identity.scopes, NOTES_READ_SCOPE)) {
				throw new Error(missingScopeMessage(NOTES_READ_SCOPE));
			}
			const notes = await listNotes(env.NOTES, identity, { limit: RESOURCE_LIST_LIMIT });
			return {
				resources: notes.map((note) => ({
					uri: `note://${note.id}`,
					name: note.title,
					title: note.title,
					description: `Customer note in the ${note.category} category.`,
					mimeType: "text/plain",
				})),
			};
		},
	});

	server.registerResource(
		"note",
		notesTemplate,
		{
			title: "Customer note",
			description: "A saved customer account note, addressed as note://{id}.",
			mimeType: "text/plain",
		},
		async (uri, variables) => {
			if (!hasScope(identity.scopes, NOTES_READ_SCOPE)) {
				throw new Error(missingScopeMessage(NOTES_READ_SCOPE));
			}
			const rawId = variables.id;
			const id = Array.isArray(rawId) ? rawId[0] : rawId;
			const note = id === undefined ? null : await getNote(env.NOTES, identity, id);
			if (note === null) {
				throw new ResourceNotFoundError(uri.href);
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: "text/plain",
						text: formatNoteText(note),
					},
				],
			};
		},
	);
}
