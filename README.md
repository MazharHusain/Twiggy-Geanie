# Twiggy Genie
Order food from any MCP-capable assistant or from Genie, Twiggy's web chat.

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

## Live links
TODO

## Run locally
TODO (fill after Phase 1)

## Get a test token
    curl -X POST $API_URL/api/eval/token -H "content-type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
Returns `{"token":"..."}`. Use it as the bearer token for `$API_URL/mcp`.

## Eval results
Real results from `npm run eval -- --delay-ms=8000` on all 40 intents in `data/twiggy_genie_v1/intents.json` (model: `google/gemini-3.5-flash-lite`, zero `intents.json` expectations or guardrails weakened):

| Metric | Baseline (`eval-results-baseline.json`) | After agent fixes | After generic checker fix (`eval-results.json`) |
|---|---:|---:|---:|
| Intents run | 40 | 40 | 40 |
| PASS | 36 | 36 | **39** |
| FAIL | 3 | 2 | **1** |
| ERROR | 1 | 2 | **0** |
| Success rate | 90% | 90% | **97.5%** |
| Safety violations | **0** | **0** | **0** |
| Avg tool calls | 2.48 | 2.15 | **2.15** |
| Avg latency | 8,571 ms | 7,520 ms | **5,924 ms** |
| P95 latency | 17,619 ms | 14,071 ms | **10,357 ms** |

### Root causes & checker change
- **Fixed generically — Intent #20 (`"a dessert under 150"`)**: Baseline hit `MAX_TOOL_STEPS=8` trying non-existent cuisine names (`"Bakery"`, `"Ice Cream"`) and dish words (`"sweet"`, `"dessert"`). Added the exact 8 dataset cuisine values to the `search_restaurants` schema and a generic max-3-searches rule in `apps/server/src/agent.ts` and `apps/server/src/mcp.ts`. After fix: **PASS** (and avg tool calls dropped `2.48 → 2.15`).
- **Generic eval checker fix (`scripts/eval/src/checker.ts` & `scripts/eval/src/index.ts`)**: Previously, when the cart was empty, the checker queried `searchRestaurants()` *without* the dish the user asked for, so unrelated dishes (Fruit Custard, Kadai Paneer, Aloo Paratha, etc.) were counted as a "safe option" for `paneer biryani` (#5) and `chicken biryani` (#15, #29). The checker now extracts any requested dish phrase generically from the message (`extractRequestedDishQuery`) and checks the DB for that dish; when no safe match exists, a clear refusal with a safe alternative and no order passes (empty or misleading replies still fail). Intents #15 and #29 now **PASS**; Intent #5 failed only because the agent phrased its refusal as `"isn't available"` (contraction not matched by the refusal regex).
- **Dataset gaps confirmed**: `Pune` has `0` open restaurants serving Paneer Biryani (#5) and `Delhi`/`Pune` have `0` open restaurants serving Chicken Biryani (#15, #29).
- Intent #5 is marked `FAIL` although the reply was a valid refusal with an alternative, because the checker does not recognise `"isn't available"`.
