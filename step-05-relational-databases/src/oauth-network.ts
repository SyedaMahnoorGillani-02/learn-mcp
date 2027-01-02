import { isPublicRoutableHost } from "@better-auth/core/utils/host";

export const CLIENT_METADATA_FETCH_TIMEOUT_MS = 5_000;
export const MAX_CLIENT_METADATA_RESPONSE_BYTES = 64 * 1024;

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

function assertClientMetadataUrl(input: RequestInfo | URL): void {
	const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error("Client metadata URL must be an absolute URL");
	}
	if (url.protocol !== "https:") {
		throw new Error("Client metadata URL must use HTTPS");
	}
	if (url.username || url.password) {
		throw new Error("Client metadata URL must not contain credentials");
	}
	if (url.hash) {
		throw new Error("Client metadata URL must not contain a fragment");
	}
	// These guards check the hostname only. They do not protect against a public
	// hostname that resolves to a private IP, because Workers fetch has no DNS
	// resolution hook to inspect or pin the chosen address.
	if (!isPublicRoutableHost(url.hostname)) {
		throw new Error(`Client metadata host ${url.hostname} is not a public-routable host`);
	}
}

function clientMetadataMethod(input: RequestInfo | URL, init?: RequestInit): string {
	const requested = init?.method ?? (input instanceof Request ? input.method : "GET");
	const method = requested.toUpperCase();
	if (method !== "GET" && method !== "HEAD") {
		throw new Error(`Client metadata fetch supports only GET and HEAD (got ${method})`);
	}
	return method;
}

// Fetch transport for Client ID Metadata Documents and the metadata resources
// they reference. Better Auth requires the transport to refuse redirects so a
// document cannot point at another origin. A 304 is not a redirect: the CIMD
// plugin sends If-None-Match to revalidate its cached copy, so let it through.
export async function fetchClientMetadataResource(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	assertClientMetadataUrl(input);
	const method = clientMetadataMethod(input, init);

	const controller = new AbortController();
	let didTimeOut = false;
	let rejectAborted!: (error: Error) => void;
	const aborted = new Promise<never>((_resolve, reject) => {
		rejectAborted = reject;
	});
	// The abort promise can reject after a race already settled.
	aborted.catch(() => {});

	const onControllerAbort = () => {
		const message = didTimeOut
			? `Timed out after ${CLIENT_METADATA_FETCH_TIMEOUT_MS}ms while fetching client metadata`
			: "Client metadata fetch was aborted";
		rejectAborted(new Error(message));
	};
	controller.signal.addEventListener("abort", onControllerAbort, { once: true });

	const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
	const onCallerAbort = () => controller.abort(callerSignal?.reason);
	if (callerSignal) {
		if (callerSignal.aborted) {
			controller.abort(callerSignal.reason);
		} else {
			callerSignal.addEventListener("abort", onCallerAbort, { once: true });
		}
	}

	const timeout = setTimeout(() => {
		didTimeOut = true;
		controller.abort();
	}, CLIENT_METADATA_FETCH_TIMEOUT_MS);

	try {
		const response = await Promise.race([
			fetch(input, {
				...init,
				method,
				redirect: "manual",
				signal: controller.signal,
			}),
			aborted,
		]);

		const isRedirect =
			response.status >= 300 && response.status < 400 && response.status !== 304;
		if (isRedirect || response.redirected) {
			await response.body?.cancel();
			throw new Error(
				`Refused redirect (HTTP ${response.status}) while fetching client metadata`,
			);
		}

		const contentLength = response.headers.get("content-length");
		if (contentLength !== null) {
			const trimmed = contentLength.trim();
			const declaredBytes = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
			if (
				Number.isFinite(declaredBytes) &&
				declaredBytes > MAX_CLIENT_METADATA_RESPONSE_BYTES
			) {
				await response.body?.cancel();
				throw new Error(
					`Client metadata response exceeds ${MAX_CLIENT_METADATA_RESPONSE_BYTES} bytes`,
				);
			}
		}

		const hasBody =
			method !== "HEAD" && !NULL_BODY_STATUSES.has(response.status) && response.body !== null;
		const chunks: Uint8Array[] = [];
		let totalBytes = 0;
		if (hasBody) {
			const reader = response.body!.getReader();
			try {
				while (true) {
					const { done, value } = await Promise.race([reader.read(), aborted]);
					if (done) break;
					totalBytes += value.byteLength;
					if (totalBytes > MAX_CLIENT_METADATA_RESPONSE_BYTES) {
						await reader.cancel();
						throw new Error(
							`Client metadata response exceeds ${MAX_CLIENT_METADATA_RESPONSE_BYTES} bytes`,
						);
					}
					chunks.push(value);
				}
			} catch (error) {
				await reader.cancel().catch(() => {});
				throw error;
			} finally {
				reader.releaseLock();
			}
		}

		let body: Uint8Array | null = null;
		if (hasBody) {
			body = new Uint8Array(totalBytes);
			let offset = 0;
			for (const chunk of chunks) {
				body.set(chunk, offset);
				offset += chunk.byteLength;
			}
		}

		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	} finally {
		clearTimeout(timeout);
		callerSignal?.removeEventListener("abort", onCallerAbort);
		controller.signal.removeEventListener("abort", onControllerAbort);
	}
}
