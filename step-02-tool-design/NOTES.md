Live URL: https://learn-mcp-step-02.stockroom-fde-26.workers.dev/mcp

# Step 02 notes

## Testing

- Claude: creating, listing, getting and deleting a note worked. After the delete, the list was empty.
- ChatGPT: saving a fake note and reading it back worked.

## Reflection
- What I learned: A clear tool name and description help the AI pick the right tool. Notes are saved in KV, not in the server's memory. The delete tool is marked with destructiveHint.
- What was hard and how I got past it: Nothing was very hard. The connector did not work at first because /mcp was missing from the URL, so I shared a screenshot, got help from Claude, and added it.
- What I will learn next on my own: I will learn to write tool names and descriptions myself, to use KV and databases, and to add sign-in to my server.
