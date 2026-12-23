import type { NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return proxyJson(req, { method: "GET", path: `/api/orders/${encodeURIComponent(id)}` });
}
