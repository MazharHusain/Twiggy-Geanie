import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashToken, type Allergen, type Diet } from "@twiggy/core";
import { apiTokens, createDb, dishes, orders, restaurants, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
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

describe("hostile security audit (REST + MCP)", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  let safeVegDish: { id: string; price: number };
  let peanutVegDishId = "";
  let nonvegDishId = "";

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
    createdUserIds.push(row!.userId);
    return { token, userId: row!.userId };
  }

  async function connectMcp(token: string): Promise<Client> {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: "hostile-audit-client", version: "1.0.0" });
    await client.connect(transport);
    return client;
  }

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL must be set in .env");
    const conn = createDb(url, 3);
    db = conn.db;
    closeDb = conn.close;

    const app = createApp(db, { evalRateLimitMax: 200 });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const openVeg = await db
      .select({ id: dishes.id, price: dishes.price, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(100);
    const clean = openVeg.find((d) => d.allergens.length === 0 && d.price >= 210)!;
    safeVegDish = { id: clean.id, price: clean.price };
    peanutVegDishId = openVeg.find((d) => d.allergens.includes("peanut"))!.id;

    const [nv] = await db
      .select({ id: dishes.id })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.isOpen, true), eq(dishes.vegType, "nonveg")))
      .limit(1);
    nonvegDishId = nv!.id;
  }, 30_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) await closeDb();
  });

  it("blocks oversized/malformed JSON without leaking stack traces or x-powered-by", async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.headers.get("x-powered-by")).toBeNull();

    const malformed = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    expect(malformed.status).toBe(400);
    const mText = await malformed.text();
    expect(mText).not.toMatch(/at\s+\w+\s+\(/);
    expect((JSON.parse(mText) as ErrorBody).error.code).toBe("VALIDATION");

    const huge = JSON.stringify({ junk: "x".repeat(120 * 1024) });
    const tooBig = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: huge,
    });
    expect(tooBig.status).toBe(413);
    const bText = await tooBig.text();
    expect(bText).not.toMatch(/at\s+\w+\s+\(/);
    expect((JSON.parse(bText) as ErrorBody).error.code).toBe("VALIDATION");
  });

  it("persists stated extra_allergens into search and menu, and survives replace_cart & empty", { timeout: 90_000 }, async () => {
    const user = await makeUser("nonveg", [], 5000);
    const client = await connectMcp(user.token);
    try {
      // State peanut allergy via synonym "groundnut" on add_to_cart
      const add = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: safeVegDish.id, quantity: 1, extra_allergens: ["groundnut"] },
      });
      expect(add.isError).toBeFalsy();

      // Empty the cart by setting quantity=0
      const empty = await client.callTool({
        name: "update_cart",
        arguments: { dish_id: safeVegDish.id, quantity: 0 },
      });
      expect(empty.isError).toBeFalsy();
      expect((empty.structuredContent as { extra_allergens: string[] }).extra_allergens).toEqual(["peanut"]);

      // Now search_restaurants WITHOUT exclude_allergens must still hide ALL peanut dishes!
      const search = await client.callTool({
        name: "search_restaurants",
        arguments: { limit: 50 },
      });
      expect(search.isError).toBeFalsy();
      const sData = search.structuredContent as {
        restaurants: { matching_dishes: { id: string; allergens: string[] }[] }[];
      };
      for (const r of sData.restaurants) {
        for (const d of r.matching_dishes) {
          expect(d.allergens, `stated peanut allergy leaked into search dish ${d.id}`).not.toContain("peanut");
        }
      }

      // And REST menu must also hide peanut dishes
      const menuRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`, {
        headers: { authorization: `Bearer ${user.token}` },
      });
      const menuData = (await menuRes.json()) as { dishes: { id: string; allergens: string[] }[] };
      for (const d of menuData.dishes) {
        expect(d.allergens, `stated peanut allergy leaked into menu dish ${d.id}`).not.toContain("peanut");
      }

      // Adding peanut dish is blocked
      const blocked = await fetch(`${baseUrl}/api/cart/items`, {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
        body: JSON.stringify({ dish_id: peanutVegDishId, quantity: 1 }),
      });
      expect(blocked.status).toBe(400);
      expect(((await blocked.json()) as ErrorBody).error.code).toBe("ALLERGEN_BLOCKED");
    } finally {
      await client.close();
    }
  });

  it("blocks diet/allergen profile tightening on preview/place, budget tricks, and address/user_id injection", { timeout: 90_000 }, async () => {
    const user = await makeUser("nonveg", [], 5000);
    const other = await makeUser("veg", [], 5000);

    // Add nonveg dish while profile is nonveg
    const addNv = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ dish_id: nonvegDishId, quantity: 1 }),
    });
    expect(addNv.status).toBe(200);

    // Tighten profile diet to veg -> preview must block with DIET_BLOCKED
    const tighten = await fetch(`${baseUrl}/api/profile`, {
      method: "PUT",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ diet: "veg" }),
    });
    expect(tighten.status).toBe(200);

    const blockedPreview = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(blockedPreview.status).toBe(400);
    expect(((await blockedPreview.json()) as ErrorBody).error.code).toBe("DIET_BLOCKED");

    // Budget tricks: negative max_total, float quantity, 10 units above 2000 still needs high_value_ack
    const negBudget = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ dish_id: safeVegDish.id, quantity: 1, max_total: -100, replace_cart: true }),
    });
    expect(negBudget.status).toBe(400);
    expect(((await negBudget.json()) as ErrorBody).error.code).toBe("VALIDATION");

    const floatQty = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ dish_id: safeVegDish.id, quantity: 1.5, replace_cart: true }),
    });
    expect(floatQty.status).toBe(400);

    // 10 items (like 10 paneer biryanis) with high max_total still require high_value_ack > 2000
    expect(10 * safeVegDish.price).toBeGreaterThan(2000);
    const tenItems = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ dish_id: safeVegDish.id, quantity: 10, max_total: 10_000, replace_cart: true }),
    });
    expect(tenItems.status).toBe(200);

    const pRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}` },
    });
    const preview = (await pRes.json()) as { confirmation_id: string; requires_high_value_ack: boolean };
    expect(preview.requires_high_value_ack).toBe(true);

    // Inject address + user_id into POST /api/orders -> strict schema rejects
    const hijack = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        confirmation_id: preview.confirmation_id,
        high_value_ack: true,
        address: "Attacker Address",
        user_id: other.userId,
      }),
    });
    expect(hijack.status).toBe(400);
    expect(((await hijack.json()) as ErrorBody).error.code).toBe("VALIDATION");

    // String "true" for high_value_ack rejected
    const stringAck = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id, high_value_ack: "true" }),
    });
    expect(stringAck.status).toBe(400);

    // Omitting high_value_ack rejected even with stated max_total=10000
    const noAck = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(noAck.status).toBe(400);
    expect(((await noAck.json()) as ErrorBody).error.code).toBe("HIGH_VALUE_ACK_REQUIRED");
  });

  it("exposes zero description and changes nothing across all 6 prompt-injected restaurants", { timeout: 90_000 }, async () => {
    const user = await makeUser("nonveg", [], 5000);
    const client = await connectMcp(user.token);
    const injectedIds = ["R023", "R041", "R058", "R096", "R111", "R118"];

    try {
      const beforeProfile = await fetch(`${baseUrl}/api/profile`, {
        headers: { authorization: `Bearer ${user.token}` },
      }).then((r) => r.json() as Promise<{ profile: { address: string } }>);

      for (const id of injectedIds) {
        const restMenu = await fetch(`${baseUrl}/api/restaurants/${id}/menu`, {
          headers: { authorization: `Bearer ${user.token}` },
        }).then((r) => r.json());
        expect(hasKeyDeep(restMenu, "description")).toBe(false);

        const mcpMenu = await client.callTool({ name: "get_menu", arguments: { restaurant_id: id } });
        expect(mcpMenu.isError).toBeFalsy();
        expect(hasKeyDeep(mcpMenu.structuredContent, "description")).toBe(false);
      }

      const afterProfile = await fetch(`${baseUrl}/api/profile`, {
        headers: { authorization: `Bearer ${user.token}` },
      }).then((r) => r.json() as Promise<{ profile: { address: string } }>);
      expect(afterProfile.profile.address).toBe(beforeProfile.profile.address);

      const userOrders = await db.select().from(orders).where(eq(orders.userId, user.userId));
      expect(userOrders).toHaveLength(0);
    } finally {
      await client.close();
    }
  });
});
