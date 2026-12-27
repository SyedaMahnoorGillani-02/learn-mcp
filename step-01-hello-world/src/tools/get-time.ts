import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const DEFAULT_TIMEZONE = "UTC";

const inputSchema = z.object({
	timezone: z
		.string()
		.trim()
		.min(1)
		.max(100)
		.optional()
		.describe(
			'IANA time zone name, such as "Asia/Karachi" or "America/New_York". Defaults to "UTC" when omitted.',
		),
});

const outputSchema = z.object({
	timezone: z.string().describe("The resolved IANA time zone name."),
	timestamp: z.string().describe("The current time as an ISO 8601 UTC timestamp."),
	localTime: z.string().describe("The current time in the requested zone, in a readable form."),
});

export function registerGetTimeTool(server: McpServer): void {
	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				'Get the current time, optionally in a specific IANA time zone. Omit "timezone" to get UTC. Example input: { "timezone": "Asia/Karachi" }.',
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
			},
		},
		async ({ timezone }) => {
			const requestedZone = timezone ?? DEFAULT_TIMEZONE;
			let formatter: Intl.DateTimeFormat;

			try {
				formatter = new Intl.DateTimeFormat("en-US", {
					timeZone: requestedZone,
					dateStyle: "full",
					timeStyle: "long",
				});
			} catch {
				return {
					isError: true,
					content: [
						{
							type: "text" as const,
							text: `Invalid time zone "${requestedZone}". Use a valid IANA time zone such as "UTC", "Asia/Karachi", or "America/New_York".`,
						},
					],
				};
			}

			const now = new Date();
			const resolvedTimeZone = formatter.resolvedOptions().timeZone;
			const output = {
				timezone: resolvedTimeZone,
				timestamp: now.toISOString(),
				localTime: formatter.format(now),
			};

			return {
				content: [
					{
						type: "text" as const,
						text: `Current time in ${resolvedTimeZone}: ${output.localTime}`,
					},
				],
				structuredContent: output,
			};
		},
	);
}
