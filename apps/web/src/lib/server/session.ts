import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "twiggy_session";
const DEFAULT_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

// Ephemeral fallback ONLY for local development when SESSION_SECRET is unset.
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set in production");
  }
  return DEV_FALLBACK_SECRET;
}

export function getApiUrl(): string {
  const configured = process.env.API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return "http://localhost:3001";
}

interface SessionPayload {
  token: string;
  exp: number; // unix ms
}

function sign(encodedPayload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(encodedPayload, "utf8").digest("base64url");
}

export function encodeSessionCookie(
  token: string,
  expiresAtIso?: string,
  secret: string = getSessionSecret(),
): string {
  const exp = expiresAtIso ? new Date(expiresAtIso).getTime() : Date.now() + DEFAULT_MAX_AGE_SECONDS * 1000;
  const payload: SessionPayload = { token, exp };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = sign(encodedPayload, secret);
  return `${encodedPayload}.${sig}`;
}

export function decodeSessionCookie(
  cookieValue: string | undefined,
  secret: string = getSessionSecret(),
): SessionPayload | null {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = sign(encodedPayload, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (typeof parsed.token !== "string" || !parsed.token || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp <= Date.now()) {
      return null;
    }
    return { token: parsed.token, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function setSessionCookie(res: NextResponse, token: string, expiresAtIso?: string): void {
  const value = encodeSessionCookie(token, expiresAtIso);
  const maxAge = expiresAtIso
    ? Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000))
    : DEFAULT_MAX_AGE_SECONDS;

  res.cookies.set(SESSION_COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function getSessionToken(req: NextRequest): string | null {
  const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = decodeSessionCookie(raw);
  return payload?.token ?? null;
}

export function checkCsrf(req: NextRequest): NextResponse | null {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Cross-site request blocked" } },
      { status: 403 },
    );
  }

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const sourceHeader = origin ?? referer;
  if (!sourceHeader) {
    // Allow non-browser same-origin requests lacking Origin/Referer? Require Origin/Referer on browsers.
    return null;
  }

  let sourceHost: string;
  try {
    sourceHost = new URL(sourceHeader).host.toLowerCase();
  } catch {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Invalid Origin header" } },
      { status: 403 },
    );
  }

  const allowedHosts = new Set<string>();
  const reqHost = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (reqHost) allowedHosts.add(reqHost.split(",")[0]!.trim().toLowerCase());
  if (process.env.WEB_ORIGIN) {
    try {
      allowedHosts.add(new URL(process.env.WEB_ORIGIN).host.toLowerCase());
    } catch {
      // Ignore malformed WEB_ORIGIN
    }
  }

  if (!allowedHosts.has(sourceHost)) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Cross-origin request blocked" } },
      { status: 403 },
    );
  }

  return null;
}

export function getClientIpForProxy(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
