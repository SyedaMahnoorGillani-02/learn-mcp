import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
	CLIENT_METADATA_FETCH_TIMEOUT_MS,
	MAX_CLIENT_METADATA_RESPONSE_BYTES,
	fetchClientMetadataResource,
} from "../src/oauth-network.ts";

const CLIENT_URL = "https://client.example.com/oauth-client.json";

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("redirect handling", () => {
	for (const status of [301, 302, 303, 307, 308]) {
		it(`refuses HTTP ${status} redirects`, async () => {
			const fetchSpy = vi.fn(
				async (_input: RequestInfo | URL, _init?: RequestInit) =>
					new Response(null, {
						status,
						headers: { location: "https://elsewhere.example/metadata.json" },
					}),
			);
			vi.stubGlobal("fetch", fetchSpy);

			await expect(
				fetchClientMetadataResource(CLIENT_URL, { redirect: "follow" }),
			).rejects.toThrow(`Refused redirect (HTTP ${status}) while fetching client metadata`);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual" });
		});
	}

	it("allows HTTP 304 Not Modified through", async () => {
		const fetchSpy = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				new Response(null, {
					status: 304,
					headers: { etag: '"v1"', "content-type": "application/json" },
				}),
		);
		vi.stubGlobal("fetch", fetchSpy);

		const response = await fetchClientMetadataResource(CLIENT_URL, {
			headers: { "If-None-Match": '"v1"' },
		});

		expect(response.status).toBe(304);
		expect(response.headers.get("etag")).toBe('"v1"');
		expect(await response.text()).toBe("");
		expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual" });
	});
});

describe("URL and method guards", () => {
	it("rejects unsafe client metadata URLs before fetching", async () => {
		const fetchSpy = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", fetchSpy);

		const cases: [string, RegExp][] = [
			["not a url", /absolute URL/],
			["http://client.example.com/doc.json", /HTTPS/],
			["https://user:pass@client.example.com/doc.json", /credentials/],
			["https://client.example.com/doc.json#fragment", /fragment/],
			["https://localhost/doc.json", /public-routable/],
			["https://sub.localhost/doc.json", /public-routable/],
			["https://127.0.0.1/doc.json", /public-routable/],
			["https://169.254.169.254/latest/meta-data/", /public-routable/],
			["https://[::1]/doc.json", /public-routable/],
			["https://metadata.google.internal/computeMetadata/v1/", /public-routable/],
		];

		for (const [url, pattern] of cases) {
			await expect(fetchClientMetadataResource(url), url).rejects.toThrow(pattern);
		}
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("fetches a public HTTPS URL with redirects disabled", async () => {
		const fetchSpy = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				new Response('{"client_id":"https://client.example.com/oauth-client.json"}', {
					status: 200,
					headers: { "content-type": "application/json" },
				}),
		);
		vi.stubGlobal("fetch", fetchSpy);

		const response = await fetchClientMetadataResource(new URL(CLIENT_URL));

		expect(response.status).toBe(200);
		expect(await response.text()).toContain("client_id");
		expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({
			method: "GET",
			redirect: "manual",
		});
	});

	it("rejects methods other than GET and HEAD", async () => {
		const fetchSpy = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", fetchSpy);

		await expect(
			fetchClientMetadataResource(CLIENT_URL, { method: "POST" }),
		).rejects.toThrow(/GET and HEAD/);
		await expect(
			fetchClientMetadataResource(new Request(CLIENT_URL, { method: "POST" })),
		).rejects.toThrow(/GET and HEAD/);
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});

describe("size and timeout guards", () => {
	it("rejects a declared Content-Length over the limit without reading the body", async () => {
		let pulled = false;
		const stream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					pulled = true;
					controller.enqueue(new Uint8Array([1]));
					controller.close();
				},
			},
			new CountQueuingStrategy({ highWaterMark: 0 }),
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(stream, {
						status: 200,
						headers: {
							"content-type": "application/json",
							"content-length": String(MAX_CLIENT_METADATA_RESPONSE_BYTES + 1),
						},
					}),
			),
		);

		await expect(fetchClientMetadataResource(CLIENT_URL)).rejects.toThrow(
			`Client metadata response exceeds ${MAX_CLIENT_METADATA_RESPONSE_BYTES} bytes`,
		);
		expect(pulled).toBe(false);
	});

	it("rejects a streamed body over the limit without Content-Length", async () => {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(MAX_CLIENT_METADATA_RESPONSE_BYTES));
				controller.enqueue(new Uint8Array([1]));
				controller.close();
			},
		});
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(stream, {
						status: 200,
						headers: { "content-type": "application/json" },
					}),
			),
		);

		await expect(fetchClientMetadataResource(CLIENT_URL)).rejects.toThrow(
			`Client metadata response exceeds ${MAX_CLIENT_METADATA_RESPONSE_BYTES} bytes`,
		);
	});

	it("accepts a body exactly at the size limit", async () => {
		const body = new Uint8Array(MAX_CLIENT_METADATA_RESPONSE_BYTES);
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(body, {
						status: 200,
						headers: { "content-type": "application/json" },
					}),
			),
		);

		const response = await fetchClientMetadataResource(CLIENT_URL);

		expect(response.status).toBe(200);
		expect((await response.arrayBuffer()).byteLength).toBe(MAX_CLIENT_METADATA_RESPONSE_BYTES);
	});

	it("times out a hung fetch after five seconds", async () => {
		vi.useFakeTimers();
		const fetchSpy = vi.fn(
			(_input: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(() => {}),
		);
		vi.stubGlobal("fetch", fetchSpy);

		const pending = fetchClientMetadataResource(CLIENT_URL);
		const assertion = expect(pending).rejects.toThrow(
			`Timed out after ${CLIENT_METADATA_FETCH_TIMEOUT_MS}ms`,
		);
		await vi.advanceTimersByTimeAsync(CLIENT_METADATA_FETCH_TIMEOUT_MS);
		await assertion;

		expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
	});

	it("times out a stalled body read", async () => {
		vi.useFakeTimers();
		const stream = new ReadableStream<Uint8Array>({ start() {} });
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(stream, {
						status: 200,
						headers: { "content-type": "application/json" },
					}),
			),
		);

		const pending = fetchClientMetadataResource(CLIENT_URL);
		const assertion = expect(pending).rejects.toThrow(
			`Timed out after ${CLIENT_METADATA_FETCH_TIMEOUT_MS}ms`,
		);
		await vi.advanceTimersByTimeAsync(CLIENT_METADATA_FETCH_TIMEOUT_MS);
		await assertion;
	});

	it("propagates a caller abort", async () => {
		const controller = new AbortController();
		vi.stubGlobal(
			"fetch",
			vi.fn(
				(_input: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(() => {}),
			),
		);

		const pending = fetchClientMetadataResource(CLIENT_URL, { signal: controller.signal });
		const assertion = expect(pending).rejects.toThrow(/aborted/);
		controller.abort();
		await assertion;
	});
});
