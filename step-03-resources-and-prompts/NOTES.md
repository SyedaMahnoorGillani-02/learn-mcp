Live URL: https://learn-mcp-step-03.stockroom-fde-26.workers.dev/mcp

# Step 03 notes

## Testing

- claude.ai: creating a note worked. The summarize_notes prompt appeared under + > Plugins and ran with category pricing (claude.png). I did not find a way to attach a note as a resource in the menus I checked.
- ChatGPT: the tools summarized the pricing note (chatgpt.png). The @ menu showed only the server name, with no prompt or note to pick.
- MCP Inspector against the live server: the note was read as a note:// resource (claude-resource.png) and the summarize_notes prompt was fetched (chatgpt-prompt-inspector.png).

## MCP prompts today

MCP prompts are still part of the specification, but few servers use them. A prompt is a message template that the **user** chooses (for example from a slash menu), so it only helps if the client shows a prompt menu and the user remembers to open it. Client support for prompts is uneven, and modern AI apps already have their own ways to start a task, so prompts see little use.

## How a skill served over MCP differs

A skill served over MCP (step 10) is reusable know-how delivered as a `skill://` resource.

- **Who picks it:** the **model** decides to use a skill when the task calls for it, based on the skill's name and description. The user does not have to pick it from a menu.
- **When it loads:** only when needed. The client learns which skills exist, then reads the full skill with `resources/read` when it becomes relevant, instead of loading every procedure into every conversation.
- **Why it works better across clients:** prompts depend on each host app exposing a prompt UI and the user finding it. Skills travel as ordinary resources and instructions that the model can discover and load itself, so the same server works consistently across clients such as Claude and ChatGPT.

## Tool, resource or prompt?

| Feature | Kind | Why |
| --- | --- | --- |
| `list_notes` | Tool | The model calls it with arguments (`limit`, `category`) to find notes and IDs. It returns summaries, not the full text. |
| `get_note` | Tool | The model calls it to read one note by ID. It has an input and returns structured data. |
| `create_note` | Tool | It changes state by saving a new note. Resources are for reading, not writing. |
| `delete_note` | Tool | It changes state and cannot be undone, so it is marked destructive and needs the model to call it on purpose. |
| `note://{id}` resource template (`resources/list`, `resources/read`) | Resource | Each note is data addressed by a URI. A client can list notes and attach or re-read a note without the model calling a tool. |
| Resource list-changed notification | Resource support | It tells clients with an open `subscriptions/listen` stream that the resource list changed, so they can refresh it. |
| `summarize_notes` | Prompt | It is a ready-made message template the **user** picks to start a task. The server does not summarize anything itself; the prompt tells the model to use the notes tools and resources. |

### What should move

- **`get_note` overlaps with the `note://{id}` resource.** Reading one note by ID is a resource read. Keep `get_note` as a fallback for clients that show tools but not resources; once every client in use shows resources, it could be removed so there is one way to read a note.
- **`summarize_notes` would work better as a skill (step 10).** As a prompt, the user has to find it in a prompt menu. As a skill, the model can discover it and load it when someone asks for a summary, and it works the same way in more clients.
- **`resources/list` stops at 200 notes.** That is fine for this step, but a client with more notes will not see them all. It should be paginated later rather than raising the cap.

## Reflection
- What I learned: The AI controls tools, the app or user attaches resources, and the user picks prompts. Apps do not all show resources and prompts the same way. MCP Inspector can check what an app does not show.
- What was hard and how I got past it: One test failed, and checking it needed three windows with curl. I ran the commands one at a time, saw the notification arrive, and then OpenCode fixed the test.
- What I will learn next on my own: I will learn to understand why tests fail, and to build my own prompts and resources.
