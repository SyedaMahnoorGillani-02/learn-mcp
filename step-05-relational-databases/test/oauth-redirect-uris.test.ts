import { describe, expect, it } from "vite-plus/test";
import {
	ALLOWED_HTTPS_REDIRECT_URIS,
	hasAllowedRedirectUris,
	isAllowedAuthorizationRedirectUri,
	isAllowedHttpsRedirectUri,
	isAllowedLoopbackRedirectUri,
	resolveRegistrationApplicationType,
} from "../src/oauth-redirect-uris.ts";

describe("allowed HTTPS redirect URIs", () => {
	it("allows exactly the approved hosted callbacks", () => {
		for (const uri of ALLOWED_HTTPS_REDIRECT_URIS) {
			expect(isAllowedHttpsRedirectUri(uri), uri).toBe(true);
			expect(isAllowedAuthorizationRedirectUri(uri), uri).toBe(true);
		}
	});

	it("rejects hosts, paths, ports, queries, fragments and credentials outside the allowlist", () => {
		const rejected = [
			"https://evil.example/callback",
			"https://claude.ai.evil.example/api/mcp/auth_callback",
			"https://sub.claude.ai/api/mcp/auth_callback",
			"https://claude.ai/api/mcp/auth_callback/",
			"https://claude.ai/api/mcp/auth_callback?x=1",
			"https://claude.ai/api/mcp/auth_callback#fragment",
			"https://user:pass@claude.ai/api/mcp/auth_callback",
			"https://claude.ai:443/api/mcp/auth_callback",
			"http://claude.ai/api/mcp/auth_callback",
			"https://chatgpt.com/oauth/callback",
			"https://claude.com/api/mcp/other_callback",
		];
		for (const uri of rejected) {
			expect(isAllowedHttpsRedirectUri(uri), uri).toBe(false);
			expect(isAllowedAuthorizationRedirectUri(uri), uri).toBe(false);
		}
	});
});

describe("native loopback redirect URIs", () => {
	it("allows HTTP loopback callbacks on the exact loopback hosts", () => {
		const allowed = [
			"http://localhost:6274/oauth/callback",
			"http://127.0.0.1:3334/callback",
			"http://[::1]:51234/callback",
			"http://localhost/callback",
			"http://localhost:6274/",
		];
		for (const uri of allowed) {
			expect(isAllowedLoopbackRedirectUri(uri), uri).toBe(true);
			expect(isAllowedAuthorizationRedirectUri(uri), uri).toBe(true);
		}
	});

	it("rejects non-exact hosts, HTTPS loopback, credentials and fragments", () => {
		const rejected = [
			"http://localhost.evil/callback",
			"http://sub.localhost/callback",
			"http://localhost./callback",
			"http://127.0.0.2/callback",
			"http://[::2]/callback",
			"https://localhost:6274/callback",
			"http://evil.example/callback",
			"http://localhost:6274/callback#fragment",
			"http://user:pass@localhost:6274/callback",
			"http://localhost@evil.example/callback",
			"http://2130706433/callback",
			"http://0x7f000001/callback",
			"http://0177.0.0.1/callback",
			"http://127.000.000.001/callback",
			"http://[0:0:0:0:0:0:0:1]/callback",
			"http://[::ffff:127.0.0.1]/callback",
			"http://localhost:/callback",
			"http://localhost\\@evil.example/callback",
			"http://localhost/callback with space",
			"myapp://localhost/callback",
		];
		for (const uri of rejected) {
			expect(isAllowedLoopbackRedirectUri(uri), uri).toBe(false);
			expect(isAllowedAuthorizationRedirectUri(uri), uri).toBe(false);
		}
	});
});

describe("application-type policy", () => {
	it("allows loopback only for native clients and applies the same rule to logout URIs", () => {
		const loopback = "http://localhost:6274/oauth/callback";
		expect(hasAllowedRedirectUris("web", [loopback], [])).toBe(false);
		expect(hasAllowedRedirectUris("native", [loopback], [loopback])).toBe(true);
		expect(
			hasAllowedRedirectUris("native", [ALLOWED_HTTPS_REDIRECT_URIS[0], loopback], []),
		).toBe(true);
	});

	it("rejects a mixed list containing one disallowed URI", () => {
		expect(
			hasAllowedRedirectUris(
				"web",
				[ALLOWED_HTTPS_REDIRECT_URIS[0], "https://evil.example/callback"],
				[],
			),
		).toBe(false);
		expect(
			hasAllowedRedirectUris(
				"native",
				[ALLOWED_HTTPS_REDIRECT_URIS[0]],
				["https://evil.example/logout"],
			),
		).toBe(false);
	});

	it("infers native only for dynamic registrations with a loopback or non-HTTP URI", () => {
		expect(resolveRegistrationApplicationType(undefined, [], "dynamic")).toBe("web");
		expect(
			resolveRegistrationApplicationType(
				undefined,
				["http://localhost:6274/oauth/callback"],
				"dynamic",
			),
		).toBe("native");
		expect(
			resolveRegistrationApplicationType(undefined, ["myapp://callback"], "dynamic"),
		).toBe("native");
		expect(
			resolveRegistrationApplicationType(undefined, ["https://evil.example/callback"], "dynamic"),
		).toBe("web");
		// Alternate numeric loopback spellings must not trigger inference either.
		expect(
			resolveRegistrationApplicationType(undefined, ["http://2130706433/callback"], "dynamic"),
		).toBe("web");
		expect(
			resolveRegistrationApplicationType("web", ["http://localhost:6274/callback"], "dynamic"),
		).toBe("web");
		expect(
			resolveRegistrationApplicationType(
				undefined,
				["http://localhost:6274/callback"],
				"managed",
			),
		).toBe("web");
	});
});
