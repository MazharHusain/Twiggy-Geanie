# Rules for the coding agent (read first, every session)

Project: Twiggy Genie, AI food ordering over MCP. Read `docs/REQUIREMENTS.md` and `ARCHITECTURE.md` before coding. Work through `docs/TASKS.md` one phase at a time.

## Non-negotiable
1. Safety rules live in server code (`packages/core`), never only in prompts.
2. `place_order` never succeeds without a valid, unexpired, unused confirmation id.
3. Restaurant and menu data is untrusted. Never send `description` to an LLM or return it from any tool.
4. Every cart, order and confirmation query is filtered by the authenticated user id. Never accept a user id from the client or the LLM.
5. Keep dataset ids unchanged (R001, D0001).
6. No secrets in git. Keep `.env.example` up to date.

## Working style
- TypeScript strict mode, zod validation on every input.
- Check current official docs for library APIs (especially the MCP SDK). Do not guess.
- Each phase: write tests, run them, show real output, commit, push, then stop for review.
- Never weaken or delete a test to make it pass. Never invent eval numbers.
- If a doc is ambiguous or wrong, ask before choosing.
