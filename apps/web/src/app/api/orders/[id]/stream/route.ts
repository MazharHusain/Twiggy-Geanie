import type { NextRequest } from "next/server";
import { proxySse } from "@/lib/server/proxy";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return proxySse(req, { method: "GET", path: `/api/orders/${encodeURIComponent(id)}/stream` });
}
