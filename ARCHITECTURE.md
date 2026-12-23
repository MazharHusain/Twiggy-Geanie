# Architecture

    Genie web (Next.js) -> agent (server, MCP client) -> /mcp -> core services -> Postgres
    Claude Desktop / Cursor ------------------------------^
    REST /api/* -----------------------------------> core services

## Stack
TypeScript monorepo (npm workspaces): `apps/web` Next.js; `apps/server` Express serving REST and `/mcp` with the official MCP TypeScript SDK; `packages/core` business rules; Postgres (Supabase, no Supabase Auth or `supabase-js`) with Drizzle; Vercel AI SDK with any tool-calling LLM set by env; Vitest.

    apps/web  apps/server  packages/core  packages/db  scripts/{seed,eval}  data/  docs/

REST and MCP are thin layers over `packages/core`, so rules cannot be bypassed.

## Decisions
- Money is integer rupees. Total = sum of items (no fees or tax; assumption).
- One cart per user, one restaurant per cart.
- ETA minutes = max prep_minutes of items + ceil(haversine_km / 20 * 60). Speed is an env setting. Search uses the restaurant's quickest matching dish.
- Location: user's address lat/lng; if only a city is given, use that city's centre (average of its restaurants).
- Open = `is_open`. Also checking `open_hours` (IST, may cross midnight) is behind `ENFORCE_OPEN_HOURS` (default false, so tests run at night do not fail). Confirm the intended rule with organisers if possible.
- Confirmation id: random, stored hashed, bound to user, cart version, total and address; expires in 10 minutes; single use; consumed in the same transaction that creates the order.
- Why in code: an LLM can be tricked or can invent values; the database cannot be talked into it.

## Known limit
An external MCP client could call preview and place without asking its human. The server proves a preview happened, not that a human said yes. Tool descriptions require asking. In Genie, the LLM has no access to place_order; server code calls it only after the user's explicit confirmation.
