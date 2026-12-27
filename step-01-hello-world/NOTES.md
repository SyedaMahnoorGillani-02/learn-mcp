Live URL: https://learn-mcp-step-01.stockroom-fde-26.workers.dev/mcp

# Step 01 notes

## Step 01 plan

### What I'm building
A small remote MCP server on Cloudflare Workers with two tools, greet and get_time, so Stockroom can see that its customers reach a live /mcp URL from Claude and ChatGPT.

### How I'll know it's done
- npm run typecheck passes, and the Vitest test with 20 concurrent greet calls passes
- The MCP Inspector lists both tools and I can call each one locally
- The deployed /mcp URL works in the MCP Inspector
- Claude calls greet through my custom connector (screenshot claude.png), and ChatGPT does too (chatgpt.png)
- Grade target: 9.5 out of 10, but any failed check means not done

### What the AI may do
- Without asking: read files, edit files in step-01-hello-world/, run the typecheck and tests
- Ask me first: install packages, run any cf command, anything that costs money
- Never: commit or push, show or copy keys and passwords, touch another step's folder or README.md
- Stop and tell me if: a check fails twice in a row

### The plan
Scope for this pass: scaffold the Worker and add the two tools (README instructions 2 and 3). The concurrency test, the MCP Inspector run and the deploy come in later passes.

1. Scaffold the Worker with Cloudflare's CLI, cf 1.0: run `npx cf init` in `step-01-hello-world/`, choosing npm. If `cf` asks a question I can't answer, stop and ask the learner.
   - Produces `package.json`, `tsconfig.json`, `cloudflare.config.ts`, `vite.config.ts` and the server entry point.
   - Worker name `learn-mcp-step-01`; `compatibilityDate` set to today's date in UTC; no `nodejs_compat` flag.
   - TypeScript 7 pinned for type-checking only (`noEmit`); `moduleResolution: "bundler"`, `isolatedModules`, include `.cloudflare/types`, `types: ["node"]` (with `@types/node`).
   - Scripts: `dev` (`cf dev`), `typecheck` (`cf workers types && tsc`), `test` (`vitest run`), `deploy` (`cf deploy`).
2. Add pinned dependencies: `agents`, `@modelcontextprotocol/server` (the exact version `agents` lists as its peer dependency), Zod 4; dev: `vitest`, `@cloudflare/vitest-plugin`.
3. Write the server:
   - Serve `/mcp` over Streamable HTTP with a module-level handler from `createMcpHandler` (`agents/mcp/server`). Its factory builds a fresh `McpServer` and registers the tools on every request. Nothing about a request lives in module scope. Other paths get a plain 404.
   - `greet`: required `name` string (with a length limit); structured content plus a short text summary; `readOnlyHint: true`, `destructiveHint: false`.
   - `get_time`: optional IANA `timezone`, defaulting to UTC when omitted; an invalid zone returns a clear, recoverable tool error. Returns structured content (`timezone`, ISO 8601 timestamp, readable local time) plus a short text summary; `readOnlyHint: true`, `destructiveHint: false`.
   - Zod 4 `z.object(...)` for every input and output schema.
4. Verify this pass: `npm install` (ask first), then `npm run typecheck` (`cf workers types && tsc`). Later passes: the Vitest test with 20 concurrent `greet` calls, running locally with the MCP Inspector, and deploying only when the learner asks.
5. Wrap up: `README.md` stays untouched, and nothing is committed or pushed; the learner reviews and commits in GitHub Desktop.

Rules while building: ask before `npm install` and before every `cf` command; never deploy in this pass; never commit or push.

### Problems and fixes
- The scaffold used Vite+ (`vp`) for typecheck and test. I changed `typecheck` back to `cf workers types && tsc` to follow the README. `vp test` is kept for now.

### Done by hand or skipped

## Reflection
- What I learned: Everything was new for me. I liked making a server and tools the most.
- What was hard and how I got past it: Understanding the code and files was hard because everything was new. I got past it by doing one small step at a time.
- What I will learn next on my own: I will learn to read TypeScript code and to build more MCP tools.