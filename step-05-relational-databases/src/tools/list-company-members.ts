import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { listCompanyMembers, type RequestIdentity } from "../membership.ts";
import { toolError } from "../tool-result.ts";

const inputSchema = z.object({});

const outputSchema = z.object({
	count: z.number().int().min(0).describe("Number of members returned."),
	members: z
		.array(
			z.object({
				name: z.string().describe("The member's display name."),
				role: z.string().describe("The member's role in the company, such as member or admin."),
			}),
		)
		.describe("People in the caller's company with their roles."),
});

export function registerListCompanyMembersTool(server: McpServer, identity: RequestIdentity): void {
	server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			description:
				"List the people in the signed-in user's company and their roles. Admin only: members and other non-admin users get a clear permission error. Use when an admin asks who is in the company or what role someone has. Returns names and roles only, never email addresses.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
			},
		},
		async () => {
			// The role comes from the fresh membership lookup attached to this
			// request, never from tool input.
			if (identity.role !== "admin") {
				return toolError(
					"Permission denied: only an admin can view the company's members. Ask an admin for this list.",
				);
			}

			try {
				const members = await listCompanyMembers(env.AUTH_DB, identity.orgId);
				const lines =
					members.length === 0
						? ["No members found."]
						: [
								`${members.length} member${members.length === 1 ? "" : "s"}:`,
								...members.map((member) => `- ${member.name} (${member.role})`),
							];

				return {
					content: [{ type: "text" as const, text: lines.join("\n") }],
					structuredContent: { count: members.length, members },
				};
			} catch {
				return toolError("Could not read the company members right now. Try again.");
			}
		},
	);
}
