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
TODO (only real numbers from `npm run eval`)
