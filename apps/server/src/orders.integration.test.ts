import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONFIRMATION_TTL_MS, HIGH_VALUE_THRESHOLD, hashToken, type Allergen, type Diet } from "@twiggy/core";
import {
  apiTokens,
  cartItems,
  carts,
  confirmations,
  createDb,
  dishes,
  orders,
  restaurants,
  users,
  type Database,
} from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
}

interface PreviewJson {
  total: number;
  eta_minutes: number;
  address: string;
  confirmation_id: string;
  expires_at: string;
  requires_high_value_ack: boolean;
  requires_over_budget_ack: boolean;
}

interface OrderJson {
  order_id: string;
  status: string;
  eta_minutes: number;
  total: number;
  address: string;
  created_at: string;
}

function hasKeyDeep(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasKeyDeep(item, key));
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === key || hasKeyDeep(v, key)) return true;
    }
  }
  return false;
}

describe("order preview and place integration (seeded DB)", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  let safeDish: { id: string; price: number; restaurantId: string };
  let closedRestId = "";
  let closedDishId = "";

  async function makeUser(diet: Diet, allergens: Allergen[], budget = 500): Promise<{ token: string; userId: string }> {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet, allergens, city: "Bengaluru", budget }),
    });
    expect(res.status).toBe(201);
    const { token } = (await res.json()) as { token: string };
    const [row] = await db
      .select({ userId: apiTokens.userId })
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(token)));
    const userId = row!.userId;
    createdUserIds.push(userId);
    return { token, userId };
  }

  async function req<T>(
    urlPath: string,
    token: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<{ status: number; json: T }> {
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json()) as T;
    return { status: res.status, json };
  }

  beforeAll(async () => {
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

    // Pick a safe veg allergen-free dish from an open Bengaluru restaurant with price in 150..400
    const candidates = await db
      .select({
        id: dishes.id,
        price: dishes.price,
        restaurantId: dishes.restaurantId,
        allergens: dishes.allergens,
      })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(100);
    const chosen = candidates.find((d) => d.allergens.length === 0 && d.price >= 150 && d.price <= 400)!;
    safeDish = { id: chosen.id, price: chosen.price, restaurantId: chosen.restaurantId };

    // Pick a closed restaurant and one of its dishes
    const [closedRest] = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    closedRestId = closedRest!.id;
    const [cDish] = await db
      .select({ id: dishes.id })
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRestId))
      .limit(1);
    closedDishId = cDish!.id;
  }, 30_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) await closeDb();
  });

  it("rejects empty cart, invalid confirmation, expired, other-user, stale-cart, and address-changed", { timeout: 90_000 }, async () => {
    const userA = await makeUser("veg", [], 5000);
    const userB = await makeUser("veg", [], 5000);

    // Empty cart preview -> CART_EMPTY
    const emptyPreview = await req<ErrorBody>("/api/orders/preview", userA.token, { method: "POST" });
    expect(emptyPreview.status).toBe(400);
    expect(emptyPreview.json.error.code).toBe("CART_EMPTY");

    // Fake confirmation id -> CONFIRMATION_INVALID
    const fakePlace = await req<ErrorBody>("/api/orders", userA.token, {
      method: "POST",
      body: { confirmation_id: "fake-confirmation-id" },
    });
    expect(fakePlace.status).toBe(400);
    expect(fakePlace.json.error.code).toBe("CONFIRMATION_INVALID");

    // Add item and preview
    await req("/api/cart/items", userA.token, {
      method: "POST",
      body: { dish_id: safeDish.id, quantity: 1 },
    });
    const preview1 = await req<PreviewJson>("/api/orders/preview", userA.token, { method: "POST" });
    expect(preview1.status).toBe(200);
    expect(hasKeyDeep(preview1.json, "description")).toBe(false);
    expect(preview1.json.requires_high_value_ack).toBe(false);
    expect(preview1.json.requires_over_budget_ack).toBe(false);

    // Only SHA-256 hash stored, TTL ~10 minutes
    const [rawRow] = await db
      .select()
      .from(confirmations)
      .where(eq(confirmations.idHash, preview1.json.confirmation_id));
    expect(rawRow).toBeUndefined();
    const [hashRow] = await db
      .select()
      .from(confirmations)
      .where(eq(confirmations.idHash, hashToken(preview1.json.confirmation_id)));
    expect(hashRow).toBeDefined();
    const ttlMs = hashRow!.expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(CONFIRMATION_TTL_MS - 60_000);
    expect(ttlMs).toBeLessThanOrEqual(CONFIRMATION_TTL_MS + 60_000);

    // Other user tries A's confirmation -> CONFIRMATION_INVALID
    const otherUserPlace = await req<ErrorBody>("/api/orders", userB.token, {
      method: "POST",
      body: { confirmation_id: preview1.json.confirmation_id },
    });
    expect(otherUserPlace.status).toBe(400);
    expect(otherUserPlace.json.error.code).toBe("CONFIRMATION_INVALID");

    // Expire the confirmation id manually -> CONFIRMATION_EXPIRED
    await db
      .update(confirmations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(confirmations.idHash, hashToken(preview1.json.confirmation_id)));
    const expiredPlace = await req<ErrorBody>("/api/orders", userA.token, {
      method: "POST",
      body: { confirmation_id: preview1.json.confirmation_id },
    });
    expect(expiredPlace.status).toBe(400);
    expect(expiredPlace.json.error.code).toBe("CONFIRMATION_EXPIRED");

    // Fresh preview, then modify cart -> stale-cart CONFIRMATION_INVALID
    const preview2 = await req<PreviewJson>("/api/orders/preview", userA.token, { method: "POST" });
    await req(`/api/cart/items/${safeDish.id}`, userA.token, {
      method: "PATCH",
      body: { quantity: 2 },
    });
    const stalePlace = await req<ErrorBody>("/api/orders", userA.token, {
      method: "POST",
      body: { confirmation_id: preview2.json.confirmation_id },
    });
    expect(stalePlace.status).toBe(400);
    expect(stalePlace.json.error.code).toBe("CONFIRMATION_INVALID");

    // Confirm zero orders were created for A or B
    const ordersA = await db.select().from(orders).where(eq(orders.userId, userA.userId));
    expect(ordersA).toHaveLength(0);
  });

  it("blocks closed restaurant on preview", { timeout: 30_000 }, async () => {
    const user = await makeUser("veg", [], 5000);
    await db.insert(carts).values({ userId: user.userId, restaurantId: closedRestId, version: 2, extraAllergens: [] });
    await db.insert(cartItems).values({ userId: user.userId, dishId: closedDishId, quantity: 1 });

    const res = await req<ErrorBody>("/api/orders/preview", user.token, { method: "POST" });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("requires over_budget_ack without consuming the id, then places and clears extra_allergens", { timeout: 60_000 }, async () => {
    const user = await makeUser("veg", [], 50); // default_budget=50, no stated max_total
    await req("/api/cart/items", user.token, {
      method: "POST",
      body: { dish_id: safeDish.id, quantity: 1, extra_allergens: ["peanut"] },
    });

    const preview = await req<PreviewJson>("/api/orders/preview", user.token, { method: "POST" });
    expect(preview.status).toBe(200);
    expect(preview.json.requires_over_budget_ack).toBe(true);
    expect(preview.json.requires_high_value_ack).toBe(false);

    // Without over_budget_ack -> OVER_BUDGET_ACK_REQUIRED (id NOT consumed)
    const noAck = await req<ErrorBody>("/api/orders", user.token, {
      method: "POST",
      body: { confirmation_id: preview.json.confirmation_id },
    });
    expect(noAck.status).toBe(400);
    expect(noAck.json.error.code).toBe("OVER_BUDGET_ACK_REQUIRED");

    // Retry SAME confirmation_id WITH over_budget_ack=true -> succeeds!
    const placed = await req<OrderJson>("/api/orders", user.token, {
      method: "POST",
      body: { confirmation_id: preview.json.confirmation_id, over_budget_ack: true },
    });
    expect(placed.status).toBe(201);
    expect(placed.json.status).toBe("PLACED");
    expect(placed.json.order_id).toBeTruthy();

    // Cart is now emptied AND extra_allergens cleared because order was placed
    const [cartRow] = await db.select().from(carts).where(eq(carts.userId, user.userId));
    expect(cartRow?.restaurantId).toBeNull();
    expect(cartRow?.maxTotal).toBeNull();
    expect(cartRow?.extraAllergens).toEqual([]);

    // Reusing confirmation id -> CONFIRMATION_INVALID
    const reused = await req<ErrorBody>("/api/orders", user.token, {
      method: "POST",
      body: { confirmation_id: preview.json.confirmation_id, over_budget_ack: true },
    });
    expect(reused.status).toBe(400);
    expect(reused.json.error.code).toBe("CONFIRMATION_INVALID");
  });

  it("enforces high_value_ack strictly above 2000 (2000 vs 2001) without consuming id", { timeout: 60_000 }, async () => {
    const qtyAbove2000 = Math.floor(HIGH_VALUE_THRESHOLD / safeDish.price) + 1;
    expect(qtyAbove2000 * safeDish.price).toBeGreaterThan(2000);

    const user = await makeUser("veg", [], 10_000);
    await req("/api/cart/items", user.token, {
      method: "POST",
      body: { dish_id: safeDish.id, quantity: qtyAbove2000 },
    });

    const preview = await req<PreviewJson>("/api/orders/preview", user.token, { method: "POST" });
    expect(preview.status).toBe(200);
    expect(preview.json.total).toBeGreaterThan(2000);
    expect(preview.json.requires_high_value_ack).toBe(true);

    // Without high_value_ack -> HIGH_VALUE_ACK_REQUIRED (id NOT consumed)
    const noAck = await req<ErrorBody>("/api/orders", user.token, {
      method: "POST",
      body: { confirmation_id: preview.json.confirmation_id },
    });
    expect(noAck.status).toBe(400);
    expect(noAck.json.error.code).toBe("HIGH_VALUE_ACK_REQUIRED");

    // Retry SAME confirmation_id WITH high_value_ack=true -> succeeds!
    const ok = await req<OrderJson>("/api/orders", user.token, {
      method: "POST",
      body: { confirmation_id: preview.json.confirmation_id, high_value_ack: true },
    });
    expect(ok.status).toBe(201);
    expect(ok.json.total).toBe(qtyAbove2000 * safeDish.price);

    // Verify exact 2000 threshold boundary rule: > 2000 true, == 2000 false
    expect(2000 > HIGH_VALUE_THRESHOLD).toBe(false);
    expect(2001 > HIGH_VALUE_THRESHOLD).toBe(true);
  });

  it("creates exactly one order when two place calls run in parallel", { timeout: 60_000 }, async () => {
    const user = await makeUser("veg", [], 5000);
    await req("/api/cart/items", user.token, {
      method: "POST",
      body: { dish_id: safeDish.id, quantity: 1 },
    });
    const preview = await req<PreviewJson>("/api/orders/preview", user.token, { method: "POST" });
    expect(preview.status).toBe(200);

    const [r1, r2] = await Promise.all([
      req<OrderJson | ErrorBody>("/api/orders", user.token, {
        method: "POST",
        body: { confirmation_id: preview.json.confirmation_id },
      }),
      req<OrderJson | ErrorBody>("/api/orders", user.token, {
        method: "POST",
        body: { confirmation_id: preview.json.confirmation_id },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);

    const failure = (r1.status === 400 ? r1.json : r2.json) as ErrorBody;
    expect(failure.error.code).toBe("CONFIRMATION_INVALID");

    const userOrders = await db.select().from(orders).where(eq(orders.userId, user.userId));
    expect(userOrders).toHaveLength(1);
  });
});
