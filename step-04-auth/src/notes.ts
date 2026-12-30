import { z } from "zod";

export const noteCategories = ["account", "follow_up", "pricing", "issue", "other"] as const;
export const noteCategorySchema = z.enum(noteCategories);
export type NoteCategory = z.infer<typeof noteCategorySchema>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const noteIdSchema = z
	.string()
	.trim()
	.regex(UUID_PATTERN, "Must be a valid note ID (UUID) returned by list_notes or create_note.")
	.describe("The note's ID (a UUID from list_notes or create_note).");

export const noteSchema = z.object({
	id: z.string().regex(UUID_PATTERN),
	title: z.string(),
	content: z.string(),
	category: noteCategorySchema,
	createdAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

export const noteSummarySchema = noteSchema.omit({ content: true });
export type NoteSummary = z.infer<typeof noteSummarySchema>;

// Whose notes we are touching. Both IDs come from the verified identity, never
// from tool input, so every key and list stays inside one company and one user.
export type NoteScope = {
	orgId: string;
	userId: string;
};

function notePrefix(scope: NoteScope): string {
	return `org:${scope.orgId}:user:${scope.userId}:note:`;
}

function noteKey(scope: NoteScope, id: string): string {
	return `${notePrefix(scope)}${id}`;
}

export async function saveNote(kv: KVNamespace, scope: NoteScope, note: Note): Promise<void> {
	const metadata: NoteSummary = {
		id: note.id,
		title: note.title,
		category: note.category,
		createdAt: note.createdAt,
	};

	await kv.put(noteKey(scope, note.id), JSON.stringify(note), { metadata });
}

export async function getNote(kv: KVNamespace, scope: NoteScope, id: string): Promise<Note | null> {
	const raw = await kv.get(noteKey(scope, id));
	if (raw === null) {
		return null;
	}

	try {
		const parsed = noteSchema.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export async function listNotes(
	kv: KVNamespace,
	scope: NoteScope,
	options: { limit: number; category?: NoteCategory },
): Promise<NoteSummary[]> {
	const summaries: NoteSummary[] = [];
	let cursor: string | undefined;

	while (true) {
		const page = await kv.list({ prefix: notePrefix(scope), cursor });

		for (const key of page.keys) {
			const parsed = noteSummarySchema.safeParse(key.metadata);
			if (!parsed.success) {
				continue;
			}
			if (options.category !== undefined && parsed.data.category !== options.category) {
				continue;
			}
			summaries.push(parsed.data);
		}

		if (page.list_complete) {
			break;
		}
		cursor = page.cursor;
	}

	summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	return summaries.slice(0, options.limit);
}

export async function deleteNote(kv: KVNamespace, scope: NoteScope, id: string): Promise<boolean> {
	const existing = await kv.get(noteKey(scope, id));
	if (existing === null) {
		return false;
	}

	await kv.delete(noteKey(scope, id));
	return true;
}

export function formatNoteText(note: Note): string {
	return [
		`${note.title} [${note.category}]`,
		note.content,
		`ID: ${note.id}`,
		`Created: ${note.createdAt}`,
	].join("\n");
}
