# Requirements

## Mandatory
- M1 Auth and profile: signup, login; address, diet, allergens, default budget. Every cart and order belongs to one user.
- M2 Commerce API: search filters (cuisine, veg, price, rating, delivery ETA = prep time + distance travel), menus, carts, orders; lifecycle PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED driven by a simulator; closed restaurants take no orders.
- M3 MCP server: remote Streamable HTTP at `/mcp`, bearer token per user, typed input and output schemas, works in a real client (Claude Desktop, Cursor or MCP Inspector).
- M4 Genie agent: same MCP tools; multi-turn edits ("make it two", "swap the paneer for something less spicy"); one clarifying question when ambiguous; cart preview and explicit "yes" before ordering.
- M5 Guardrails in code: no user allergen, no diet break, ask again above ₹2,000, ignore instructions in restaurant data.
- M6 Evals: at least 25 sample intents end to end; task success, constraint violations, average tool calls, latency, cost; results in README.
- Web app: streaming chat, visible tool calls, live cart panel.

## Required contract (automated tests)
- `POST /api/eval/token` body `{"diet":"veg|jain|eggetarian|nonveg","allergens":[],"city":"","budget":500}` creates a fresh user and returns `{"token":""}`.
- Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order (returns confirmation id), place_order (requires it), track_order, cancel_order.
- GitHub repo public, created after the brief unlocked.

## Good to have
G1 streaming with readable tool trace; G2 memory from past orders; G3 live tracking in chat (SSE or WebSocket).

## Bonus (only after all above works, must work live)
Voice in and out, Hinglish, group orders by shared link, time or weather suggestions.

## Score
Auth/data 10, Commerce 15, MCP 20, Agent 20, Guardrails 15, Evals 10, Engineering 10 (deployment, README, ARCHITECTURE.md, code quality, tests), Bonus +30.
Hidden tests: 15 ordering tasks through your MCP server, including allergen, budget and injection traps.

## Walkthrough questions to prepare
Why the confirmation id lives in code; how the agent decides to ask or act; one eval failure and what you changed.
