import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { noteCategories, noteCategorySchema } from "./notes.ts";

const argsSchema = z.object({
	category: noteCategorySchema
		.optional()
		.describe(
			`Only summarize notes in this category: ${noteCategories.join(", ")}. Omit to summarize all categories.`,
		),
});

export function registerNotesPrompts(server: McpServer): void {
	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize notes",
			description:
				"Start a request to summarize saved customer account notes, optionally only notes in one category.",
			argsSchema,
		},
		({ category }) => {
			const scope =
				category === undefined
					? "all saved customer account notes"
					: `saved customer account notes in the "${category}" category`;

			return {
				description: `Summarize ${scope}`,
				messages: [
					{
						role: "user",
						content: {
							type: "text",
							text: [
								`Summarize ${scope}.`,
								category === undefined
									? "Use the list_notes tool to find the saved notes first."
									: `Use the list_notes tool with category "${category}" to find the saved notes first.`,
								"Read each note as a resource with resources/read using its note://{id} URI (for example note://<id>). Use get_note only if a resource cannot be read.",
								"Base the summary only on the saved notes, mention titles and categories, and say when no matching notes exist.",
							].join(" "),
						},
					},
				],
			};
		},
	);
}
