import { NextResponse, type NextRequest } from "next/server";
import { proxyJson } from "@/lib/server/proxy";
import { checkCsrf } from "@/lib/server/session";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ dishId: string }> },
) {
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

  const { dishId } = await context.params;
  return proxyJson(req, {
    method: "PATCH",
    path: `/api/cart/items/${encodeURIComponent(dishId)}`,
    body,
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ dishId: string }> },
) {
  const csrfErr = checkCsrf(req);
  if (csrfErr) return csrfErr;

  const { dishId } = await context.params;
  return proxyJson(req, {
    method: "DELETE",
    path: `/api/cart/items/${encodeURIComponent(dishId)}`,
  });
}
