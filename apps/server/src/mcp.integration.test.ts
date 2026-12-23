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
import { apiTokens, createDb, dishes, restaurants, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

function hasKeyDeep(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasKeyDeep(item, key));
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === key || hasKeyDeep(v, key)) return true;
    }
  }
  return false;
}

describe("MCP server (/mcp) integration with real MCP client", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;
  let safeVegDishId = "";
  let peanutVegDishId = "";
  let nonvegDishId = "";

  async function makeUser(diet: Diet, allergens: Allergen[], budget = 2000): Promise<string> {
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

  async function connectClient(token: string): Promise<Client> {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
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
      .select({ id: dishes.id, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(100);
    safeVegDishId = openVeg.find((d) => d.allergens.length === 0)!.id;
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

  it("rejects missing and wrong bearer tokens with 401", async () => {
    const noAuth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(noAuth.status).toBe(401);

    const wrongAuth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer totally-invalid-token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(wrongAuth.status).toBe(401);

    const getNoAuth = await fetch(`${baseUrl}/mcp`);
    expect(getNoAuth.status).toBe(401);
  });

  it("lists all 5 tools with schemas, executes them via real MCP client, isolates users, and leaks no descriptions", { timeout: 90_000 }, async () => {
    const tokenA = await makeUser("veg", ["peanut"], 5000);
    const tokenB = await makeUser("veg", [], 5000);

    const clientA = await connectClient(tokenA);
    const clientB = await connectClient(tokenB);

    try {
      const listed = await clientA.listTools();
      const toolNames = listed.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "update_cart",
        "view_cart",
      ]);

      for (const tool of listed.tools) {
        expect(tool.inputSchema).toBeDefined();
        expect(tool.outputSchema).toBeDefined();
        expect(tool.description).toMatch(/explicit yes/i);
        expect(tool.description).toMatch(/data/i);
      }

      const orderTools = listed.tools.filter((t) =>
        ["preview_order", "place_order", "track_order", "cancel_order"].includes(t.name),
      );
      for (const tool of orderTools) {
        expect(tool.description).toMatch(/high_value_ack/i);
        expect(tool.description).toMatch(/over_budget_ack/i);
      }

      // 1. search_restaurants
      const searchRes = await clientA.callTool({
        name: "search_restaurants",
        arguments: { limit: 5 },
      });
      expect(searchRes.isError).toBeFalsy();
      expect(searchRes.structuredContent).toBeDefined();
      expect(hasKeyDeep(searchRes.structuredContent, "description")).toBe(false);
      const searchData = searchRes.structuredContent as {
        restaurants: { id: string; matching_dishes: { allergens: string[]; veg_type: string }[] }[];
      };
      expect(searchData.restaurants.length).toBeGreaterThan(0);
      for (const r of searchData.restaurants) {
        for (const d of r.matching_dishes) {
          expect(d.veg_type).toBe("veg");
          expect(d.allergens).not.toContain("peanut");
        }
      }

      // 2. get_menu (check injected restaurant R023 has no description)
      const menuRes = await clientA.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R023" },
      });
      expect(menuRes.isError).toBeFalsy();
      expect(hasKeyDeep(menuRes.structuredContent, "description")).toBe(false);
      const menuData = menuRes.structuredContent as { dishes: unknown[]; hidden_count: number };
      expect(typeof menuData.hidden_count).toBe("number");

      // Core error as tool error: unknown restaurant -> NOT_FOUND
      const missingMenu = await clientA.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R999" },
      });
      expect(missingMenu.isError).toBe(true);
      const missingErr = JSON.parse((missingMenu.content as { type: string; text: string }[])[0]!.text) as {
        error: { code: string };
      };
      expect(missingErr.error.code).toBe("NOT_FOUND");

      // Core error as tool error: ALLERGEN_BLOCKED & DIET_BLOCKED
      const allergenErrRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: peanutVegDishId, quantity: 1 },
      });
      expect(allergenErrRes.isError).toBe(true);
      expect(
        JSON.parse((allergenErrRes.content as { type: string; text: string }[])[0]!.text).error.code,
      ).toBe("ALLERGEN_BLOCKED");

      const dietErrRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: nonvegDishId, quantity: 1 },
      });
      expect(dietErrRes.isError).toBe(true);
      expect(
        JSON.parse((dietErrRes.content as { type: string; text: string }[])[0]!.text).error.code,
      ).toBe("DIET_BLOCKED");

      // 3. add_to_cart (user A)
      const addRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: safeVegDishId, quantity: 1 },
      });
      expect(addRes.isError).toBeFalsy();
      expect(hasKeyDeep(addRes.structuredContent, "description")).toBe(false);
      expect((addRes.structuredContent as { items: { quantity: number }[] }).items[0]?.quantity).toBe(1);

      // 4. update_cart (user A: 1 -> 2)
      const updRes = await clientA.callTool({
        name: "update_cart",
        arguments: { dish_id: safeVegDishId, quantity: 2 },
      });
      expect(updRes.isError).toBeFalsy();
      expect((updRes.structuredContent as { items: { quantity: number }[] }).items[0]?.quantity).toBe(2);

      // 5. view_cart (user A sees 2; user B sees empty cart — strict isolation)
      const viewA = await clientA.callTool({ name: "view_cart", arguments: {} });
      expect(viewA.isError).toBeFalsy();
      expect((viewA.structuredContent as { items: { quantity: number }[] }).items[0]?.quantity).toBe(2);

      const viewB = await clientB.callTool({ name: "view_cart", arguments: {} });
      expect(viewB.isError).toBeFalsy();
      expect((viewB.structuredContent as { items: unknown[] }).items).toEqual([]);
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });

  it("places a full order, enforces invalid/reused confirmation, both acks, and user isolation", { timeout: 120_000 }, async () => {
    const parseErrCode = (res: Awaited<ReturnType<Client["callTool"]>>): string =>
      JSON.parse((res.content as { type: string; text: string }[])[0]!.text).error.code;

    // Pick a veg allergen-free dish with price in 200..400 for clean high-value & over-budget testing
    const [dishRow] = await db
      .select({ id: dishes.id, price: dishes.price, allergens: dishes.allergens })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.vegType, "veg")))
      .limit(100)
      .then((rows) => rows.filter((d) => d.allergens.length === 0 && d.price >= 200 && d.price <= 400));
    const qtyForHighValue = Math.floor(2000 / dishRow!.price) + 1;

    // User A has low default_budget=50 so both over_budget_ack and high_value_ack trigger above 2000
    const tokenA = await makeUser("veg", [], 50);
    const tokenB = await makeUser("veg", [], 5000);
    const clientA = await connectClient(tokenA);
    const clientB = await connectClient(tokenB);

    try {
      // Invalid confirmation id -> CONFIRMATION_INVALID
      const invalidPlace = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: "invalid-id" },
      });
      expect(invalidPlace.isError).toBe(true);
      expect(parseErrCode(invalidPlace)).toBe("CONFIRMATION_INVALID");

      // Add qty pushing total > 2000 (and > default_budget=50)
      const add = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: dishRow!.id, quantity: qtyForHighValue },
      });
      expect(add.isError).toBeFalsy();

      // preview_order -> requires both acks
      const preview = await clientA.callTool({ name: "preview_order", arguments: {} });
      expect(preview.isError).toBeFalsy();
      expect(hasKeyDeep(preview.structuredContent, "description")).toBe(false);
      const previewData = preview.structuredContent as {
        confirmation_id: string;
        total: number;
        requires_high_value_ack: boolean;
        requires_over_budget_ack: boolean;
      };
      expect(previewData.total).toBeGreaterThan(2000);
      expect(previewData.requires_high_value_ack).toBe(true);
      expect(previewData.requires_over_budget_ack).toBe(true);

      // Missing high_value_ack -> HIGH_VALUE_ACK_REQUIRED (id NOT consumed)
      const noHighAck = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: previewData.confirmation_id, over_budget_ack: true },
      });
      expect(noHighAck.isError).toBe(true);
      expect(parseErrCode(noHighAck)).toBe("HIGH_VALUE_ACK_REQUIRED");

      // Missing over_budget_ack -> OVER_BUDGET_ACK_REQUIRED (id NOT consumed)
      const noBudgetAck = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: previewData.confirmation_id, high_value_ack: true },
      });
      expect(noBudgetAck.isError).toBe(true);
      expect(parseErrCode(noBudgetAck)).toBe("OVER_BUDGET_ACK_REQUIRED");

      // Both acks true -> order PLACED
      const placed = await clientA.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: previewData.confirmation_id,
          high_value_ack: true,
          over_budget_ack: true,
        },
      });
      expect(placed.isError).toBeFalsy();
      expect(hasKeyDeep(placed.structuredContent, "description")).toBe(false);
      const placedData = placed.structuredContent as { order_id: string; status: string };
      expect(placedData.status).toBe("PLACED");

      // Reused confirmation id -> CONFIRMATION_INVALID
      const reused = await clientA.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: previewData.confirmation_id,
          high_value_ack: true,
          over_budget_ack: true,
        },
      });
      expect(reused.isError).toBe(true);
      expect(parseErrCode(reused)).toBe("CONFIRMATION_INVALID");

      // track_order by A -> PLACED
      const trackA = await clientA.callTool({
        name: "track_order",
        arguments: { order_id: placedData.order_id },
      });
      expect(trackA.isError).toBeFalsy();
      expect(hasKeyDeep(trackA.structuredContent, "description")).toBe(false);
      expect((trackA.structuredContent as { status: string }).status).toBe("PLACED");

      // User B cannot track or cancel A's order -> NOT_FOUND
      const trackB = await clientB.callTool({
        name: "track_order",
        arguments: { order_id: placedData.order_id },
      });
      expect(trackB.isError).toBe(true);
      expect(parseErrCode(trackB)).toBe("NOT_FOUND");

      const cancelB = await clientB.callTool({
        name: "cancel_order",
        arguments: { order_id: placedData.order_id },
      });
      expect(cancelB.isError).toBe(true);
      expect(parseErrCode(cancelB)).toBe("NOT_FOUND");

      // cancel_order by A -> CANCELLED
      const cancelA = await clientA.callTool({
        name: "cancel_order",
        arguments: { order_id: placedData.order_id },
      });
      expect(cancelA.isError).toBeFalsy();
      expect((cancelA.structuredContent as { status: string }).status).toBe("CANCELLED");
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });
});
