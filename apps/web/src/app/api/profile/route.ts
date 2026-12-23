import { NextResponse, type NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

export async function GET(req: NextRequest) {
  return proxyJson(req, { method: "GET", path: "/api/profile" });
}

export async function PUT(req: NextRequest) {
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

  return proxyJson(req, { method: "PUT", path: "/api/profile", body });
}
