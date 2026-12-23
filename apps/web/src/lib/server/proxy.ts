import { NextResponse, type NextRequest } from "next/server";
import { getApiUrl, getClientIpForProxy, getSessionToken } from "./session";

export interface ProxyOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  requireAuth?: boolean;
  body?: unknown;
}

export async function proxyJson(req: NextRequest, options: ProxyOptions): Promise<NextResponse> {
  const headers: Record<string, string> = {
    "x-forwarded-for": getClientIpForProxy(req),
  };

  if (options.requireAuth !== false) {
    const token = getSessionToken(req);
    if (!token) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Please log in to continue" } },
        { status: 401 },
      );
    }
    headers.authorization = `Bearer ${token}`;
  }

  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  try {
    const upstream = await fetch(`${getApiUrl()}${options.path}`, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });

    const data: unknown = await upstream.json().catch(() => ({
      error: { code: "VALIDATION", message: "Unexpected response from server" },
    }));

    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "Could not reach the Twiggy API server" } },
      { status: 502 },
    );
  }
}

export async function proxySse(req: NextRequest, options: ProxyOptions): Promise<Response> {
  const token = getSessionToken(req);
  if (!token) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Please log in to continue" } },
      { status: 401 },
    );
  }

  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: "text/event-stream",
    "x-forwarded-for": getClientIpForProxy(req),
  };

  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  try {
    const upstream = await fetch(`${getApiUrl()}${options.path}`, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
      signal: req.signal,
    });

    if (!upstream.ok || !upstream.body) {
      const data: unknown = await upstream.json().catch(() => ({
        error: { code: "VALIDATION", message: "Stream request failed" },
      }));
      return NextResponse.json(data, { status: upstream.status || 502 });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "Could not reach the Twiggy API server" } },
      { status: 502 },
    );
  }
}
