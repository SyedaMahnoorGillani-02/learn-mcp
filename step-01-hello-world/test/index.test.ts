import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

const PROTOCOL_VERSION = "2026-07-28";

type ToolCallResponse = {
	jsonrpc: "2.0";
	id: number;
	result?: {
		structuredContent?: { greeting?: string };
	};
	error?: { code: number; message: string };
};

it("keeps each greeting separate across 20 concurrent tools/call requests", async () => {
	const names = Array.from({ length: 20 }, (_, index) => `User ${index + 1}`);

	const greetings = await Promise.all(
		names.map(async (name, index) => {
			const response = await exports.default.fetch(
				new Request("https://example.com/mcp", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Accept: "application/json, text/event-stream",
						"MCP-Protocol-Version": PROTOCOL_VERSION,
						"Mcp-Method": "tools/call",
						"Mcp-Name": "greet",
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: index + 1,
						method: "tools/call",
						params: {
							name: "greet",
							arguments: { name },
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

			const body = (await response.json()) as ToolCallResponse;
			expect(body.error).toBeUndefined();
			expect(body.result?.structuredContent?.greeting).toBe(`Hello, ${name}!`);

			return body.result?.structuredContent?.greeting;
		}),
	);

	expect(greetings).toEqual(names.map((name) => `Hello, ${name}!`));
});
