// Fetch transport for Client ID Metadata Documents and the metadata resources
// they reference. Better Auth requires the transport to refuse redirects so a
// document cannot point at another origin. A 304 is not a redirect: the CIMD
// plugin sends If-None-Match to revalidate its cached copy, so let it through.
export async function fetchClientMetadataResource(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const response = await fetch(input, { ...init, redirect: "manual" });
	const isRedirect = response.status >= 300 && response.status < 400 && response.status !== 304;
	if (isRedirect || response.redirected) {
		await response.body?.cancel();
		throw new Error(`Refused redirect (HTTP ${response.status}) while fetching client metadata`);
	}
	return response;
}
