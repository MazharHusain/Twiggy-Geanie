import { NextResponse, type NextRequest } from "next/server";
import { checkCsrf, clearSessionCookie } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  const csrfErr = checkCsrf(req);
  if (csrfErr) return csrfErr;

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
