import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { findMembership, listMemberships } from "./membership.ts";
import { fetchClientMetadataResource } from "./oauth-network.ts";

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

export function createAuth(env: AuthEnvironment, origin: string) {
	const baseURL = new URL(origin).origin;
	const resource = `${baseURL}/mcp`;

	// The hook is installed before we have the auth instance, so it calls this
	// placeholder, which is replaced with the real function right after init.
	let createPersonalCompany: (user: { id: string; name: string }) => Promise<void> = async () => {};

	const auth = betterAuth({
		// D1 stores Better Auth's auth tables only. Notes stay in Workers KV.
		database: env.AUTH_DB,
		secret: env.BETTER_AUTH_SECRET,
		baseURL,
		trustedOrigins: [baseURL],
		basePath: "/api/auth",
		emailAndPassword: {
			enabled: true,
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
