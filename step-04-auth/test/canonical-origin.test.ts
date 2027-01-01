import { describe, expect, it } from "vite-plus/test";
import {
	DEVELOPMENT_PUBLIC_ORIGIN,
	PRODUCTION_PUBLIC_ORIGIN,
	TEST_PUBLIC_ORIGIN,
	isCanonicalRequest,
	parseCanonicalOrigin,
	publicOriginForMode,
} from "../src/canonical-origin.ts";

describe("publicOriginForMode", () => {
	it("uses the production origin except for explicit development and test modes", () => {
		expect(PRODUCTION_PUBLIC_ORIGIN).toBe(
			"https://learn-mcp-step-04.stockroom-fde-26.workers.dev",
		);
		expect(publicOriginForMode("production")).toBe(PRODUCTION_PUBLIC_ORIGIN);
		expect(publicOriginForMode(undefined)).toBe(PRODUCTION_PUBLIC_ORIGIN);
		expect(publicOriginForMode("staging")).toBe(PRODUCTION_PUBLIC_ORIGIN);
		expect(publicOriginForMode("development")).toBe(DEVELOPMENT_PUBLIC_ORIGIN);
		expect(publicOriginForMode("development")).toBe("http://localhost:8787");
		expect(publicOriginForMode("test")).toBe(TEST_PUBLIC_ORIGIN);
		expect(publicOriginForMode("test")).toBe("https://example.com");
	});
});

describe("parseCanonicalOrigin", () => {
	it("accepts the production and local development origins", () => {
		expect(parseCanonicalOrigin(PRODUCTION_PUBLIC_ORIGIN)).toBe(PRODUCTION_PUBLIC_ORIGIN);
		expect(parseCanonicalOrigin(DEVELOPMENT_PUBLIC_ORIGIN)).toBe("http://localhost:8787");
		expect(parseCanonicalOrigin("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
		expect(parseCanonicalOrigin("http://[::1]:8787")).toBe("http://[::1]:8787");
	});

	it("rejects missing, malformed, insecure public, and non-origin URLs", () => {
		for (const value of [
			undefined,
			"",
			"   ",
			"not-a-url",
			"/relative",
			"http://example.com",
			"ftp://example.com",
			"https://user:pass@example.com",
			"https://example.com/path",
			"https://example.com/?query=1",
			"https://example.com/#fragment",
		]) {
			expect(() => parseCanonicalOrigin(value), String(value)).toThrow();
		}
	});
});

describe("isCanonicalRequest", () => {
	it("accepts a matching URL origin and Host header", () => {
		expect(isCanonicalRequest(new Request("https://example.com/mcp"), "https://example.com")).toBe(
			true,
		);
		const matchingHost = new Request("https://example.com/mcp", {
			headers: { Host: "EXAMPLE.com:443" },
		});
		expect(isCanonicalRequest(matchingHost, "https://example.com")).toBe(true);
	});

	it("rejects a different URL origin or Host header", () => {
		expect(
			isCanonicalRequest(new Request("https://evil.example/mcp"), "https://example.com"),
		).toBe(false);
		expect(
			isCanonicalRequest(new Request("http://example.com/mcp"), "https://example.com"),
		).toBe(false);
		expect(
			isCanonicalRequest(new Request("https://example.com:8443/mcp"), "https://example.com"),
		).toBe(false);
		const forgedHost = new Request("https://example.com/mcp", {
			headers: { Host: "evil.example" },
		});
		expect(isCanonicalRequest(forgedHost, "https://example.com")).toBe(false);
	});
});
