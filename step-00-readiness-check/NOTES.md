# Step 00 notes: Are You Ready? Readiness Check

## Tool versions

- node: v24.24.0
- npm: 11.21.3
- git: 2.55.0.windows.3
- npx cf: 1.3.0

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Passed | Nothing needed. I forked, cloned, read a diff, committed, tagged step-00-done and pushed in GitHub Desktop, and checked the tag on GitHub. |
| 2. The terminal | Passed | Nothing needed. Updated Node.js to 24.24.0. I learned an environment variable only lasts in the terminal window where I set it. |
| 3. Reading TypeScript | Passed | Nothing needed. I answered the three checkStock questions correctly: a non-whole quantity fails the schema, await waits for the fetch Promise, and a 404 makes res.ok false. |
| 4. HTTP, JSON and APIs | Passed | Nothing needed. I ran curl and found status 200, content-type application/json and default_branch main. |
| 5. SQL basics | Not tested yet | |
| 6. Keeping secrets safe | Partly done | I found the .dev.vars lines in .gitignore. The answers were explained to me (.dev.vars locally, cf workers secrets update in production, rotate a leaked key first) and I understood them, but I did not answer the test on my own first. I will retake it later. |
| 7. Working with Claude in a Claude project | In progress | I used OpenCode with a free model (the bootcamp's free route) instead of a Claude project. I wrote opencode.jsonc to block git commit, push and deploy, and tested that it works. I ran the build-mcp-server skill test and checked the file it read. The work-checker self-test passed 35 of 38 and the practice-questions self-test crashed on Windows. |

## Free-plan check (25 December 2026)

- claude.ai Free plan: the Add custom connector dialog opens in my own account, so I can add a custom connector. The Free plan allows only one.
- ChatGPT: not checked yet.
- Cloudflare: account not created yet.
- Update (27 December 2026): I have since created a Cloudflare account. I added my Step 01 server to both claude.ai and ChatGPT and called the greet tool in both.

## Reflection

1. What I learned: An environment variable only lasts in the terminal window where I set it. I also learned that an AI saying "I won't commit or push" is only a promise, so I wrote an opencode.jsonc permissions file that blocks git commit and git push, and I tested it myself. The AI even described one test wrongly, so I trust what I see on my screen, not only what the AI says.
2. What was hard and how I got past it: My Node.js was first too old (24.16.0) and then too new (26.15.1). I uninstalled it, installed Node 24.24.0, and checked the version in a new terminal window. The work-checker self-test passed 35 of 38 and the practice-questions self-test crashed on Windows, so I did not change the bootcamp's scripts, and I plan to report it as an issue.
3. What I will learn next on my own: I will learn SQL basics (Check 5) before Step 5, and keep practising reading TypeScript functions.