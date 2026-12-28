import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

const PROTOCOL_VERSION = "2026-07-28";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Note = {
	id: string;
	title: string;
	content: string;
	category: string;
	createdAt: string;
};

type ToolCallResponse = {
	jsonrpc: "2.0";
	id: number;
	result?: {
		isError?: boolean;
		content?: { type: string; text?: string }[];
		structuredContent?: {
			note?: Note;
			notes?: Omit<Note, "content">[];
			count?: number;
			id?: string;
			deleted?: boolean;
		};
	};
	error?: { code: number; message: string };
};

async function callTool(
	name: string,
	args: Record<string, unknown>,
	id: number,
): Promise<ToolCallResponse> {
	const response = await exports.default.fetch(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": PROTOCOL_VERSION,
				"Mcp-Method": "tools/call",
				"Mcp-Name": name,
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "tools/call",
				params: {
					name,
					arguments: args,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
						"io.modelcontextprotocol/clientInfo": {
							name: "vitest",
							version: "1.0.0",
						},
						"io.modelcontextprotocol/clientCapabilities": {},
					},
				},
			}),
		}),
	);

	expect(response.status).toBe(200);
	return (await response.json()) as ToolCallResponse;
}

it("creates, lists, reads, filters and deletes notes in KV", async () => {
	const created = await callTool(
		"create_note",
		{
			title: "Call Ali at Karachi Foods",
			content: "Wants a price list on Friday.",
			category: "pricing",
		},
		1,
	);
	expect(created.error).toBeUndefined();
	expect(created.result?.isError).not.toBe(true);

	const note = created.result?.structuredContent?.note;
	if (!note) {
		throw new Error("create_note did not return a note");
	}
	expect(note.id).toMatch(UUID_PATTERN);
	expect(note.title).toBe("Call Ali at Karachi Foods");
	expect(note.content).toBe("Wants a price list on Friday.");
	expect(note.category).toBe("pricing");

	const listed = await callTool("list_notes", { category: "pricing", limit: 10 }, 2);
	expect(listed.error).toBeUndefined();
	expect(listed.result?.isError).not.toBe(true);
	const summaries = listed.result?.structuredContent?.notes ?? [];
	expect(summaries.map((summary) => summary.id)).toContain(note.id);
	expect(summaries.find((summary) => summary.id === note.id)).not.toHaveProperty("content");

	const fetched = await callTool("get_note", { id: note.id }, 3);
	expect(fetched.result?.structuredContent?.note).toEqual(note);

	const defaultCategory = await callTool(
		"create_note",
		{ title: "General note", content: "Saved without choosing a category." },
		4,
	);
	const otherNote = defaultCategory.result?.structuredContent?.note;
	expect(otherNote?.category).toBe("other");

	const deleted = await callTool("delete_note", { id: note.id }, 5);
	expect(deleted.result?.structuredContent).toEqual({ id: note.id, deleted: true });

	const missing = await callTool("get_note", { id: note.id }, 6);
	expect(missing.result?.isError).toBe(true);
	expect(missing.result?.content?.[0]?.text).toContain("not found");

	if (otherNote) {
		await callTool("delete_note", { id: otherNote.id }, 7);
	}
});

it("keeps 20 concurrent notes separate in KV", async () => {
	const titles = Array.from({ length: 20 }, (_, index) => `Concurrent note ${index + 1}`);

	const responses = await Promise.all(
		titles.map((title, index) =>
			callTool(
				"create_note",
				{
					title,
					content: `Content for note ${index + 1}`,
					category: "account",
				},
				index + 1,
			),
		),
	);

	const notes = responses.map((response) => {
		expect(response.error).toBeUndefined();
		expect(response.result?.isError).not.toBe(true);
		const note = response.result?.structuredContent?.note;
		if (!note) {
			throw new Error("create_note did not return a note");
		}
		return note;
	});

	expect(new Set(notes.map((note) => note.id)).size).toBe(20);

	const listed = await callTool("list_notes", { category: "account", limit: 50 }, 50);
	const listedIds = new Set(
		(listed.result?.structuredContent?.notes ?? []).map((summary) => summary.id),
	);
	for (const note of notes) {
		expect(listedIds.has(note.id)).toBe(true);
	}

	const reads = await Promise.all(
		notes.map((note, index) => callTool("get_note", { id: note.id }, 100 + index)),
	);
	reads.forEach((response, index) => {
		const read = response.result?.structuredContent?.note;
		expect(read?.title).toBe(titles[index]);
		expect(read?.content).toBe(`Content for note ${index + 1}`);
	});

	await Promise.all(
		notes.map((note, index) => callTool("delete_note", { id: note.id }, 200 + index)),
	);
});

it("returns a recoverable error for a missing note", async () => {
	const missingId = "00000000-0000-4000-8000-000000000000";

	const fetched = await callTool("get_note", { id: missingId }, 1);
	expect(fetched.result?.isError).toBe(true);
	expect(fetched.result?.content?.[0]?.text).toContain("list_notes");

	const deleted = await callTool("delete_note", { id: missingId }, 2);
	expect(deleted.result?.isError).toBe(true);
	expect(deleted.result?.content?.[0]?.text).toContain("list_notes");
});
