import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { APIError } from "better-auth/api";
import { createAuth } from "./auth.ts";
import { companyPage, consentPage, loginPage } from "./auth-pages.ts";
import { isCanonicalRequest, parseCanonicalOrigin } from "./canonical-origin.ts";
import { identityFromAuthInfo, parseTokenScopes, resolveRequestIdentity } from "./membership.ts";
import { createServer } from "./server.ts";

const CHALLENGE_SCOPES = ["notes:read", "notes:write"] as const;

// Tools publish resource changes through the handler's notify controls, so open
// subscriptions/listen streams on this handler hear about creates and deletes.
const handler = createMcpHandler(
	(ctx) =>
		createServer({
			identity: identityFromAuthInfo(ctx.authInfo),
			notifyResourcesChanged: () => handler.notify.resourcesChanged(),
		}),
	{ route: "/mcp" },
);

function unauthorizedChallenge(
	resource: string,
	description: string,
	request: Request,
): Response {
	const error = new APIError("UNAUTHORIZED", {
		message: description,
		error: "invalid_token",
		error_description: description,
	});
	const challenge = createResourceServerChallenge(error, resource, {
		challengeScopes: CHALLENGE_SCOPES,
		request,
	});
	if (!challenge) {
		throw error;
	}
	const headers = new Headers(challenge.headers);
	headers.set("Content-Type", "application/json");
	return new Response(
		JSON.stringify({
			jsonrpc: "2.0",
			error: { code: -32000, message: description },
			id: null,
		}),
		{ status: challenge.statusCode, headers },
	);
}

function toAuthInfo(
	request: Request,
	claims: Record<string, unknown>,
	identity: { userId: string; orgId: string; role: string },
	resource: string,
): AuthInfo {
	const authorization = request.headers.get("authorization") ?? "";
	const token = authorization.replace(/^(?:Bearer|DPoP)\s+/i, "").trim();
	const clientId =
		typeof claims.azp === "string"
			? claims.azp
			: typeof claims.client_id === "string"
				? claims.client_id
				: "";
	const scopes = parseTokenScopes(claims.scope);
	return {
		token,
		clientId,
		scopes,
		expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
		resource: new URL(resource),
		extra: {
			userId: identity.userId,
			orgId: identity.orgId,
			role: identity.role,
		},
	};
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const runtimeEnv = env as Env & {
			BETTER_AUTH_SECRET: string;
			PUBLIC_ORIGIN: string;
		};
		const canonicalOrigin = parseCanonicalOrigin(runtimeEnv.PUBLIC_ORIGIN);
		if (!isCanonicalRequest(request, canonicalOrigin)) {
			return new Response("Misdirected Request", {
				status: 421,
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
					"Cache-Control": "no-store",
				},
			});
		}

		const url = new URL(request.url);

		if (url.pathname === "/login") return loginPage();
		if (url.pathname === "/company") return companyPage();
		if (url.pathname === "/consent") return consentPage();

		// Better Auth serves its API under /api/auth and, through plugin
		// onRequest hooks, the OAuth discovery metadata under /.well-known.
		if (
			(url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) ||
			url.pathname.startsWith("/.well-known/")
		) {
			return createAuth(runtimeEnv, canonicalOrigin).handler(request);
		}

		if (url.pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}

		const resource = `${canonicalOrigin}/mcp`;
		const auth = createAuth(runtimeEnv, canonicalOrigin);
		const protect = requireMcpAuth(
			auth,
			async (mcpRequest, claims) => {
				// The company comes only from the verified token's org_id claim.
				// The role is read from membership on every request, so changes
				// take effect immediately instead of waiting for a new token.
				const identity = await resolveRequestIdentity(env.AUTH_DB, claims);
				if (identity === null) {
					return unauthorizedChallenge(
						resource,
						"The access token is not valid for a current company membership. Connect again.",
						mcpRequest,
					);
				}
				const authInfo = toAuthInfo(
					mcpRequest,
					claims as Record<string, unknown>,
					identity,
					resource,
				);
				return handler.fetch(mcpRequest, { authInfo });
			},
			{
				resource,
				issuer: canonicalOrigin,
				challengeScopes: CHALLENGE_SCOPES,
			},
		);
		return protect(request);
	},
} satisfies ExportedHandler<Env>;
