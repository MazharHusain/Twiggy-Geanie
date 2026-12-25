# Deployment
- **Web app (`apps/web`):** Vercel (`apps/web/vercel.json` specifies `regions: ["bom1"]` Mumbai; custom regions require Vercel Pro/Enterprise).
- **API & MCP server (`apps/server`):** Railway (long-running Node service, needed for SSE and Streamable HTTP `/mcp`). Note: `render.yaml` is **unused** (kept only as a historical template).
- **Database:** Supabase Postgres (Mumbai, session pooler `DATABASE_URL`; keep our own auth and RLS enabled on every table with zero public policies).

## Live URLs
- Web: https://twiggy-genie-five-nu.vercel.app
- API & MCP: https://twiggy-genie-api-production-3c976f33.up.railway.app

## Environment variables (`.env.example`)
    DATABASE_URL=
    SESSION_SECRET= # signs web session cookies (Vercel)
    LLM_PROVIDER=
    LLM_MODEL=
    LLM_API_KEY=
    LLM_INPUT_COST_PER_M=
    LLM_OUTPUT_COST_PER_M=
    API_URL=
    WEB_ORIGIN=
    SIM_STEP_SECONDS=30
    DELIVERY_KMPH=20
    ENFORCE_OPEN_HOURS=false
    TRUST_PROXY=1

### Per service
- **Railway (`apps/server`):** `DATABASE_URL`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_INPUT_COST_PER_M`, `LLM_OUTPUT_COST_PER_M`, `API_URL`, `WEB_ORIGIN`, `SIM_STEP_SECONDS`, `DELIVERY_KMPH`, `ENFORCE_OPEN_HOURS`, `TRUST_PROXY=1`.
- **Vercel (`apps/web`):** `API_URL`, `SESSION_SECRET`, `WEB_ORIGIN`.

## Known hosting limits
- **Railway trial limit:** Monitor trial credits/hours so the API stays awake during judging.
- **Shared Vercel egress IP:** With `TRUST_PROXY=1` (prevents direct IP spoofing on Railway), browser auth requests proxied via Vercel share Vercel's egress IP bucket for `/api/auth/login` and `/api/auth/signup` (`10/min`).

## Checks after deploy
HTTPS; CORS limited to `WEB_ORIGIN`; seed counts correct (`120` restaurants, `3000` dishes, `9` closed); `/health` returns `200`; `/api/eval/token` works; `/mcp` returns `401` without auth and works in MCP Inspector with bearer token; full order works in the web app.
