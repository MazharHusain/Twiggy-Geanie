import type { NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  const csrfErr = checkCsrf(req);
  if (csrfErr) return csrfErr;

  return proxyJson(req, { method: "POST", path: "/api/chat/reset" });
}
