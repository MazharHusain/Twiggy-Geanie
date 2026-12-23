import type { NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";

export async function GET(req: NextRequest) {
  return proxyJson(req, { method: "GET", path: "/api/orders" });
}
