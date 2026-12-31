# Step 04 notes

## Instruction 5 progress
- Done: membership helpers (`src/membership.ts`), `mcp()` post-login and token claims (`src/auth.ts`), company chooser page (`src/auth-pages.ts`), tool identity plumbing, `/mcp` token guard (`src/index.ts`), test D1 setup (`vitest.config.ts`, `test/setup.ts`), and auth/company/identity tests (`test/index.test.ts`).
- Verified: `npx.cmd tsc --noEmit` passed; `npm.cmd test -- --run` passed 13/13.
- Remaining: instruction 6 (per-user KV key scoping and admin-only company members tool).
