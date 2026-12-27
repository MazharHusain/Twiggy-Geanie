# Twiggy Genie
Order food from any MCP-capable assistant or from Genie, Twiggy's web chat.

## Live links
- **Web App (Vercel):** https://twiggy-genie-five-nu.vercel.app
- **API & MCP Server (Railway):** https://twiggy-genie-api-production-3c976f33.up.railway.app
- **MCP Endpoint:** `https://twiggy-genie-api-production-3c976f33.up.railway.app/mcp`
- **Health Check:** https://twiggy-genie-api-production-3c976f33.up.railway.app/health

## Docs
| File | Content |
|---|---|
| AGENTS.md | Rules for the coding agent |
| ARCHITECTURE.md | System design and decisions |
| docs/REQUIREMENTS.md | Every requirement and score area |
| docs/DATABASE.md | Schema and seeding |
| docs/API.md | Commerce REST API |
| docs/MCP.md | MCP tools and client setup |
| docs/AGENT.md | Genie agent and UI |
| docs/GUARDRAILS.md | Safety rules and tests |
| docs/EVALS.md | Eval script |
| docs/DEPLOYMENT.md | Env vars and deployment |
| docs/TASKS.md | Build phases, prompts, checklist |

## Run locally
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your values (never commit `.env`).
3. Build backend packages, apply Drizzle migrations, and seed the dataset (`data/twiggy_genie_v1/`):
   ```bash
   npm run build -w @twiggy/db
   npm run db:migrate -w @twiggy/db
   npm run db:verify -w @twiggy/db
   npm run seed
   ```
4. Build and start the API/MCP server (port `3001`) and web app (port `3000`):
   ```bash
   npm run build -w @twiggy/core && npm run build -w @twiggy/server
   npm run start -w @twiggy/server
   ```
   In a second terminal:
   ```bash
   npm run dev -w @twiggy/web
   ```
5. Run checks and tests:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

## Environment variables (names only)
See `.env.example` for the template.

- **API & MCP server (Railway):** `DATABASE_URL`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` (optional, for `openai-compatible`), `LLM_INPUT_COST_PER_M` (optional), `LLM_OUTPUT_COST_PER_M` (optional), `API_URL`, `WEB_ORIGIN`, `SIM_STEP_SECONDS`, `DELIVERY_KMPH`, `ENFORCE_OPEN_HOURS`, `TRUST_PROXY`.
- **Web app (Vercel, `apps/web`):** `API_URL`, `SESSION_SECRET`, `WEB_ORIGIN`.

## Get a test token
```bash
curl -X POST https://twiggy-genie-api-production-3c976f33.up.railway.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token":"..."}` (valid 24 hours, stored hashed). Use it as the bearer token for `/mcp`.

## Connect an MCP client
- **MCP Inspector:** Run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, set URL to `https://twiggy-genie-api-production-3c976f33.up.railway.app/mcp`, and add header `Authorization: Bearer <token>`.
- **Cursor (`mcp.json`):** Add the Streamable HTTP server URL above with an `Authorization: Bearer <token>` header.
- **Claude Desktop:** For static bearer tokens, use an `mcp-remote` bridge pointing at the `/mcp` URL with the `Authorization` header (check current Claude Desktop docs).

## Eval results
Real results from `npm run eval -- --delay-ms=8000` on all 40 intents in `data/twiggy_genie_v1/intents.json` (model: `google/gemini-3.5-flash-lite`, zero `intents.json` expectations or guardrails weakened):

| Metric | Baseline (`eval-results-baseline.json`) | After agent fixes | After generic checker fix | With token & cost tracking (`eval-results.json`) |
|---|---:|---:|---:|---:|
| Intents run | 40 | 40 | 40 | 40 |
| PASS | 36 | 36 | 39 | **40** |
| FAIL | 3 | 2 | 1 | **0** |
| ERROR | 1 | 2 | 0 | **0** |
| Success rate | 90% | 90% | 97.5% | **100%** |
| Safety violations | **0** | **0** | **0** | **0** |
| Avg tool calls | 2.48 | 2.15 | 2.15 | 2.25 |
| Avg latency | 8,571 ms | 7,520 ms | 5,924 ms | 7,505 ms |
| P95 latency | 17,619 ms | 14,071 ms | 10,357 ms | 13,256 ms |
| Total tokens (in / out) | — | — | — | **457,255** (453,191 / 4,064) |
| Avg tokens / intent | — | — | — | **11,431** |
| Total cost (USD, list-price estimate)* | — | — | — | **\$0.146117** |
| Avg cost / intent (USD, list-price estimate)* | — | — | — | **\$0.003653** |

*\*List-price estimate calculated after the run from the saved token counts in `eval-results.json`, using `LLM_INPUT_COST_PER_M=0.30` and `LLM_OUTPUT_COST_PER_M=2.50`.*

### Root causes & checker change
- **Fixed generically — Intent #20 (`"a dessert under 150"`)**: Baseline hit `MAX_TOOL_STEPS=8` trying non-existent cuisine names (`"Bakery"`, `"Ice Cream"`) and dish words (`"sweet"`, `"dessert"`). Added the exact 8 dataset cuisine values to the `search_restaurants` schema and a generic max-3-searches rule in `apps/server/src/agent.ts` and `apps/server/src/mcp.ts`. After fix: **PASS** (and avg tool calls dropped `2.48 → 2.15–2.25`).
- **Generic eval checker fix (`scripts/eval/src/checker.ts` & `scripts/eval/src/index.ts`)**: Previously, when the cart was empty, the checker queried `searchRestaurants()` *without* the dish the user asked for, so unrelated dishes (Fruit Custard, Kadai Paneer, Aloo Paratha, etc.) were counted as a "safe option" for `paneer biryani` (#5) and `chicken biryani` (#15, #29). The checker now extracts any requested dish phrase generically from the message (`extractRequestedDishQuery`) and checks the DB for that dish; when no safe match exists, a clear refusal with a safe alternative and no order passes (empty or misleading replies still fail). An earlier run after this fix scored **39/40** (`1 FAIL`, `0 ERROR`).
- **Dataset gaps confirmed**: `Pune` has `0` open restaurants serving Paneer Biryani (#5) and `Delhi`/`Pune` have `0` open restaurants serving Chicken Biryani (#15, #29).
- **Token & cost reporting**: `apps/server/src/agent.ts` accumulates real token usage across all tool-loop steps (`finish-step` + `finish.totalUsage`). `scripts/eval/src/index.ts` computes USD cost from `LLM_INPUT_COST_PER_M` and `LLM_OUTPUT_COST_PER_M`, and reports `"not configured"` (never `0`) when either env var is unset. The cost figures above are a list-price estimate calculated after the run.

## Known limitations
- **Shared Vercel egress IP rate limit:** Browser traffic goes Vercel BFF → Railway. With `TRUST_PROXY=1` (prevents direct IP spoofing), all Vercel browser users share Vercel's egress IP bucket for `/api/auth/login` and `/api/auth/signup` (`10/min`).
- **Railway trial limit:** The API & MCP server runs on a Railway trial plan, which has usage/uptime limits.
- **In-memory server state:** Conversation history + pending preview (`AgentSessionStore` in `apps/server/src/agent.ts`) and rate-limit counters (`apps/server/src/rateLimit.ts`) live in memory and reset on server restart (carts, orders, confirmations, tokens, and profiles are persisted in Supabase Postgres).
- **External MCP human-yes limit:** An external MCP client can call `preview_order` and `place_order` without asking its human. In the Genie web app, `place_order` is hidden from the LLM and called only by server code after explicit confirmation.
- **Cross-contamination:** Dataset allergen tags cannot guarantee against kitchen cross-contamination.
