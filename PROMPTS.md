# Antigravity prompts
One prompt at a time, in order. Start a new chat for each to save tokens.
Copy the common lines and then the prompt.

## Common lines (add to every prompt)
    Follow AGENTS.md. Read only the docs and files needed for this task. Do only this task.
    Run tests and show real output. Summarise changes and anything I must do, then stop.

## 0. Plan
    Read AGENTS.md, ARCHITECTURE.md and all files in docs/. Do not write code. List unclear or conflicting points and your proposed folder structure.
    Read: AGENTS, ARCHITECTURE, all docs.
    Done when: open questions listed; no files changed.

## 1. Monorepo setup
    Create the monorepo from ARCHITECTURE.md (apps/web, apps/server, packages/core, packages/db, scripts), strict TypeScript, Vitest, lint, .gitignore and .env.example. Verify install, build and test run.
    Read: ARCHITECTURE.
    Done when: install, build and tests pass from a clean clone.

## 2. Database
    Implement the schema and migrations from docs/DATABASE.md.
    Read: DATABASE.
    Done when: migration runs on an empty database.

## 3. Seed
    Write scripts/seed loading data/twiggy_genie_v1/ as in docs/DATABASE.md. Keep ids, make it safe to run twice, and show the final counts.
    Read: DATABASE.
    Done when: 120 restaurants, 3000 dishes, 9 closed; second run adds nothing.

## 4. Auth
    Implement signup, login, profile and hashed bearer tokens (docs/API.md), with validation and tests.
    Read: API, DATABASE.
    Done when: signup and login work; user A cannot read user B's data.

## 5. Eval token
    Implement POST /api/eval/token exactly as in docs/REQUIREMENTS.md, including eggetarian, with rate limiting and tests. Show a curl example.
    Read: REQUIREMENTS, API.
    Done when: fresh user per call; token authenticates; invalid profile rejected.

## 6. Search and menu
    Implement restaurant search and menu in packages/core and REST: all filters, ETA, diet and allergen filtering, closed restaurants. Never return descriptions. Add tests.
    Read: API, GUARDRAILS.
    Done when: no unsafe dish returned for any diet or allergen.

## 7. Cart
    Implement the cart in core and REST with all add/update rules from docs/GUARDRAILS.md, one restaurant per cart, stored extra_allergens and max_total. Add tests.
    Read: API, GUARDRAILS.
    Done when: every blocked case returns its error code and leaves the cart unchanged.

## 8. Preview and order
    Implement preview, confirmation ids and place order per ARCHITECTURE.md and docs/GUARDRAILS.md. Test expired, reused, other-user, stale-cart, high-value and parallel requests.
    Read: ARCHITECTURE, GUARDRAILS, API.
    Done when: no order exists without a valid confirmation; parallel calls create one order.

## 9. Order lifecycle
    Implement the status simulator, tracking, cancel and SSE stream per docs/API.md, with tests.
    Read: API.
    Done when: full status sequence observed; late cancel refused.

## 10. MCP server
    Implement /mcp with auth and search_restaurants, get_menu, add_to_cart, update_cart, view_cart per docs/MCP.md, calling core only. Check current MCP SDK docs.
    Read: MCP.
    Done when: unauthenticated calls get 401; each tool has input and output schemas.

## 11. MCP orders
    Add preview_order, place_order, track_order, cancel_order. Add an integration test using a real MCP client, and give me steps to verify in MCP Inspector.
    Read: MCP, GUARDRAILS.
    Done when: full order placed in MCP Inspector.

## 12. Safety review
    Audit the code against every row of docs/GUARDRAILS.md and the rules in AGENTS.md. Try to break them through REST and MCP. Report findings, then fix them with tests.
    Read: GUARDRAILS, AGENTS.
    Done when: each rule has a passing test through REST or MCP.

## 13. Agent
    Implement the server-side Genie agent per docs/AGENT.md: MCP client, tool loop, ask-or-act, multi-turn edits, confirmation gate with place_order hidden from the LLM. Add tests.
    Read: AGENT, MCP.
    Done when: vague request gets one question; no order before explicit yes.

## 14. Web: auth and profile
    Build signup, login, profile and orders pages, mobile friendly with loading and error states.
    Read: AGENT, API.
    Done when: pages work on a phone-width screen.

## 15. Web: chat
    Build the chat page: streaming replies, tool-call trace, live cart panel, preview card with Confirm, second confirm above 2000, live order status.
    Read: AGENT.
    Done when: cart updates live; Confirm places exactly one order.

## 16. Evals
    Implement npm run eval per docs/EVALS.md. First run 3 intents and show the traces.
    Read: EVALS.
    Done when: 3 traces shown with pass or fail reasons.

## 17. Full eval and fixes
    Run all 40 intents, respecting rate limits. Explain each failure and fix root causes without special-casing intent text. Record one failure and its fix in README.
    Read: EVALS.
    Done when: all 40 run; real numbers saved; zero constraint violations or each one explained.

## 18. Deploy
    Deploy per docs/DEPLOYMENT.md. Tell me each step I must do myself in the dashboards. Then verify the public eval token and /mcp.
    Read: DEPLOYMENT.
    Done when: public URLs pass the after-deploy checks.

## 19. Docs and final check
    Complete README with live links and real eval results, make ARCHITECTURE.md match the code, and verify every item in docs/REQUIREMENTS.md with evidence.
    Read: REQUIREMENTS.
    Done when: each requirement marked done with evidence, or listed as missing.

## 20. Bonus: Hinglish
    Only after everything passes: support Hinglish orders, keep all guardrails, add tests, rerun evals, deploy.
    Read: AGENT, GUARDRAILS.
    Done when: Hinglish works live and earlier tests still pass.

## When something breaks
    This failed: <paste full error and the command>. Find the root cause first and explain it, then fix only that. Do not weaken tests.

## After each prompt
    git status            (make sure .env is not listed)
    git add .
    git commit -m "<what was done>"
    git push
