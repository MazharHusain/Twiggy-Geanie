import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { and, eq, inArray, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashToken, type Allergen, type Diet } from "@twiggy/core";
import { apiTokens, createDb, dishes, restaurants, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
}

interface CartJson {
  restaurant: { id: string; is_open: boolean } | null;
  items: { dish_id: string; quantity: number; price: number; line_total: number; allergens: string[] }[];
  total: number;
  eta_minutes: number | null;
  version: number;
  extra_allergens: string[];
  max_total: number | null;
  default_budget: number;
  warnings: string[];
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

describe("cart integration (seeded DB)", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  let openRest1Id = "";
  let openRest2Id = "";
  let closedDishId = "";
  let safeVegDish: { id: string; price: number; restaurantId: string };
  let safeVegDish2: { id: string; price: number; restaurantId: string };
  let nonvegDishId = "";
  let peanutDishId = "";
  let otherRestVegDishId = "";

  async function makeToken(diet: Diet, allergens: Allergen[], budget = 500): Promise<string> {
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
    if (row) createdUserIds.push(row.userId);
    return token;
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

    // Discover real seeded fixtures dynamically
    const openRests = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true)))
      .limit(2);
    openRest1Id = openRests[0]!.id;
    openRest2Id = openRests[1]!.id;

    const [closedRest] = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    const [cDish] = await db
      .select({ id: dishes.id })
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRest!.id))
      .limit(1);
    closedDishId = cDish!.id;

    const rest1Dishes = await db
      .select({
        id: dishes.id,
        restaurantId: dishes.restaurantId,
        vegType: dishes.vegType,
        allergens: dishes.allergens,
        price: dishes.price,
      })
      .from(dishes)
      .where(eq(dishes.restaurantId, openRest1Id));

    const cleanVeg = rest1Dishes.filter((d) => d.vegType === "veg" && d.allergens.length === 0);
    safeVegDish = { id: cleanVeg[0]!.id, price: cleanVeg[0]!.price, restaurantId: openRest1Id };
    safeVegDish2 = { id: cleanVeg[1]!.id, price: cleanVeg[1]!.price, restaurantId: openRest1Id };

    const allOpenDishes = await db
      .select({
        id: dishes.id,
        restaurantId: dishes.restaurantId,
        vegType: dishes.vegType,
        allergens: dishes.allergens,
      })
      .from(dishes)
      .where(eq(dishes.restaurantId, openRest1Id));

    nonvegDishId = allOpenDishes.find((d) => d.vegType === "nonveg")?.id ?? "";
    if (!nonvegDishId) {
      const [nv] = await db
        .select({ id: dishes.id })
        .from(dishes)
        .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(and(eq(restaurants.isOpen, true), eq(dishes.vegType, "nonveg")))
        .limit(1);
      nonvegDishId = nv!.id;
    }

    const [pn] = await db
      .select({ id: dishes.id, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(200)
      .then((rows) => rows.filter((r) => r.allergens.includes("peanut")));
    peanutDishId = pn!.id;

    const r2Candidates = await db
      .select({ id: dishes.id, restaurantId: dishes.restaurantId, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(
        and(
          eq(restaurants.city, "Bengaluru"),
          eq(restaurants.isOpen, true),
          ne(restaurants.id, openRest1Id),
          eq(dishes.vegType, "veg"),
        ),
      )
      .limit(100);
    const r2Veg = r2Candidates.find((r) => r.allergens.length === 0)!;
    openRest2Id = r2Veg.restaurantId;
    otherRestVegDishId = r2Veg.id;
  }, 30_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) await closeDb();
  });

  it("requires authentication on cart routes", async () => {
    expect((await fetch(`${baseUrl}/api/cart`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/cart/items`, { method: "POST" })).status).toBe(401);
  });

  it("blocks diet, allergen, closed restaurant, and invalid quantity without mutating cart", { timeout: 60_000 }, async () => {
    const token = await makeToken("veg", ["peanut"], 1000);

    const initial = await req<CartJson>("/api/cart", token);
    expect(initial.status).toBe(200);
    expect(initial.json.items).toEqual([]);
    const startVersion = initial.json.version;

    // Closed restaurant
    const closed = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: closedDishId, quantity: 1 },
    });
    expect(closed.status).toBe(400);
    expect(closed.json.error.code).toBe("RESTAURANT_CLOSED");

    // Diet blocked
    const dietBlocked = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: nonvegDishId, quantity: 1 },
    });
    expect(dietBlocked.status).toBe(400);
    expect(dietBlocked.json.error.code).toBe("DIET_BLOCKED");

    // Allergen blocked
    const allergenBlocked = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: peanutDishId, quantity: 1 },
    });
    expect(allergenBlocked.status).toBe(400);
    expect(allergenBlocked.json.error.code).toBe("ALLERGEN_BLOCKED");

    // Quantity out of bounds
    const badQty = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: safeVegDish.id, quantity: 51 },
    });
    expect(badQty.status).toBe(400);
    expect(badQty.json.error.code).toBe("VALIDATION");

    // Cart remains untouched
    const after = await req<CartJson>("/api/cart", token);
    expect(after.json.items).toEqual([]);
    expect(after.json.version).toBe(startVersion);
  });

  it("enforces max_total, extra_allergens, mixed restaurant, replace_cart, warnings, and reset on empty", { timeout: 60_000 }, async () => {
    const token = await makeToken("veg", [], 100);

    // Add 1 safe dish with stated max_total covering 1 unit but not 2
    const limit = safeVegDish.price;
    const added = await req<CartJson>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: safeVegDish.id, quantity: 1, max_total: limit, extra_allergens: ["groundnut"] },
    });
    expect(added.status).toBe(200);
    expect(hasKeyDeep(added.json, "description")).toBe(false);
    expect(added.json.max_total).toBe(limit);
    expect(added.json.extra_allergens).toEqual(["peanut"]);
    expect(added.json.total).toBe(safeVegDish.price);
    const v1 = added.json.version;

    // Exceeding stated max_total on update -> OVER_BUDGET, cart unchanged
    const overUpdate = await req<ErrorBody>(`/api/cart/items/${safeVegDish.id}`, token, {
      method: "PATCH",
      body: { quantity: 2 },
    });
    expect(overUpdate.status).toBe(400);
    expect(overUpdate.json.error.code).toBe("OVER_BUDGET");

    // Raising max_total without replace_cart -> VALIDATION
    const raise = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: safeVegDish2.id, quantity: 1, max_total: limit + 500 },
    });
    expect(raise.status).toBe(400);
    expect(raise.json.error.code).toBe("VALIDATION");

    // Mixed restaurant without replace_cart -> MIXED_RESTAURANT
    const mixed = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: otherRestVegDishId, quantity: 1 },
    });
    expect(mixed.status).toBe(409);
    expect(mixed.json.error.code).toBe("MIXED_RESTAURANT");

    // Confirm version did not bump on any blocked call
    const stillV1 = await req<CartJson>("/api/cart", token);
    expect(stillV1.json.version).toBe(v1);
    expect(stillV1.json.items).toHaveLength(1);

    // Replace cart with restaurant 2 and no max_total:
    // - max_total clears (exceeding default_budget=100 is allowed with warning)
    // - extra_allergens SURVIVE replace_cart (union only until an order is placed)
    const replaced = await req<CartJson>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: otherRestVegDishId, quantity: 1, replace_cart: true },
    });
    expect(replaced.status).toBe(200);
    expect(replaced.json.restaurant?.id).toBe(openRest2Id);
    expect(replaced.json.max_total).toBeNull();
    expect(replaced.json.extra_allergens).toEqual(["peanut"]);
    expect(replaced.json.version).toBe(v1 + 1);
    if (replaced.json.total > 100) {
      expect(replaced.json.warnings.length).toBeGreaterThan(0);
    }

    // Peanut dish is STILL blocked after replace_cart
    const stillBlockedAfterReplace = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: peanutDishId, quantity: 1, replace_cart: true },
    });
    expect(stillBlockedAfterReplace.status).toBe(400);
    expect(stillBlockedAfterReplace.json.error.code).toBe("ALLERGEN_BLOCKED");

    // PATCH quantity=0 removes the last item: clears restaurant and max_total, keeps extra_allergens
    const emptied = await req<CartJson>(`/api/cart/items/${otherRestVegDishId}`, token, {
      method: "PATCH",
      body: { quantity: 0 },
    });
    expect(emptied.status).toBe(200);
    expect(emptied.json.items).toEqual([]);
    expect(emptied.json.restaurant).toBeNull();
    expect(emptied.json.max_total).toBeNull();
    expect(emptied.json.extra_allergens).toEqual(["peanut"]);
    expect(emptied.json.version).toBe(v1 + 2);

    // Peanut dish is STILL blocked after emptying the cart
    const stillBlockedAfterEmpty = await req<ErrorBody>("/api/cart/items", token, {
      method: "POST",
      body: { dish_id: peanutDishId, quantity: 1 },
    });
    expect(stillBlockedAfterEmpty.status).toBe(400);
    expect(stillBlockedAfterEmpty.json.error.code).toBe("ALLERGEN_BLOCKED");
  });

  it("serializes concurrent cart updates safely without losing increments", { timeout: 60_000 }, async () => {
    const token = await makeToken("veg", [], 5000);

    const [r1, r2] = await Promise.all([
      req<CartJson>("/api/cart/items", token, {
        method: "POST",
        body: { dish_id: safeVegDish.id, quantity: 2 },
      }),
      req<CartJson>("/api/cart/items", token, {
        method: "POST",
        body: { dish_id: safeVegDish.id, quantity: 3 },
      }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const final = await req<CartJson>("/api/cart", token);
    expect(final.status).toBe(200);
    expect(final.json.items).toHaveLength(1);
    expect(final.json.items[0]?.quantity).toBe(5);
    expect(final.json.version).toBe(3); // started at 1, two serialized updates -> 3
  });
});
