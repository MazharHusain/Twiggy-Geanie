import type { NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const csrfErr = checkCsrf(req);
  if (csrfErr) return csrfErr;

  const { id } = await context.params;
  return proxyJson(req, { method: "POST", path: `/api/orders/${encodeURIComponent(id)}/cancel` });
}
