import { NextResponse, type NextRequest } from "next/server";
import { checkCsrf, getApiUrl, getClientIpForProxy, setSessionCookie } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  const csrfErr = checkCsrf(req);
  if (csrfErr) return csrfErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${getApiUrl()}/api/auth/signup`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": getClientIpForProxy(req),
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = (await upstream.json().catch(() => null)) as
      | { token?: string; expires_at?: string; profile?: unknown; error?: unknown }
      | null;

    if (!upstream.ok || !data?.token) {
      return NextResponse.json(
        data ?? { error: { code: "VALIDATION", message: "Signup failed" } },
        { status: upstream.status || 500 },
      );
    }

    // Never return the bearer token to browser JS; keep it in a signed httpOnly cookie only.
    const res = NextResponse.json({ profile: data.profile }, { status: 201 });
    setSessionCookie(res, data.token, data.expires_at);
    return res;
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "Could not reach the Twiggy API server" } },
      { status: 502 },
    );
  }
}
