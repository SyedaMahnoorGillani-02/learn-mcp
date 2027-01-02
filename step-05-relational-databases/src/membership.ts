import type { AuthInfo } from "@modelcontextprotocol/server";

export type Membership = {
	organizationId: string;
	role: string;
};

// The verified identity a request runs with. It comes only from the token and
// the membership table, never from a tool argument.
export type RequestIdentity = {
	userId: string;
	orgId: string;
	role: string;
	scopes: readonly string[];
};

export function parseTokenScopes(value: unknown): string[] {
	if (typeof value !== "string") {
		return [];
	}
	return value.split(" ").filter((scope) => scope.length > 0);
}

export async function findMembership(
	db: D1Database,
	userId: string,
	organizationId: string,
): Promise<Membership | null> {
	return db
		.prepare(
			'select "organizationId", "role" from "member" where "userId" = ? and "organizationId" = ? limit 1',
		)
		.bind(userId, organizationId)
		.first<Membership>();
}

export type CompanyMember = {
	name: string;
	role: string;
};

// Lists one company's people by name and role only, so no email or user ID is
// returned to the model. The caller passes the company from the verified identity.
export async function listCompanyMembers(db: D1Database, organizationId: string): Promise<CompanyMember[]> {
	const result = await db
		.prepare(
			'select u."name" as "name", m."role" as "role" from "member" m join "user" u on u."id" = m."userId" where m."organizationId" = ? order by u."name" asc',
		)
		.bind(organizationId)
		.all<CompanyMember>();
	return result.results;
}

export async function listMemberships(db: D1Database, userId: string): Promise<Membership[]> {
	const result = await db
		.prepare(
			'select "organizationId", "role" from "member" where "userId" = ? order by "createdAt" asc',
		)
		.bind(userId)
		.all<Membership>();
	return result.results;
}

// Uses the company from the verified token's org_id claim and looks the role up
// fresh on every request, so a promotion, demotion, or removal takes effect on
// the next call.
export async function resolveRequestIdentity(
	db: D1Database,
	claims: { sub?: unknown; org_id?: unknown; scope?: unknown },
): Promise<RequestIdentity | null> {
	const userId = typeof claims.sub === "string" && claims.sub.length > 0 ? claims.sub : null;
	const orgId = typeof claims.org_id === "string" && claims.org_id.length > 0 ? claims.org_id : null;
	if (userId === null || orgId === null) {
		return null;
	}

	const membership = await findMembership(db, userId, orgId);
	if (membership === null) {
		return null;
	}

	return {
		userId,
		orgId: membership.organizationId,
		role: membership.role,
		scopes: parseTokenScopes(claims.scope),
	};
}

// Reads the identity attached to the verified token when /mcp hands the
// request to the MCP handler. The token and membership check already happened;
// this only unpacks the trusted values for the server and its tools.
export function identityFromAuthInfo(authInfo: AuthInfo | undefined): RequestIdentity {
	const extra = authInfo?.extra;
	if (
		extra === undefined ||
		typeof extra.userId !== "string" ||
		typeof extra.orgId !== "string" ||
		typeof extra.role !== "string"
	) {
		throw new Error("MCP request is missing its verified identity");
	}
	const scopes = Array.isArray(authInfo?.scopes)
		? authInfo.scopes.filter((scope): scope is string => typeof scope === "string")
		: [];
	return { userId: extra.userId, orgId: extra.orgId, role: extra.role, scopes };
}
