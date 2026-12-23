import { NextResponse, type NextRequest } from "next/server";
import { proxySse } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

export const dynamic = "force-dynamic";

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

  return proxySse(req, { method: "POST", path: "/api/chat", body });
}
