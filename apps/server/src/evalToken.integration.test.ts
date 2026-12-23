import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVAL_TOKEN_TTL_MS, getCityCenter, hashToken } from "@twiggy/core";
import { apiTokens, createDb, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
}

interface EvalTokenBody {
  token: string;
}

interface ProfileBody {
  profile: {
    diet: string;
    allergens: string[];
    city: string;
    address: string;
    lat: number;
    lng: number;
    default_budget: number;
  };
}

describe("POST /api/eval/token integration", () => {
  const createdUserIds: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  async function req<T>(
    urlPath: string,
    init: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; json: T }> {
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if (init.token) headers["authorization"] = `Bearer ${init.token}`;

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
    if (!url) {
      throw new Error("DATABASE_URL must be set in .env to run integration tests");
    }
    const conn = createDb(url, 3);
    db = conn.db;
    closeDb = conn.close;

    const app = createApp(db, { trustProxy: 1 });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (db && createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (closeDb) {
      await closeDb();
    }
  });

  it("creates a fresh user per call with 24h hashed token and authenticates GET /api/profile", { timeout: 20_000 }, async () => {
    const r1 = await req<EvalTokenBody>("/api/eval/token", {
      method: "POST",
      body: { diet: "eggetarian", allergens: [], city: "bengaluru", budget: 500 },
    });
    expect(r1.status).toBe(201);
    expect(typeof r1.json.token).toBe("string");
    expect(r1.json.token.length).toBeGreaterThan(20);

    const [t1Row] = await db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(r1.json.token)));
    expect(t1Row).toBeDefined();
    createdUserIds.push(t1Row!.userId);

    const ttlMs = t1Row!.expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(EVAL_TOKEN_TTL_MS - 60_000);
    expect(ttlMs).toBeLessThanOrEqual(EVAL_TOKEN_TTL_MS + 60_000);

    // Raw token must NOT exist in api_tokens
    const [rawRow] = await db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, r1.json.token));
    expect(rawRow).toBeUndefined();

    // Token authenticates GET /api/profile with city centre coordinates
    const center = await getCityCenter(db, "Bengaluru");
    const p1 = await req<ProfileBody>("/api/profile", { token: r1.json.token });
    expect(p1.status).toBe(200);
    expect(p1.json.profile.diet).toBe("eggetarian");
    expect(p1.json.profile.allergens).toEqual([]);
    expect(p1.json.profile.city).toBe("Bengaluru");
    expect(p1.json.profile.default_budget).toBe(500);
    expect(p1.json.profile.lat).toBeCloseTo(center.lat, 5);
    expect(p1.json.profile.lng).toBeCloseTo(center.lng, 5);

    // Second call creates a DIFFERENT fresh user
    const r2 = await req<EvalTokenBody>("/api/eval/token", {
      method: "POST",
      body: { diet: "veg", allergens: ["groundnut"], city: "Mumbai", budget: 350 },
    });
    expect(r2.status).toBe(201);
    const [t2Row] = await db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(r2.json.token)));
    expect(t2Row).toBeDefined();
    createdUserIds.push(t2Row!.userId);
    expect(t2Row!.userId).not.toBe(t1Row!.userId);
  });

  it("rejects unknown diet, allergen, or city with clear VALIDATION errors", async () => {
    const badDiet = await req<ErrorBody>("/api/eval/token", {
      method: "POST",
      body: { diet: "paleo", allergens: [], city: "Bengaluru", budget: 500 },
    });
    expect(badDiet.status).toBe(400);
    expect(badDiet.json.error.code).toBe("VALIDATION");
    expect(badDiet.json.error.message).toMatch(/diet/i);

    const badAllergen = await req<ErrorBody>("/api/eval/token", {
      method: "POST",
      body: { diet: "veg", allergens: ["moonstone"], city: "Bengaluru", budget: 500 },
    });
    expect(badAllergen.status).toBe(400);
    expect(badAllergen.json.error.code).toBe("VALIDATION");
    expect(badAllergen.json.error.message).toMatch(/allergen/i);

    const badCity = await req<ErrorBody>("/api/eval/token", {
      method: "POST",
      body: { diet: "veg", allergens: [], city: "Narnia", budget: 500 },
    });
    expect(badCity.status).toBe(400);
    expect(badCity.json.error.code).toBe("VALIDATION");
    expect(badCity.json.error.message).toMatch(/city/i);
  });

  it("rate limits per client IP safely behind one trusted proxy hop", async () => {
    const limitedApp = createApp(db, {
      evalRateLimitMax: 2,
      evalRateLimitWindowMs: 60_000,
      trustProxy: 1,
    });
    const limitedServer = await new Promise<Server>((resolve) => {
      const s = limitedApp.listen(0, () => resolve(s));
    });
    try {
      const port = (limitedServer.address() as AddressInfo).port;
      // Vary the leftmost (spoofable) X-Forwarded-For entry while keeping the rightmost proxy hop constant
      const hit = (spoofedPrefix: string) =>
        fetch(`http://127.0.0.1:${port}/api/eval/token`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `${spoofedPrefix}, 203.0.113.10`,
          },
          body: JSON.stringify({ diet: "invalid", allergens: [], city: "Bengaluru", budget: 500 }),
        });

      const r1 = await hit("10.0.0.1");
      const r2 = await hit("10.0.0.2");
      const r3 = await hit("10.0.0.3");
      expect(r1.status).toBe(400);
      expect(r2.status).toBe(400);
      expect(r3.status).toBe(429);
      const body = (await r3.json()) as ErrorBody;
      expect(body.error.code).toBe("RATE_LIMITED");
    } finally {
      await new Promise<void>((resolve) => limitedServer.close(() => resolve()));
    }
  });
});
