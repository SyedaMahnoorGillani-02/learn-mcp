import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1)
		.max(80)
		.describe("The name of the person to greet (1 to 80 characters)."),
});

const outputSchema = z.object({
	greeting: z.string().describe("The greeting message."),
});

export function registerGreetTool(server: McpServer): void {
	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				'Return a friendly greeting for a person by name. Use this when the user asks for a hello or a simple greeting. Example input: { "name": "Ada" }.',
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
			},
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}!`;

			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);
}
