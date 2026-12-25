# Architecture

```text
Genie web (Next.js on Vercel)
  -> BFF API routes (signed httpOnly cookie, CSRF check)
  -> Express API & /api/chat agent (Railway)
       -> MCP client (Streamable HTTP + user's bearer token)
       -> /mcp (stateless Streamable HTTP, per-request auth)
       -> packages/core (business rules & guardrails)
       -> Supabase Postgres (Drizzle, RLS enabled, 0 public policies)

External MCP clients (Claude Desktop / Cursor / MCP Inspector) -> /mcp
REST /api/* -----------------------------------------------------> packages/core
```

## Stack
TypeScript monorepo (npm workspaces):
- `apps/web`: Next.js 15 App Router (hosted on Vercel, `apps/web/vercel.json` targets `bom1` Mumbai). Keeps bearer tokens in an HMAC-SHA256 signed `httpOnly` cookie (`twiggy_session`) and proxies REST/SSE calls to `API_URL` with CSRF checks (`Origin`/`Referer`/`Sec-Fetch-Site`).
- `apps/server`: Express 5 serving REST `/api/*`, SSE `/api/orders/:id/stream`, `/api/chat*`, and stateless Streamable HTTP `/mcp` with `@modelcontextprotocol/sdk` (hosted on Railway). Uses Vercel AI SDK (`ai`) with provider/model configured via env (`google`, `openai`, `anthropic`, `openai-compatible`).
- `packages/core`: All business logic, guardrails, ETA calculation, diet/allergen filtering, cart/order transactions, confirmation IDs, and lifecycle computation.
- `packages/db`: Drizzle ORM schema, migrations (`packages/db/drizzle`), pooler-compatible `postgres` client (`prepare: false`), and RLS verification script. Database is Supabase Postgres (no Supabase Auth or `supabase-js`); every table has RLS enabled with zero public policies.
- `scripts/seed`: Validated, idempotent batched upserts loading `data/twiggy_genie_v1/*.json`.
- `scripts/eval`: End-to-end eval runner over `data/twiggy_genie_v1/intents.json` with `--limit`, `--delay-ms`, `--out`, `--resume`, and immediate `RATE_LIMITED` stop.

REST and MCP are thin layers over `packages/core`, so safety rules cannot be bypassed.

## Key decisions
- **Money & cart:** Integer rupees; total = sum of items (no fees or tax). One cart per user, one restaurant per cart (`replace_cart=true` rebuilds it).
- **ETA:** `max(prep_minutes of items) + ceil(haversine_km / DELIVERY_KMPH * 60)` (default `20` km/h). Search uses the restaurant's quickest matching dish.
- **Location:** User's address `lat`/`lng`; if only a city is given (or via `/api/eval/token`), defaults to that city's centre (average of its restaurants).
- **Allergens:** Profile allergens ∪ cart `extra_allergens` (normalized synonyms; unknown rejected). `extra_allergens` are union-only and survive `replace_cart` and emptying the cart until an order is placed. Enforced in search, menu, add, update, preview, and place.
- **Budget:** A stated `max_total` is a hard limit overriding `default_budget` for that cart (later calls may only lower it; raising requires `replace_cart`). Without a stated `max_total`, exceeding `default_budget` sets `requires_over_budget_ack` on preview and requires `over_budget_ack=true` on place. Above ₹2,000 always requires `high_value_ack=true`. Failed acks do not consume the confirmation ID.
- **Open hours:** Open = `is_open`. Checking `open_hours` (IST, cross-midnight supported) is behind `ENFORCE_OPEN_HOURS` (default `false`). Closed restaurants block adding, increasing quantity, preview, and place; decreasing/removing is allowed.
- **Descriptions:** `restaurants.description` is never selected from Postgres in any service, route, or tool.
- **Tokens & auth:** Random bearer tokens stored as SHA-256 hashes (`api_tokens`). TTL: 7 days for login, 24 hours for eval tokens. `resolveUserByToken()` LEFT JOINs `profiles` and `carts.extra_allergens` in one query on every request. Passwords hashed with `bcryptjs`.
- **Confirmation ID:** Random, stored as SHA-256 hash, bound to user, cart version, total, and address snapshot; 10-minute TTL; single use; consumed atomically in the same `FOR UPDATE` transaction that creates the order and empties the cart.
- **Order lifecycle:** `orders.status` stores `PLACED` (or `CANCELLED` on cancel). Non-cancelled status and timeline are computed on read from `created_at` + `SIM_STEP_SECONDS`. Cancel is allowed only in `PLACED` or `ACCEPTED`.
- **MCP & Agent:** `/mcp` is stateless (`sessionIdGenerator: undefined`); every request authenticates and builds an isolated `McpServer` bound to `req.user.userId`. The Genie agent hides `place_order` from the LLM; server code calls it only after explicit confirmation (button click or clear `"yes"`), with separate confirmations for high value and over budget. `search_restaurants` schema lists the 8 dataset cuisines and enforces max-3-search guidance.
- **Security hardening:** `x-powered-by` disabled, `100kb` JSON limit (`413 VALIDATION`), CORS locked to `WEB_ORIGIN`, safe `TRUST_PROXY` hop count, strict Zod schemas rejecting client-supplied `user_id`/`address`.

## Known limitations
- **External MCP confirmation:** An external MCP client can call `preview_order` and `place_order` without asking its human. Tool descriptions require asking, and Genie enforces it in server code.
- **In-memory state:** `AgentSessionStore` (chat history + pending preview pointer) and the IP rate limiter (`hits` Map) are in memory on the API server and reset on restart. All durable commerce state (users, profiles, tokens, carts, confirmations, orders) is in Supabase Postgres.
- **Shared Vercel rate-limit IP:** With `TRUST_PROXY=1`, browser traffic proxied through Vercel shares Vercel's egress IP bucket for auth rate limits (`10/min`).
- **Hosting limits:** Railway trial plan limits apply to the hosted API/MCP service; Vercel Hobby ignores custom function `regions` (`bom1`).
