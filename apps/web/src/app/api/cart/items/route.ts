import { NextResponse, type NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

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

  return proxyJson(req, {
    method: "POST",
    path: "/api/cart/items",
    body,
  });
}
