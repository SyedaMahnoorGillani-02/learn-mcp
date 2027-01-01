import { env, exports } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { beforeEach, expect, it } from "vite-plus/test";
import {
	createAuth,
	needsCompanySelection,
	resolveCompanyId,
	resolveTokenCompanyId,
} from "../src/auth.ts";
import worker from "../src/index.ts";
import { identityFromAuthInfo, resolveRequestIdentity } from "../src/membership.ts";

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

const ORIGIN = "https://example.com";
const RESOURCE = `${ORIGIN}/mcp`;

let defaultUserId = "";
let defaultOrgId = "";
let authToken = "";
let sequence = 0;

function nextId(prefix: string): string {
	sequence += 1;
	return `${prefix}-${sequence}`;
}

function authEnv() {
	return {
		AUTH_DB: env.AUTH_DB,
		BETTER_AUTH_SECRET: (env as unknown as { BETTER_AUTH_SECRET: string }).BETTER_AUTH_SECRET,
	};
}

async function seedUser(userId: string): Promise<void> {
	const now = new Date().toISOString();
	await env.AUTH_DB.prepare(
		'insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") values (?, ?, ?, ?, ?, ?)',
	)
		.bind(userId, userId, `${userId}@example.com`, 1, now, now)
		.run();
}

async function seedMembership(orgId: string, userId: string, role = "member"): Promise<void> {
	const now = new Date().toISOString();
	await env.AUTH_DB.batch([
		env.AUTH_DB.prepare(
			'insert or ignore into "organization" ("id", "name", "slug", "createdAt") values (?, ?, ?, ?)',
		).bind(orgId, orgId, orgId, now),
		env.AUTH_DB.prepare(
			'insert into "member" ("id", "organizationId", "userId", "role", "createdAt") values (?, ?, ?, ?, ?)',
		).bind(`${orgId}-${userId}`, orgId, userId, role, now),
	]);
}

async function mintToken(payload: Record<string, unknown> = {}): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const claims: Record<string, unknown> = {
		sub: defaultUserId,
		org_id: defaultOrgId,
		azp: "test-client",
		scope: "notes:read notes:write",
		aud: RESOURCE,
		iss: ORIGIN,
		iat: now,
		exp: now + 3600,
	};
	for (const [key, value] of Object.entries(payload)) {
		if (value === undefined) {
			delete claims[key];
		} else {
			claims[key] = value;
		}
	}
	const auth = createAuth(authEnv(), ORIGIN);
	const result = await auth.api.signJWT({ body: { payload: claims } });
	return result.token;
}

beforeEach(async () => {
	defaultUserId = nextId("user");
	defaultOrgId = nextId("org");
	await seedUser(defaultUserId);
	await seedMembership(defaultOrgId, defaultUserId, "admin");
	authToken = await mintToken();
});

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
		members?: { name: string; role: string }[];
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

async function postMcp(headers: Record<string, string> = {}): Promise<Response> {
	return sendViaEntrypoint(
		new Request(RESOURCE, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": PROTOCOL_VERSION,
				"Mcp-Method": "tools/list",
				...headers,
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
				params: { _meta: REQUEST_META },
			}),
		}),
	);
}

async function expectUnauthorized(response: Response, withError = true): Promise<void> {
	expect(response.status).toBe(401);
	expect(response.headers.get("Content-Type")).toContain("application/json");
	const challenge = response.headers.get("WWW-Authenticate") ?? "";
	expect(challenge).toMatch(/^Bearer\s/);
	expect(challenge).toContain(
		`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
	);
	expect(challenge).toContain('scope="notes:read notes:write"');
	if (withError) {
		expect(challenge).toContain('error="invalid_token"');
	}
	const body = (await response.json()) as {
		jsonrpc?: string;
		id?: unknown;
		error?: { code?: number; message?: string };
	};
	expect(body.jsonrpc).toBe("2.0");
	expect(body.id).toBeNull();
	expect(body.error?.code).toBe(-32000);
	expect(typeof body.error?.message).toBe("string");
	expect((body.error?.message ?? "").length).toBeGreaterThan(0);
}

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
	if (authToken) {
		headers.Authorization = `Bearer ${authToken}`;
	}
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
				Authorization: `Bearer ${authToken}`,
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

it("publishes protected resource metadata and challenges unauthenticated calls", async () => {
	const metadataResponse = await sendViaEntrypoint(
		new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`),
	);
	expect(metadataResponse.status).toBe(200);
	expect(metadataResponse.headers.get("Content-Type")).toContain("application/json");
	const metadata = (await metadataResponse.json()) as {
		resource?: string;
		authorization_servers?: string[];
	};
	expect(metadata.resource).toBe(RESOURCE);
	expect(metadata.authorization_servers).toContain(ORIGIN);

	await expectUnauthorized(await postMcp(), false);
});

it("rejects requests for a non-canonical origin or Host header", async () => {
	for (const url of [
		"https://evil.example/.well-known/oauth-protected-resource/mcp",
		"https://evil.example/mcp",
		"http://example.com/login",
		"https://example.com:8443/login",
	]) {
		const response = await sendViaEntrypoint(new Request(url));
		expect(response.status, url).toBe(421);
		expect(await response.text()).toBe("Misdirected Request");
	}

	const forgedHost = new Request(`${ORIGIN}/login`, {
		headers: { Host: "evil.example" },
	});
	const response = await sendViaEntrypoint(forgedHost);
	expect(response.status).toBe(421);
});

it("ignores forwarded host headers and advertises the canonical origin", async () => {
	const metadataResponse = await sendViaEntrypoint(
		new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`, {
			headers: {
				"X-Forwarded-Host": "evil.example",
				"X-Forwarded-Proto": "http",
			},
		}),
	);
	expect(metadataResponse.status).toBe(200);
	const metadata = (await metadataResponse.json()) as {
		resource?: string;
		authorization_servers?: string[];
	};
	expect(metadata.resource).toBe(RESOURCE);
	expect(metadata.authorization_servers).toEqual([ORIGIN]);

	await expectUnauthorized(
		await postMcp({
			"X-Forwarded-Host": "evil.example",
			"X-Forwarded-Proto": "http",
		}),
		false,
	);
});

it("rejects malformed, expired, wrongly targeted, and forged tokens", async () => {
	const malformed = await postMcp({ Authorization: "Bearer not-a-jwt" });
	await expectUnauthorized(malformed);

	const parts = authToken.split(".");
	const signature = parts[2] ?? "";
	const index = Math.floor(signature.length / 2);
	const replacement = signature[index] === "A" ? "B" : "A";
	parts[2] = signature.slice(0, index) + replacement + signature.slice(index + 1);
	const tampered = parts.join(".");
	await expectUnauthorized(await postMcp({ Authorization: `Bearer ${tampered}` }));

	const otherUserId = nextId("user");
	const otherOrgId = nextId("org");
	await seedUser(otherUserId);
	await seedMembership(otherOrgId, otherUserId, "admin");

	const now = Math.floor(Date.now() / 1000);
	const rejectedCases: { label: string; payload: Record<string, unknown> }[] = [
		{ label: "expired", payload: { exp: now - 60 } },
		{ label: "wrong audience", payload: { aud: `${ORIGIN}/other` } },
		{ label: "wrong issuer", payload: { iss: "https://issuer.example" } },
		{ label: "missing azp", payload: { azp: undefined } },
		{ label: "missing subject", payload: { sub: undefined } },
		{ label: "missing company", payload: { org_id: undefined } },
		{ label: "another user's company", payload: { org_id: otherOrgId } },
	];
	for (const testCase of rejectedCases) {
		const token = await mintToken(testCase.payload);
		const response = await postMcp({ Authorization: `Bearer ${token}` });
		expect(response.status, testCase.label).toBe(401);
		await expectUnauthorized(response);
	}
});

it("re-reads the role from membership on every request and rejects removed members", async () => {
	const userId = nextId("user");
	const orgId = nextId("org");
	await seedUser(userId);
	await seedMembership(orgId, userId, "admin");
	const token = await mintToken({ sub: userId, org_id: orgId });

	// Lookalike claims must not override the verified sub and org_id.
	const claims = {
		sub: userId,
		org_id: orgId,
		userId: "forged-user",
		orgId: "forged-org",
	};
	expect(await resolveRequestIdentity(env.AUTH_DB, claims)).toEqual({
		userId,
		orgId,
		role: "admin",
		scopes: [],
	});

	await env.AUTH_DB.prepare(
		'update "member" set "role" = ? where "userId" = ? and "organizationId" = ?',
	)
		.bind("member", userId, orgId)
		.run();
	expect(await resolveRequestIdentity(env.AUTH_DB, claims)).toEqual({
		userId,
		orgId,
		role: "member",
		scopes: [],
	});

	await env.AUTH_DB.prepare(
		'update "member" set "role" = ? where "userId" = ? and "organizationId" = ?',
	)
		.bind("admin", userId, orgId)
		.run();
	expect(await resolveRequestIdentity(env.AUTH_DB, claims)).toEqual({
		userId,
		orgId,
		role: "admin",
		scopes: [],
	});

	const allowed = await postMcp({ Authorization: `Bearer ${token}` });
	expect(allowed.status).toBe(200);
	await allowed.text();

	await env.AUTH_DB.prepare(
		'delete from "member" where "userId" = ? and "organizationId" = ?',
	)
		.bind(userId, orgId)
		.run();
	expect(await resolveRequestIdentity(env.AUTH_DB, claims)).toBeNull();

	const removed = await postMcp({ Authorization: `Bearer ${token}` });
	expect(removed.status).toBe(401);
	const challenge = removed.headers.get("WWW-Authenticate") ?? "";
	expect(challenge).toContain('error="invalid_token"');
	const body = (await removed.json()) as { error?: { message?: string } };
	expect(body.error?.message?.toLowerCase()).toContain("membership");
});

it("requires a company choice for users in several companies", async () => {
	const userId = nextId("user");
	const personalOrgId = nextId("org");
	const secondOrgId = nextId("org");
	await seedUser(userId);
	await seedMembership(personalOrgId, userId, "admin");
	await seedMembership(secondOrgId, userId, "member");

	expect(await needsCompanySelection(env.AUTH_DB, userId, null)).toBe(true);
	await expect(resolveCompanyId(env.AUTH_DB, userId, null)).rejects.toThrow(
		"Choose a company before connecting.",
	);
	await expect(resolveTokenCompanyId(env.AUTH_DB, userId, undefined)).rejects.toThrow(
		"Choose a company before connecting.",
	);
	await expect(
		resolveTokenCompanyId(env.AUTH_DB, userId, nextId("other-org")),
	).rejects.toThrow("Choose a company before connecting.");

	expect(await needsCompanySelection(env.AUTH_DB, userId, secondOrgId)).toBe(false);
	expect(await resolveCompanyId(env.AUTH_DB, userId, secondOrgId)).toBe(secondOrgId);
	expect(await resolveTokenCompanyId(env.AUTH_DB, userId, secondOrgId)).toBe(secondOrgId);

	// A single-company user falls back to their only membership before set-active runs.
	const singleUserId = nextId("user");
	const onlyOrgId = nextId("org");
	await seedUser(singleUserId);
	await seedMembership(onlyOrgId, singleUserId, "admin");
	expect(await needsCompanySelection(env.AUTH_DB, singleUserId, null)).toBe(false);
	expect(await resolveCompanyId(env.AUTH_DB, singleUserId, null)).toBe(onlyOrgId);

	// A stale active organization is ignored in favor of the only real membership.
	const staleOrgId = nextId("stale-org");
	expect(await needsCompanySelection(env.AUTH_DB, singleUserId, staleOrgId)).toBe(false);
	expect(await resolveCompanyId(env.AUTH_DB, singleUserId, staleOrgId)).toBe(onlyOrgId);

	// A user with no memberships cannot get a token.
	const lonelyUserId = nextId("user");
	await seedUser(lonelyUserId);
	expect(await needsCompanySelection(env.AUTH_DB, lonelyUserId, null)).toBe(true);
	await expect(resolveCompanyId(env.AUTH_DB, lonelyUserId, null)).rejects.toThrow(
		"Choose a company before connecting.",
	);
});

it("serves the company chooser that sets the active company and continues OAuth", async () => {
	const response = await sendViaEntrypoint(new Request(`${ORIGIN}/company`));
	expect(response.status).toBe(200);
	expect(response.headers.get("Content-Type")).toContain("text/html");
	const html = await response.text();
	expect(html).toContain("Choose a company");
	expect(html).toContain("/api/auth/organization/list");
	expect(html).toContain("/api/auth/organization/set-active");
	expect(html).toContain("/api/auth/oauth2/continue");
});

it("unpacks the verified identity for the MCP handler and refuses a missing one", () => {
	const identity = identityFromAuthInfo({
		token: "token",
		clientId: "test-client",
		scopes: ["notes:read", "notes:write"],
		extra: { userId: "u1", orgId: "o1", role: "admin" },
	});
	expect(identity).toEqual({
		userId: "u1",
		orgId: "o1",
		role: "admin",
		scopes: ["notes:read", "notes:write"],
	});

	expect(() => identityFromAuthInfo(undefined)).toThrow(/verified identity/);
	expect(() =>
		identityFromAuthInfo({
			token: "token",
			clientId: "test-client",
			scopes: [],
			extra: { userId: "u1" },
		}),
	).toThrow(/verified identity/);
});

it("keeps each user's notes private inside their company and user ID", async () => {
	const created = await callTool(
		"create_note",
		{
			title: "My private note",
			content: "Only the signed-in user may read this.",
			category: "account",
		},
		1,
	);
	const note = created.result?.structuredContent?.note;
	if (!note) {
		throw new Error("create_note did not return a note");
	}

	// The KV key carries both the company and the user from the verified identity.
	const raw = await env.NOTES.get(`org:${defaultOrgId}:user:${defaultUserId}:note:${note.id}`);
	expect(raw).not.toBeNull();

	// A colleague in the same company must not see or touch it.
	const colleagueId = nextId("user");
	await seedUser(colleagueId);
	await seedMembership(defaultOrgId, colleagueId, "member");
	const colleagueToken = await mintToken({ sub: colleagueId, org_id: defaultOrgId });

	// An admin of another company must not see it either.
	const otherAdminId = nextId("user");
	const otherOrgId = nextId("org");
	await seedUser(otherAdminId);
	await seedMembership(otherOrgId, otherAdminId, "admin");
	const otherAdminToken = await mintToken({ sub: otherAdminId, org_id: otherOrgId });

	const originalToken = authToken;
	try {
		for (const token of [colleagueToken, otherAdminToken]) {
			authToken = token;

			const listed = await callTool("list_notes", { limit: 50 }, 2);
			const listedIds = (listed.result?.structuredContent?.notes ?? []).map((item) => item.id);
			expect(listedIds).not.toContain(note.id);

			const fetched = await callTool("get_note", { id: note.id }, 3);
			expect(fetched.result?.isError).toBe(true);
			expect(fetched.result?.content?.[0]?.text).toContain("not found");

			const deleted = await callTool("delete_note", { id: note.id }, 4);
			expect(deleted.result?.isError).toBe(true);
			expect(deleted.result?.content?.[0]?.text).toContain("not found");

			const resources = await callMethod<{ resources: ResourceSummary[] }>(
				"resources/list",
				{},
				5,
			);
			expect(
				(resources.result?.resources ?? []).some(
					(resource) => resource.uri === `note://${note.id}`,
				),
			).toBe(false);
		}
	} finally {
		authToken = originalToken;
	}

	// The owner's note is still there and untouched.
	const stillThere = await callTool("get_note", { id: note.id }, 6);
	expect(stillThere.result?.structuredContent?.note).toEqual(note);
	await callTool("delete_note", { id: note.id }, 7);
});

it("limits list_company_members to admins and returns only name and role", async () => {
	const memberId = nextId("user");
	await seedUser(memberId);
	await seedMembership(defaultOrgId, memberId, "member");

	const otherUserId = nextId("user");
	const otherOrgId = nextId("org");
	await seedUser(otherUserId);
	await seedMembership(otherOrgId, otherUserId, "admin");

	// The default identity is an admin of defaultOrgId.
	const listed = await callTool("list_company_members", {}, 1);
	expect(listed.error).toBeUndefined();
	expect(listed.result?.isError).not.toBe(true);
	const members = listed.result?.structuredContent?.members ?? [];
	expect(members).toEqual(
		expect.arrayContaining([
			{ name: defaultUserId, role: "admin" },
			{ name: memberId, role: "member" },
		]),
	);
	expect(members).not.toContainEqual(expect.objectContaining({ name: otherUserId }));
	for (const member of members) {
		expect(Object.keys(member).sort()).toEqual(["name", "role"]);
	}
	const text = listed.result?.content?.[0]?.text ?? "";
	expect(text).not.toContain("@");

	// A member gets a clear permission error, not the list.
	const memberToken = await mintToken({ sub: memberId, org_id: defaultOrgId });
	const originalToken = authToken;
	try {
		authToken = memberToken;
		const denied = await callTool("list_company_members", {}, 2);
		expect(denied.result?.isError).toBe(true);
		const deniedText = denied.result?.content?.[0]?.text ?? "";
		expect(deniedText.toLowerCase()).toContain("only an admin");
		expect(denied.result?.structuredContent).toBeUndefined();
	} finally {
		authToken = originalToken;
	}
});

it("allows a read-only token to read notes but blocks creating and deleting them", async () => {
	const created = await callTool(
		"create_note",
		{
			title: "Read-only token test note",
			content: "Created before switching to a read-only token.",
			category: "account",
		},
		1,
	);
	const note = created.result?.structuredContent?.note;
	if (!note) {
		throw new Error("create_note did not return a note");
	}

	const readOnlyToken = await mintToken({ scope: "notes:read" });
	const originalToken = authToken;
	try {
		authToken = readOnlyToken;

		const listed = await callTool("list_notes", { limit: 10 }, 2);
		expect(listed.result?.isError).not.toBe(true);
		expect((listed.result?.structuredContent?.notes ?? []).some((item) => item.id === note.id)).toBe(
			true,
		);

		const fetched = await callTool("get_note", { id: note.id }, 3);
		expect(fetched.result?.isError).not.toBe(true);
		expect(fetched.result?.structuredContent?.note).toEqual(note);

		const blockedCreate = await callTool(
			"create_note",
			{
				title: "Should not be saved",
				content: "A read-only token must not create notes.",
				category: "account",
			},
			4,
		);
		expect(blockedCreate.result?.isError).toBe(true);
		expect(blockedCreate.result?.content?.[0]?.text).toContain("notes:write");

		const blockedDelete = await callTool("delete_note", { id: note.id }, 5);
		expect(blockedDelete.result?.isError).toBe(true);
		expect(blockedDelete.result?.content?.[0]?.text).toContain("notes:write");

		const stillThere = await callTool("get_note", { id: note.id }, 6);
		expect(stillThere.result?.isError).not.toBe(true);
		expect(stillThere.result?.structuredContent?.note?.id).toBe(note.id);
	} finally {
		authToken = originalToken;
	}

	await callTool("delete_note", { id: note.id }, 7);
});

it("requires scopes for note tools and resources when the token has no scopes", async () => {
	const created = await callTool(
		"create_note",
		{
			title: "No-scope token test note",
			content: "Created before switching to a token with no scopes.",
			category: "account",
		},
		1,
	);
	const note = created.result?.structuredContent?.note;
	if (!note) {
		throw new Error("create_note did not return a note");
	}

	const noScopeToken = await mintToken({ scope: undefined });
	const originalToken = authToken;
	try {
		authToken = noScopeToken;

		for (const call of [
			() => callTool("list_notes", { limit: 10 }, 2),
			() => callTool("get_note", { id: note.id }, 3),
		]) {
			const response = await call();
			expect(response.result?.isError).toBe(true);
			expect(response.result?.content?.[0]?.text).toContain("notes:read");
		}

		for (const call of [
			() =>
				callTool(
					"create_note",
					{
						title: "Should not be saved",
						content: "A token with no scopes must not create notes.",
						category: "account",
					},
					4,
				),
			() => callTool("delete_note", { id: note.id }, 5),
		]) {
			const response = await call();
			expect(response.result?.isError).toBe(true);
			expect(response.result?.content?.[0]?.text).toContain("notes:write");
		}

		const listedResources = await callMethod<{ resources: ResourceSummary[] }>(
			"resources/list",
			{},
			6,
		);
		expect(listedResources.result).toBeUndefined();
		expect(listedResources.error?.message).toContain("notes:read");

		const readResource = await callMethod<ReadResourceResult>(
			"resources/read",
			{ uri: `note://${note.id}` },
			7,
			`note://${note.id}`,
		);
		expect(readResource.result).toBeUndefined();
		expect(readResource.error?.message).toContain("notes:read");
	} finally {
		authToken = originalToken;
	}

	await callTool("delete_note", { id: note.id }, 8);
});

it("never exposes company or user IDs as tool inputs", async () => {
	const listed = await callMethod<{
		tools: { name: string; inputSchema?: { properties?: Record<string, unknown> } }[];
	}>("tools/list", {}, 1);
	expect(listed.error).toBeUndefined();
	const tools = listed.result?.tools ?? [];
	expect(tools.length).toBeGreaterThan(0);

	const forbidden = [
		"orgId",
		"org_id",
		"userId",
		"user_id",
		"companyId",
		"company_id",
		"tenantId",
		"tenant_id",
	];
	for (const tool of tools) {
		const properties = Object.keys(tool.inputSchema?.properties ?? {});
		for (const key of forbidden) {
			expect(properties, `${tool.name} must not accept ${key}`).not.toContain(key);
		}
	}
});
