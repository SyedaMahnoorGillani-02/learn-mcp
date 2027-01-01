export const PRODUCTION_PUBLIC_ORIGIN =
	"https://learn-mcp-step-04.stockroom-fde-26.workers.dev";
export const DEVELOPMENT_PUBLIC_ORIGIN = "http://localhost:8787";
export const TEST_PUBLIC_ORIGIN = "https://example.com";

// Only the development build gets localhost. Production and any unknown mode
// fail over to the deployed origin, so a localhost value cannot reach production.
export function publicOriginForMode(mode: string | undefined): string {
	if (mode === "development") {
		return DEVELOPMENT_PUBLIC_ORIGIN;
	}
	if (mode === "test") {
		return TEST_PUBLIC_ORIGIN;
	}
	return PRODUCTION_PUBLIC_ORIGIN;
}

function isLoopbackHost(hostname: string): boolean {
	const normalized = hostname.toLowerCase();
	return (
		normalized === "localhost" ||
		normalized === "127.0.0.1" ||
		normalized === "[::1]" ||
		normalized === "::1"
	);
}

// Parse the trusted PUBLIC_ORIGIN binding into a normalized origin. Fail closed
// rather than falling back to the request URL or Host header.
export function parseCanonicalOrigin(value: string | undefined): string {
	if (typeof value !== "string" || value.trim() === "") {
		throw new Error("PUBLIC_ORIGIN must be configured");
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error("PUBLIC_ORIGIN must be an absolute URL");
	}
	if (url.username !== "" || url.password !== "") {
		throw new Error("PUBLIC_ORIGIN must not contain credentials");
	}
	if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
		throw new Error("PUBLIC_ORIGIN must contain only an origin");
	}
	if (url.protocol === "http:") {
		if (!isLoopbackHost(url.hostname)) {
			throw new Error("PUBLIC_ORIGIN must use HTTPS except for loopback development");
		}
	} else if (url.protocol !== "https:") {
		throw new Error("PUBLIC_ORIGIN must use HTTP or HTTPS");
	}
	return url.origin;
}

function hostHeaderMatches(hostHeader: string, canonical: URL): boolean {
	try {
		const fromHeader = new URL(`${canonical.protocol}//${hostHeader}`);
		return fromHeader.host === canonical.host;
	} catch {
		return false;
	}
}

// The Worker must only serve requests addressed to the canonical origin, even
// if a proxy or client supplies a different Host header.
export function isCanonicalRequest(request: Request, canonicalOrigin: string): boolean {
	let requestUrl: URL;
	let canonical: URL;
	try {
		requestUrl = new URL(request.url);
		canonical = new URL(canonicalOrigin);
	} catch {
		return false;
	}
	if (requestUrl.origin !== canonical.origin) {
		return false;
	}
	const hostHeader = request.headers.get("host");
	if (hostHeader !== null && !hostHeaderMatches(hostHeader, canonical)) {
		return false;
	}
	return true;
}
