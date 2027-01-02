import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { requireAuthSecret } from "./auth-secret.ts";
import { findMembership, listMemberships } from "./membership.ts";
import { fetchClientMetadataResource } from "./oauth-network.ts";
import {
	hasAllowedRedirectUris,
	isAllowedAuthorizationRedirectUri,
	resolveRegistrationApplicationType,
	type OAuthApplicationType,
} from "./oauth-redirect-uris.ts";

export type AuthEnvironment = {
	// Optional only so the Better Auth CLI can load this config in Node to
	// generate the schema; the Worker always passes its D1 binding.
	AUTH_DB?: D1Database;
	BETTER_AUTH_SECRET: string;
};

function requireAuthDb(env: AuthEnvironment): D1Database {
	if (!env.AUTH_DB) {
		throw new Error("AUTH_DB binding is required to manage company memberships");
	}
	return env.AUTH_DB;
}

function chooseCompanyError(): APIError {
	const message = "Choose a company before connecting.";
	return new APIError("BAD_REQUEST", {
		message,
		error: "invalid_request",
		error_description: message,
	});
}

// A user with several companies picks one on /company before consent. A user
// with one company can continue straight to consent with that company.
export async function needsCompanySelection(
	db: D1Database,
	userId: string,
	activeOrganizationId: string | null,
): Promise<boolean> {
	if (
		activeOrganizationId !== null &&
		(await findMembership(db, userId, activeOrganizationId)) !== null
	) {
		return false;
	}
	const memberships = await listMemberships(db, userId);
	return memberships.length !== 1;
}

export async function resolveCompanyId(
	db: D1Database,
	userId: string,
	activeOrganizationId: string | null,
): Promise<string> {
	if (
		activeOrganizationId !== null &&
		(await findMembership(db, userId, activeOrganizationId)) !== null
	) {
		return activeOrganizationId;
	}
	const memberships = await listMemberships(db, userId);
	if (memberships.length === 1) {
		return memberships[0]!.organizationId;
	}
	throw chooseCompanyError();
}

// The consent reference is copied into the access token's org_id claim. Check
// membership again at token issue time so a removed member cannot get one.
export async function resolveTokenCompanyId(
	db: D1Database,
	userId: string,
	referenceId: string | undefined,
): Promise<string> {
	if (!referenceId) {
		throw chooseCompanyError();
	}
	const membership = await findMembership(db, userId, referenceId);
	if (membership === null) {
		throw chooseCompanyError();
	}
	return membership.organizationId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRedirectUriField(
	body: Record<string, unknown>,
	key: string,
): { present: boolean; valid: boolean; value?: string[] } {
	if (!(key in body) || body[key] === undefined) return { present: false, valid: true };
	const value = body[key];
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
		return { present: true, valid: false };
	}
	return { present: true, valid: true, value };
}

function parseApplicationTypeField(
	body: Record<string, unknown>,
): { present: boolean; valid: boolean; value?: OAuthApplicationType } {
	if (!("application_type" in body) || body.application_type === undefined) {
		return { present: false, valid: true };
	}
	const value = body.application_type;
	if (value === "web" || value === "native") {
		return { present: true, valid: true, value };
	}
	return { present: true, valid: false };
}

function parseStoredRedirectUris(value: string | null): string[] | undefined {
	if (value === null) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
			return undefined;
		}
		return parsed;
	} catch {
		return undefined;
	}
}

type StoredOAuthClientPolicyRow = {
	redirectUris: string;
	postLogoutRedirectUris: string | null;
	applicationType: string | null;
	clientDiscoveryId: string | null;
};

function storedApplicationType(row: StoredOAuthClientPolicyRow): OAuthApplicationType {
	if (row.applicationType === "web" || row.applicationType === "native") {
		return row.applicationType;
	}
	// CIMD clients without an explicit type follow the library's native default.
	return row.clientDiscoveryId !== null ? "native" : "web";
}

function throwInvalidRedirectUri(): never {
	throw new APIError("BAD_REQUEST", {
		message: "Redirect URI is not allowed.",
		error: "invalid_redirect_uri",
		error_description: "Redirect URI is not allowed.",
	});
}

async function readStoredOAuthClient(
	db: D1Database,
	clientId: string,
): Promise<StoredOAuthClientPolicyRow | null> {
	return db
		.prepare(
			'select "redirectUris", "postLogoutRedirectUris", "applicationType", "clientDiscoveryId" from "oauthClient" where "clientId" = ?',
		)
		.bind(clientId)
		.first<StoredOAuthClientPolicyRow>();
}

async function enforceOAuthClientRedirectPolicy(
	path: string | undefined,
	rawBody: unknown,
	env: AuthEnvironment,
): Promise<void> {
	if (path === undefined || !isRecord(rawBody)) return;

	const createPaths = new Set([
		"/oauth2/register",
		"/oauth2/create-client",
		"/admin/oauth2/create-client",
	]);
	const updatePaths = new Set(["/oauth2/update-client", "/admin/oauth2/update-client"]);
	if (!createPaths.has(path) && !updatePaths.has(path)) return;

	const isUpdate = updatePaths.has(path);
	const body = isUpdate ? rawBody.update : rawBody;
	if (!isRecord(body)) return;

	const redirectField = parseRedirectUriField(body, "redirect_uris");
	const postLogoutField = parseRedirectUriField(body, "post_logout_redirect_uris");
	const applicationTypeField = parseApplicationTypeField(body);
	// Leave malformed fields to the endpoint's schema, which rejects them.
	if (!redirectField.valid || !postLogoutField.valid || !applicationTypeField.valid) return;

	if (!isUpdate) {
		const redirectUris = redirectField.value ?? [];
		const applicationType = resolveRegistrationApplicationType(
			applicationTypeField.value,
			redirectUris,
			path === "/oauth2/register" ? "dynamic" : "managed",
		);
		if (
			!hasAllowedRedirectUris(
				applicationType,
				redirectUris,
				postLogoutField.value ?? [],
			)
		) {
			throwInvalidRedirectUri();
		}
		return;
	}

	if (!redirectField.present && !postLogoutField.present && !applicationTypeField.present) {
		return;
	}
	const clientId = rawBody.client_id;
	if (typeof clientId !== "string" || env.AUTH_DB === undefined) return;
	const stored = await readStoredOAuthClient(env.AUTH_DB, clientId);
	if (stored === null) return;

	const storedRedirectUris = parseStoredRedirectUris(stored.redirectUris);
	const storedPostLogoutUris = parseStoredRedirectUris(stored.postLogoutRedirectUris);
	if (storedRedirectUris === undefined || storedPostLogoutUris === undefined) {
		throwInvalidRedirectUri();
	}
	const applicationType = applicationTypeField.value ?? storedApplicationType(stored);
	const redirectUris = redirectField.present ? (redirectField.value ?? []) : storedRedirectUris;
	const postLogoutUris = postLogoutField.present
		? (postLogoutField.value ?? [])
		: storedPostLogoutUris;
	if (!hasAllowedRedirectUris(applicationType, redirectUris, postLogoutUris)) {
		throwInvalidRedirectUri();
	}
}

export function createAuth(env: AuthEnvironment, origin: string) {
	const secret = requireAuthSecret(env.BETTER_AUTH_SECRET);
	const baseURL = new URL(origin).origin;
	const resource = `${baseURL}/mcp`;

	// The hook is installed before we have the auth instance, so it calls this
	// placeholder, which is replaced with the real function right after init.
	let createPersonalCompany: (user: { id: string; name: string }) => Promise<void> = async () => {};

	const auth = betterAuth({
		// D1 stores Better Auth's auth tables only. Notes stay in Workers KV.
		database: env.AUTH_DB,
		secret,
		baseURL,
		trustedOrigins: [baseURL],
		basePath: "/api/auth",
		emailAndPassword: {
			enabled: true,
		},
		// Sign-in rate limiting lives in D1 so the counter is shared across
		// every Worker copy. IP comes from cf-connecting-ip (Cloudflare sets it;
		// x-forwarded-for is client-spoofable). customRules keys are relative to
		// basePath (/api/auth), so /sign-in/email matches that path.
		rateLimit: {
			enabled: true,
			storage: "database",
			customRules: {
				"/sign-in/email": { window: 60, max: 10 },
			},
		},
		advanced: {
			ipAddress: {
				ipAddressHeaders: ["cf-connecting-ip"],
			},
		},
		databaseHooks: {
			user: {
				create: {
					after: async (user) => {
						await createPersonalCompany(user);
					},
				},
			},
		},
		hooks: {
			before: createAuthMiddleware(async (ctx) => {
				await enforceOAuthClientRedirectPolicy(ctx.path, ctx.body, env);
			}),
		},
		plugins: [
			// JWT signs OAuth tokens (and exposes the JWKS). Its issuer is the
			// Worker origin; OAuth access tokens are audience-bound to /mcp.
			jwt({
				jwt: { issuer: baseURL },
				// MCP OAuth tokens are issued by the provider, not the session header.
				disableSettingJwtHeader: true,
			}),
			// Companies are tenants, and every creator starts as an admin.
			organization({
				creatorRole: "admin",
			}),
			// mcp() is the OAuth 2.1 server and publishes protected-resource
			// metadata. Don't add oauthProvider() separately: mcp() already wraps it.
			mcp({
				resource,
				loginPage: "/login",
				consentPage: "/consent",
				postLogin: {
					page: "/company",
					shouldRedirect: async ({ user, session }) => {
						const activeOrganizationId =
							typeof session.activeOrganizationId === "string"
								? session.activeOrganizationId
								: null;
						return needsCompanySelection(
							requireAuthDb(env),
							user.id,
							activeOrganizationId,
						);
					},
					consentReferenceId: async ({ user, session }) => {
						const activeOrganizationId =
							typeof session.activeOrganizationId === "string"
								? session.activeOrganizationId
								: null;
						return resolveCompanyId(requireAuthDb(env), user.id, activeOrganizationId);
					},
				},
				customAccessTokenClaims: async ({ user, referenceId }) => {
					if (!user) {
						return {};
					}
					return {
						org_id: await resolveTokenCompanyId(
							requireAuthDb(env),
							user.id,
							referenceId,
						),
					};
				},
				scopes: ["notes:read", "notes:write"],
				// CIMD is the preferred client discovery method. Keep Dynamic Client
				// Registration as the fallback for clients that don't support CIMD.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				// Let native fallback clients (for example a loopback callback)
				// register without weakening the web-client redirect rules.
				clientRegistrationDefaultApplicationType: "infer",
				// Require an exact registered match and our callback allowlist,
				// covering both DCR and CIMD clients at authorization time.
				validateRedirectUri: (redirectUri, _registeredUris, defaultResult) =>
					defaultResult && isAllowedAuthorizationRedirectUri(redirectUri),
			}),
			cimd({
				fetchClientMetadataResource,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	});

	createPersonalCompany = async (user) => {
		await auth.api.createOrganization({
			body: {
				name: `${user.name.trim() || "User"}'s personal company`,
				slug: `personal-${user.id}`,
				userId: user.id,
			},
		});
	};

	return auth;
}
