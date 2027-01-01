export const ALLOWED_HTTPS_REDIRECT_URIS = [
	"https://claude.ai/api/mcp/auth_callback",
	"https://claude.com/api/mcp/auth_callback",
	"https://chatgpt.com/connector_platform_oauth_redirect",
] as const;

const ALLOWED_HTTPS_REDIRECT_URI_SET = new Set<string>(ALLOWED_HTTPS_REDIRECT_URIS);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type OAuthApplicationType = "web" | "native";

function isExactLoopbackHttpRedirectUri(uri: string): boolean {
	if (/[\s\u0000-\u001f\u007f]/.test(uri)) return false;
	// Check the raw authority, not URL's normalized hostname, so forms such as
	// http://2130706433/ or http://127.000.000.001/ cannot stand in for 127.0.0.1.
	const authority = /^http:\/\/([^/?#]*)/i.exec(uri)?.[1];
	if (authority === undefined || authority === "" || /[@\\]/.test(authority)) return false;
	let hostname: string;
	let portPart: string;
	if (authority.startsWith("[")) {
		const closingBracket = authority.indexOf("]");
		if (closingBracket < 0) return false;
		hostname = authority.slice(0, closingBracket + 1);
		portPart = authority.slice(closingBracket + 1);
	} else {
		const colon = authority.indexOf(":");
		hostname = colon < 0 ? authority : authority.slice(0, colon);
		portPart = colon < 0 ? "" : authority.slice(colon);
	}
	if (!LOOPBACK_HOSTNAMES.has(hostname.toLowerCase())) return false;
	return portPart === "" || /^:\d+$/.test(portPart);
}

export function isAllowedHttpsRedirectUri(uri: string): boolean {
	return ALLOWED_HTTPS_REDIRECT_URI_SET.has(uri);
}

// Native clients may use a loopback HTTP callback on an exact loopback host.
// The port is intentionally not part of the rule: Better Auth allows RFC 8252
// clients to vary it at authorization time within the registered host and path.
export function isAllowedLoopbackRedirectUri(uri: string): boolean {
	if (!isExactLoopbackHttpRedirectUri(uri) || uri.includes("#")) return false;
	let url: URL;
	try {
		url = new URL(uri);
	} catch {
		return false;
	}
	return (
		url.protocol === "http:" &&
		url.username === "" &&
		url.password === "" &&
		LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase())
	);
}

export function isAllowedRedirectUriForApplicationType(
	uri: string,
	applicationType: OAuthApplicationType,
): boolean {
	if (isAllowedHttpsRedirectUri(uri)) return true;
	return applicationType === "native" && isAllowedLoopbackRedirectUri(uri);
}

export function hasAllowedRedirectUris(
	applicationType: OAuthApplicationType,
	redirectUris: readonly string[],
	postLogoutRedirectUris: readonly string[],
): boolean {
	return (
		redirectUris.every((uri) => isAllowedRedirectUriForApplicationType(uri, applicationType)) &&
		postLogoutRedirectUris.every((uri) =>
			isAllowedRedirectUriForApplicationType(uri, applicationType),
		)
	);
}

function wouldInferNative(uri: string): boolean {
	try {
		const url = new URL(uri);
		if (url.protocol !== "http:" && url.protocol !== "https:") return true;
		return url.protocol === "http:" && isExactLoopbackHttpRedirectUri(uri);
	} catch {
		return false;
	}
}

// Matches Better Auth's "infer" option for dynamic registration: a loopback
// HTTP or non-HTTP redirect makes an omitted application_type native. Managed
// client creation defaults to web, as the library does.
export function resolveRegistrationApplicationType(
	requested: OAuthApplicationType | undefined,
	redirectUris: readonly string[],
	mode: "dynamic" | "managed",
): OAuthApplicationType {
	if (requested !== undefined) return requested;
	if (mode === "dynamic" && redirectUris.some(wouldInferNative)) return "native";
	return "web";
}

// Authorization matching is exact for registered URIs (with the library's
// native loopback port flexibility). This shape check prevents a pre-existing
// bad client row or CIMD metadata from redirecting anywhere outside the policy.
export function isAllowedAuthorizationRedirectUri(uri: string): boolean {
	return isAllowedHttpsRedirectUri(uri) || isAllowedLoopbackRedirectUri(uri);
}
