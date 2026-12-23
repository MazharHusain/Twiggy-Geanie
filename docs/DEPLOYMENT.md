# Deployment
Web on Vercel; server on Render or Railway (long-running, needed for SSE); database on Supabase Postgres (session pooler `DATABASE_URL`; keep our own auth and RLS enabled on every table with no public policies).

## .env.example
    DATABASE_URL=
    SESSION_SECRET= # signs web session cookies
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

## Checks after deploy
HTTPS; CORS limited to WEB_ORIGIN; seed counts correct; eval token works; MCP Inspector connects to the public URL; full order in the web app; free hosting may sleep, so check before judging.
