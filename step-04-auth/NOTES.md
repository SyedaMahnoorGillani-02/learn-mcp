https://learn-mcp-step-04.stockroom-fde-26.workers.dev/mcp

# Step 04 notes

## Instruction 5 progress
- Done: membership helpers (`src/membership.ts`), `mcp()` post-login and token claims (`src/auth.ts`), company chooser page (`src/auth-pages.ts`), tool identity plumbing, `/mcp` token guard (`src/index.ts`), test D1 setup (`vitest.config.ts`, `test/setup.ts`), and auth/company/identity tests (`test/index.test.ts`).
- Verified: `npx.cmd tsc --noEmit` passed; `npm.cmd test -- --run` passed 13/13.
- Later: instructions up to 8 done. Security findings 1-8 fixed; 59 tests and typecheck passed.
- Redeployed with migration 0002_rate_limit.sql; sign-in tested in Claude and ChatGPT.

## Reflection

- What I learned: The server does not give data without sign-in, and each company's data must be kept separate. A security review is needed even after the server is running, and tests show whether a fix works.
- What was hard: The free AI limit ran out, and approvals and security findings were not easy to understand. I got past it by checking approvals with screenshots, doing one small step at a time, and working on NOTES.md during the limit.
- What I will learn next: I will learn OAuth sign-in well, so I can explain how Claude gets access to my server without getting my password.