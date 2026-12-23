import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ORDER_STATUS_SEQUENCE, hashToken } from "@twiggy/core";
import { apiTokens, createDb, dishes, orders, restaurants, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
}

interface OrderDetailJson {
  order_id: string;
  status: string;
  total: number;
  timeline: { status: string; at: string }[];
  items: { dish_id: string; quantity: number }[];
}

describe("order lifecycle, cancel, and SSE stream integration", () => {
  const createdUserIds: string[] = [];
  const prevSimStep = process.env.SIM_STEP_SECONDS;
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;
  let safeDishId = "";

  async function makeUser(): Promise<{ token: string; userId: string }> {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 }),
    });
    expect(res.status).toBe(201);
    const { token } = (await res.json()) as { token: string };
    const [row] = await db
      .select({ userId: apiTokens.userId })
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(token)));
    createdUserIds.push(row!.userId);
    return { token, userId: row!.userId };
  }

  async function placeSimpleOrder(token: string): Promise<string> {
    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ dish_id: safeDishId, quantity: 1 }),
    });
    const previewRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    const preview = (await previewRes.json()) as { confirmation_id: string };
    const placeRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(placeRes.status).toBe(201);
    const placed = (await placeRes.json()) as { order_id: string };
    return placed.order_id;
  }

  beforeAll(async () => {
    process.env.SIM_STEP_SECONDS = "1";
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL must be set in .env");
    const conn = createDb(url, 4);
    db = conn.db;
    closeDb = conn.close;

    const app = createApp(db, { evalRateLimitMax: 200 });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const candidates = await db
      .select({ id: dishes.id, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(50);
    safeDishId = candidates.find((d) => d.allergens.length === 0)!.id;
  }, 30_000);

  afterAll(async () => {
    process.env.SIM_STEP_SECONDS = prevSimStep;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) await closeDb();
  });

  it("isolates orders, supports parallel cancel safely, and refuses late cancel", { timeout: 60_000 }, async () => {
    process.env.SIM_STEP_SECONDS = "30";
    const userA = await makeUser();
    const userB = await makeUser();
    const orderId = await placeSimpleOrder(userA.token);

    // List orders returns A's order, not in B's list
    const listA = await fetch(`${baseUrl}/api/orders`, {
      headers: { authorization: `Bearer ${userA.token}` },
    }).then((r) => r.json() as Promise<{ orders: OrderDetailJson[] }>);
    expect(listA.orders.some((o) => o.order_id === orderId)).toBe(true);

    const listB = await fetch(`${baseUrl}/api/orders`, {
      headers: { authorization: `Bearer ${userB.token}` },
    }).then((r) => r.json() as Promise<{ orders: OrderDetailJson[] }>);
    expect(listB.orders).toHaveLength(0);

    // User B cannot get or cancel A's order -> NOT_FOUND
    const getB = await fetch(`${baseUrl}/api/orders/${orderId}`, {
      headers: { authorization: `Bearer ${userB.token}` },
    });
    expect(getB.status).toBe(404);
    expect(((await getB.json()) as ErrorBody).error.code).toBe("NOT_FOUND");

    const cancelB = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${userB.token}` },
    });
    expect(cancelB.status).toBe(404);

    // Two parallel cancels by A -> one 200 CANCELLED, one 400 CANNOT_CANCEL
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${userA.token}` },
      }),
      fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${userA.token}` },
      }),
    ]);
    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 400]);

    const lateOrderId = await placeSimpleOrder(userA.token);
    // Backdate created_at beyond ACCEPTED (step=30s -> 65s puts order in PREPARING)
    await db
      .update(orders)
      .set({ createdAt: new Date(Date.now() - 65_000) })
      .where(eq(orders.id, lateOrderId));
    const lateCancel = await fetch(`${baseUrl}/api/orders/${lateOrderId}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    expect(lateCancel.status).toBe(400);
    expect(((await lateCancel.json()) as ErrorBody).error.code).toBe("CANNOT_CANCEL");
  });

  it("streams full status sequence over SSE without token in URL and stops after DELIVERED", { timeout: 60_000 }, async () => {
    const user = await makeUser();
    const orderId = await placeSimpleOrder(user.token);

    // Query-string token must NOT authenticate SSE
    const noHeader = await fetch(`${baseUrl}/api/orders/${orderId}/stream?token=${encodeURIComponent(user.token)}`);
    expect(noHeader.status).toBe(401);

    // Set SIM_STEP_SECONDS to 1.5s and reset createdAt to now so SSE starts at PLACED
    // and streams transitions through DELIVERED deterministically.
    process.env.SIM_STEP_SECONDS = "1.5";
    await db.update(orders).set({ createdAt: new Date() }).where(eq(orders.id, orderId));

    const res = await fetch(`${baseUrl}/api/orders/${orderId}/stream`, {
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const rawText = await res.text();
    const events = rawText
      .split("\n\n")
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.startsWith("data: "))
      .map((chunk) => JSON.parse(chunk.slice(6)) as OrderDetailJson);

    expect(events.length).toBeGreaterThanOrEqual(2);
    const lastEvent = events[events.length - 1]!;
    expect(lastEvent.status).toBe("DELIVERED");
    // The final event's timeline contains the full sequence PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    expect(lastEvent.timeline.map((t) => t.status)).toEqual([...ORDER_STATUS_SEQUENCE]);
  });
});
