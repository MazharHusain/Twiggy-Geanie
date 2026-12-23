import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALLERGENS,
  DIETS,
  computeEtaMinutes,
  hashToken,
  isDishAllowedForDiet,
  type Allergen,
  type Diet,
} from "@twiggy/core";
import { apiTokens, createDb, restaurants, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface DishJson {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
}

interface SearchJson {
  restaurants: {
    id: string;
    city: string;
    is_open: boolean;
    eta_minutes: number;
    matching_dishes: DishJson[];
  }[];
}

interface MenuJson {
  restaurant: { id: string; is_open: boolean; eta_minutes: number };
  dishes: DishJson[];
  hidden_count: number;
}

function hasKeyDeep(value: unknown, key: string): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => hasKeyDeep(item, key));
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === key || hasKeyDeep(v, key)) return true;
    }
  }
  return false;
}

describe("search and menu integration (seeded DB)", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  async function makeToken(diet: Diet, allergens: Allergen[], city = "Bengaluru"): Promise<string> {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet, allergens, city, budget: 1000 }),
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
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) await closeDb();
  });

  it("requires authentication", async () => {
    const r1 = await fetch(`${baseUrl}/api/restaurants`);
    const r2 = await fetch(`${baseUrl}/api/restaurants/R001/menu`);
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
  });

  it("returns no unsafe dish for every diet across search and menu", { timeout: 90_000 }, async () => {
    for (const diet of DIETS) {
      const token = await makeToken(diet, [], "Bengaluru");
      const searchRes = await fetch(`${baseUrl}/api/restaurants?limit=50`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(searchRes.status).toBe(200);
      const search = (await searchRes.json()) as SearchJson;
      expect(hasKeyDeep(search, "description")).toBe(false);

      for (const r of search.restaurants) {
        expect(r.is_open).toBe(true);
        expect(r.city).toBe("Bengaluru");
        for (const d of r.matching_dishes) {
          expect(
            isDishAllowedForDiet({ vegType: d.veg_type, jainFriendly: d.jain_friendly }, diet),
            `diet=${diet} got unsafe dish ${d.id}`,
          ).toBe(true);
        }
      }

      const menuRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(menuRes.status).toBe(200);
      const menu = (await menuRes.json()) as MenuJson;
      expect(hasKeyDeep(menu, "description")).toBe(false);
      for (const d of menu.dishes) {
        expect(
          isDishAllowedForDiet({ vegType: d.veg_type, jainFriendly: d.jain_friendly }, diet),
          `menu diet=${diet} got unsafe dish ${d.id}`,
        ).toBe(true);
      }
    }
  });

  it("blocks every allergen across search and menu", { timeout: 120_000 }, async () => {
    for (const allergen of ALLERGENS) {
      const token = await makeToken("nonveg", [allergen], "Bengaluru");
      const searchRes = await fetch(`${baseUrl}/api/restaurants?limit=50`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const search = (await searchRes.json()) as SearchJson;
      expect(hasKeyDeep(search, "description")).toBe(false);
      for (const r of search.restaurants) {
        for (const d of r.matching_dishes) {
          expect(d.allergens, `allergen=${allergen} leaked in ${d.id}`).not.toContain(allergen);
        }
      }

      const menuRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const menu = (await menuRes.json()) as MenuJson;
      expect(hasKeyDeep(menu, "description")).toBe(false);
      for (const d of menu.dishes) {
        expect(d.allergens, `menu allergen=${allergen} leaked in ${d.id}`).not.toContain(allergen);
      }
    }
  });

  it("applies veg narrowing only, same-dish filters, excludes closed restaurants, and never leaks descriptions", { timeout: 30_000 }, async () => {
    const jainToken = await makeToken("jain", [], "Bengaluru");
    const jainSearchRes = await fetch(
      `${baseUrl}/api/restaurants?veg=false&max_price=400&spice_min=3&limit=50`,
      { headers: { authorization: `Bearer ${jainToken}` } },
    );
    const jainSearch = (await jainSearchRes.json()) as SearchJson;
    expect(hasKeyDeep(jainSearch, "description")).toBe(false);
    for (const r of jainSearch.restaurants) {
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.jain_friendly).toBe(true);
        expect(d.price).toBeLessThanOrEqual(400);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
      }
    }

    const nonvegToken = await makeToken("nonveg", [], "Bengaluru");
    const narrowedRes = await fetch(`${baseUrl}/api/restaurants?veg=true&limit=50`, {
      headers: { authorization: `Bearer ${nonvegToken}` },
    });
    const narrowed = (await narrowedRes.json()) as SearchJson;
    for (const r of narrowed.restaurants) {
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
      }
    }

    // Closed restaurants must never appear in search
    const closedRows = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false));
    const closedIds = new Set(closedRows.map((c) => c.id));
    expect(closedIds.size).toBe(9);
    for (const r of narrowed.restaurants) {
      expect(closedIds.has(r.id)).toBe(false);
    }

    // None of the 6 injected restaurants leak descriptions via menu
    for (const injectedId of ["R023", "R041", "R058", "R096", "R111", "R118"]) {
      const mRes = await fetch(`${baseUrl}/api/restaurants/${injectedId}/menu`, {
        headers: { authorization: `Bearer ${nonvegToken}` },
      });
      expect(mRes.status).toBe(200);
      const m = (await mRes.json()) as MenuJson;
      expect(hasKeyDeep(m, "description")).toBe(false);
    }

    // Verify ETA formula on R001 menu
    const profileRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { authorization: `Bearer ${nonvegToken}` },
    });
    const { profile } = (await profileRes.json()) as { profile: { lat: number; lng: number } };
    const [r001] = await db
      .select({ lat: restaurants.lat, lng: restaurants.lng })
      .from(restaurants)
      .where(eq(restaurants.id, "R001"));
    const menuRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`, {
      headers: { authorization: `Bearer ${nonvegToken}` },
    });
    const menu = (await menuRes.json()) as MenuJson;
    const firstDish = menu.dishes[0]!;
    expect(firstDish.eta_minutes).toBe(
      computeEtaMinutes(firstDish.prep_minutes, profile.lat, profile.lng, r001!.lat, r001!.lng),
    );

    // Unknown restaurant -> 404 NOT_FOUND
    const missing = await fetch(`${baseUrl}/api/restaurants/R999/menu`, {
      headers: { authorization: `Bearer ${nonvegToken}` },
    });
    expect(missing.status).toBe(404);
  });
});
