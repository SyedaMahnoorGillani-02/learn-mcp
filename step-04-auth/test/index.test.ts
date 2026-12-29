import { env, exports } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { expect, it } from "vite-plus/test";
import worker from "../src/index.ts";

const PROTOCOL_VERSION = "2026-07-28";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_META = {
	"io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
	"io.modelcontextprotocol/clientInfo": {
		name: "vitest",
		version: "1.0.0",
	},
	"io.modelcontextprotocol/clientCapabilities": {},
};

type Note = {
	id: string;
	title: string;
	content: string;
	category: string;
	createdAt: string;
};

type RpcResponse<T> = {
	jsonrpc: "2.0";
	id: number;
	result?: T;
	error?: { code: number; message: string; data?: unknown };
};

type ToolResult = {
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

type ToolCallResponse = RpcResponse<ToolResult>;

type ResourceSummary = {
	uri: string;
	name: string;
	title?: string;
	description?: string;
	mimeType?: string;
};

type ResourceTemplateSummary = {
	name: string;
	uriTemplate: string;
	description?: string;
	mimeType?: string;
};

type ReadResourceResult = {
	contents: { uri: string; mimeType?: string; text?: string }[];
};

type PromptSummary = {
	name: string;
	title?: string;
	description?: string;
	arguments?: { name: string; description?: string; required?: boolean }[];
};

type GetPromptResult = {
	description?: string;
	messages: { role: string; content: { type: string; text?: string } }[];
};

type RequestSender = (request: Request) => Promise<Response>;

const sendViaEntrypoint: RequestSender = (request) => exports.default.fetch(request);

// The entrypoint wrapper gives each call its own I/O context. Calling the
// Worker handler directly keeps calls in this test's context, so a later
// request can write to the open subscriptions/listen stream.
const sendDirect: RequestSender = (request) =>
	worker.fetch(
		request as Parameters<typeof worker.fetch>[0],
		env,
		createExecutionContext(),
	);

async function callMethod<T>(
	method: string,
	params: Record<string, unknown>,
	id: number,
	mcpName?: string,
	send: RequestSender = sendViaEntrypoint,
): Promise<RpcResponse<T>> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": PROTOCOL_VERSION,
		"Mcp-Method": method,
	};
	if (mcpName !== undefined) {
		headers["Mcp-Name"] = mcpName;
	}

	const response = await send(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers,
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method,
				params: {
					...params,
					_meta: REQUEST_META,
				},
			}),
		}),
	);

	expect(response.status).toBe(200);
	return (await response.json()) as RpcResponse<T>;
}

async function callTool(
	name: string,
	args: Record<string, unknown>,
	id: number,
	send: RequestSender = sendViaEntrypoint,
): Promise<ToolCallResponse> {
	return callMethod<ToolResult>("tools/call", { name, arguments: args }, id, name, send);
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

it("lists and reads notes as resources", async () => {
	const created = await callTool(
		"create_note",
		{
			title: "Resource note for Hotel Lira",
			content: "Deliver the pricing list before the visit.",
			category: "follow_up",
		},
		1,
	);
	const note = created.result?.structuredContent?.note;
	if (!note) {
		throw new Error("create_note did not return a note");
	}

	const templates = await callMethod<{ resourceTemplates: ResourceTemplateSummary[] }>(
		"resources/templates/list",
		{},
		2,
	);
	expect(templates.error).toBeUndefined();
	expect(templates.result?.resourceTemplates).toContainEqual(
		expect.objectContaining({
			name: "note",
			uriTemplate: "note://{id}",
			mimeType: "text/plain",
		}),
	);

	const listed = await callMethod<{ resources: ResourceSummary[] }>("resources/list", {}, 3);
	expect(listed.error).toBeUndefined();
	expect(listed.result?.resources).toContainEqual(
		expect.objectContaining({
			uri: `note://${note.id}`,
			name: note.title,
			title: note.title,
			mimeType: "text/plain",
		}),
	);

	const read = await callMethod<ReadResourceResult>(
		"resources/read",
		{ uri: `note://${note.id}` },
		4,
		`note://${note.id}`,
	);
	expect(read.error).toBeUndefined();
	expect(read.result?.contents[0]).toEqual(
		expect.objectContaining({
			uri: `note://${note.id}`,
			mimeType: "text/plain",
		}),
	);
	expect(read.result?.contents[0]?.text).toContain(note.title);
	expect(read.result?.contents[0]?.text).toContain(note.content);
	expect(read.result?.contents[0]?.text).toContain(note.id);

	const missingUri = "note://00000000-0000-4000-8000-000000000000";
	const missing = await callMethod<ReadResourceResult>(
		"resources/read",
		{ uri: missingUri },
		5,
		missingUri,
	);
	expect(missing.result).toBeUndefined();
	expect(missing.error?.code).toBe(-32602);
	expect(missing.error?.message).toContain("Resource not found");
	expect(missing.error?.data).toMatchObject({ uri: missingUri });

	await callTool("delete_note", { id: note.id }, 6);

	const afterDelete = await callMethod<{ resources: ResourceSummary[] }>(
		"resources/list",
		{},
		7,
	);
	expect(
		afterDelete.result?.resources.some((resource) => resource.uri === `note://${note.id}`),
	).toBe(false);
});

it("lists and renders the summarize_notes prompt with and without a category", async () => {
	const listed = await callMethod<{ prompts: PromptSummary[] }>("prompts/list", {}, 1);
	expect(listed.error).toBeUndefined();
	const prompt = listed.result?.prompts.find((item) => item.name === "summarize_notes");
	expect(prompt).toEqual(
		expect.objectContaining({
			name: "summarize_notes",
			title: "Summarize notes",
		}),
	);
	expect(prompt?.arguments).toContainEqual(
		expect.objectContaining({
			name: "category",
			required: false,
		}),
	);
	expect(prompt?.arguments?.[0]?.description).toContain("pricing");

	const allNotes = await callMethod<GetPromptResult>(
		"prompts/get",
		{ name: "summarize_notes" },
		2,
		"summarize_notes",
	);
	expect(allNotes.error).toBeUndefined();
	expect(allNotes.result?.messages).toHaveLength(1);
	const allText = allNotes.result?.messages[0]?.content.text ?? "";
	expect(allNotes.result?.messages[0]?.role).toBe("user");
	expect(allText).toContain("list_notes");
	expect(allText).toContain("get_note");
	expect(allText).toContain("note://{id}");
	expect(allText).toContain("resources/read");
	expect(allText).toContain("all saved customer account notes");

	const pricingNotes = await callMethod<GetPromptResult>(
		"prompts/get",
		{ name: "summarize_notes", arguments: { category: "pricing" } },
		3,
		"summarize_notes",
	);
	expect(pricingNotes.error).toBeUndefined();
	const pricingText = pricingNotes.result?.messages[0]?.content.text ?? "";
	expect(pricingText).toContain('category "pricing"');
	expect(pricingText).toContain('category "pricing" to find');
	expect(pricingText).toContain("note://{id}");
	expect(pricingText).toContain("resources/read");

	const invalidCategory = await callMethod<GetPromptResult>(
		"prompts/get",
		{ name: "summarize_notes", arguments: { category: "not_a_category" } },
		4,
		"summarize_notes",
	);
	expect(invalidCategory.result).toBeUndefined();
	expect(invalidCategory.error?.code).toBe(-32602);
});

type SseBuffer = { text: string };

async function openResourceSubscription(
	id: number,
	send: RequestSender = sendViaEntrypoint,
): Promise<{
	reader: ReadableStreamDefaultReader<Uint8Array>;
	buffer: SseBuffer;
}> {
	const response = await send(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": PROTOCOL_VERSION,
				"Mcp-Method": "subscriptions/listen",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "subscriptions/listen",
				params: {
					notifications: { resourcesListChanged: true },
					_meta: REQUEST_META,
				},
			}),
		}),
	);
	expect(response.status).toBe(200);
	expect(response.headers.get("Content-Type")).toContain("text/event-stream");
	if (!response.body) {
		throw new Error("subscriptions/listen returned no stream");
	}
	return { reader: response.body.getReader(), buffer: { text: "" } };
}

const decoder = new TextDecoder();

async function readUntil(
	reader: ReadableStreamDefaultReader<Uint8Array>,
	buffer: SseBuffer,
	marker: string,
	occurrences = 1,
): Promise<void> {
	while (buffer.text.split(marker).length - 1 < occurrences) {
		const { value, done } = await reader.read();
		if (done) {
			throw new Error(`Subscription stream closed before ${marker} arrived`);
		}
		buffer.text += decoder.decode(value, { stream: true });
	}
}

// The real subscriptions/listen stream was checked by hand against `npm run
// dev` with two curl commands (create only).
it("notifies open resource subscriptions when notes change", async () => {
	const { reader, buffer } = await openResourceSubscription(1, sendDirect);
	let noteId: string | undefined;

	try {
		await readUntil(reader, buffer, "notifications/subscriptions/acknowledged");
		expect(buffer.text).toContain('"resourcesListChanged":true');

		const created = await callTool(
			"create_note",
			{
				title: "Subscription notification note",
				content: "Created while a listener is open.",
				category: "account",
			},
			2,
			sendDirect,
		);
		const note = created.result?.structuredContent?.note;
		if (!note) {
			throw new Error("create_note did not return a note");
		}
		noteId = note.id;

		await readUntil(reader, buffer, "notifications/resources/list_changed");
		expect(buffer.text).toContain("notifications/resources/list_changed");

		const deleted = await callTool("delete_note", { id: note.id }, 3, sendDirect);
		expect(deleted.result?.structuredContent?.deleted).toBe(true);
		noteId = undefined;

		await readUntil(reader, buffer, "notifications/resources/list_changed", 2);
	} finally {
		if (noteId !== undefined) {
			await callTool("delete_note", { id: noteId }, 4, sendDirect).catch(() => {});
		}
		await reader.cancel().catch(() => {});
	}
});
