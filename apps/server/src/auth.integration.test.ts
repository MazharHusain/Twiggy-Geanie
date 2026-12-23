import crypto from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashToken } from "@twiggy/core";
import { apiTokens, createDb, users, type Database } from "@twiggy/db";
import { createApp } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface ErrorBody {
  error: { code: string; message: string };
}

interface AuthBody {
  token: string;
  expires_at: string;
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

interface ProfileBody {
  profile: AuthBody["profile"];
}

describe("auth and profile integration", () => {
  const createdEmails: string[] = [];
  let db: Database;
  let closeDb: () => Promise<void>;
  let server: Server;
  let baseUrl: string;

  const runId = crypto.randomUUID().slice(0, 8);
  const emailA = `test-a-${runId}@test.twiggy.local`;
  const emailB = `test-b-${runId}@test.twiggy.local`;
  const passwordA = `PassA-${crypto.randomBytes(6).toString("hex")}`;
  const passwordB = `PassB-${crypto.randomBytes(6).toString("hex")}`;

  let tokenA = "";
  let tokenB = "";

  async function req<T>(
    urlPath: string,
    init: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<{ status: number; json: T }> {
    const headers: Record<string, string> = {};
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

    const app = createApp(db, { authRateLimitMax: 20, authRateLimitWindowMs: 60_000 });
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
    if (db && createdEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdEmails));
    }
    if (closeDb) {
      await closeDb();
    }
  });

  it("signs up user A and user B, storing only password and token hashes", { timeout: 20_000 }, async () => {
    createdEmails.push(emailA, emailB);

    const signupA = await req<AuthBody>("/api/auth/signup", {
      method: "POST",
      body: {
        email: emailA,
        password: passwordA,
        diet: "eggetarian",
        allergens: ["groundnut", "milk"],
        city: "bengaluru",
        address: "100 MG Road",
        default_budget: 600,
      },
    });
    expect(signupA.status).toBe(201);
    expect(signupA.json.token.length).toBeGreaterThan(20);
    expect(signupA.json.profile.diet).toBe("eggetarian");
    expect(signupA.json.profile.allergens).toEqual(["peanut", "dairy"]);
    expect(signupA.json.profile.city).toBe("Bengaluru");
    expect(signupA.json.profile.address).toBe("100 MG Road");
    expect(signupA.json.profile.default_budget).toBe(600);
    tokenA = signupA.json.token;

    const [userARow] = await db.select().from(users).where(eq(users.email, emailA));
    expect(userARow?.passwordHash).toBeTruthy();
    expect(userARow?.passwordHash).not.toBe(passwordA);

    const [rawTokenRow] = await db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, tokenA));
    expect(rawTokenRow).toBeUndefined();

    const [hashedTokenRow] = await db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(tokenA)));
    expect(hashedTokenRow?.userId).toBe(userARow?.id);

    const signupB = await req<AuthBody>("/api/auth/signup", {
      method: "POST",
      body: {
        email: emailB,
        password: passwordB,
        diet: "jain",
        allergens: ["cashew"],
        city: "Mumbai",
        address: "200 Marine Drive",
        default_budget: 450,
      },
    });
    expect(signupB.status).toBe(201);
    expect(signupB.json.profile.diet).toBe("jain");
    expect(signupB.json.profile.allergens).toEqual(["tree_nut"]);
    tokenB = signupB.json.token;
  });

  it("rejects duplicate email, invalid diet, and unknown allergen", async () => {
    const dup = await req<ErrorBody>("/api/auth/signup", {
      method: "POST",
      body: { email: emailA, password: passwordA },
    });
    expect(dup.status).toBe(409);

    const badDiet = await req<ErrorBody>("/api/auth/signup", {
      method: "POST",
      body: { email: `bad-${runId}@test.twiggy.local`, password: "Password123!", diet: "keto" },
    });
    expect(badDiet.status).toBe(400);
    expect(badDiet.json.error.code).toBe("VALIDATION");

    const badAllergen = await req<ErrorBody>("/api/auth/signup", {
      method: "POST",
      body: {
        email: `bad2-${runId}@test.twiggy.local`,
        password: "Password123!",
        allergens: ["kryptonite"],
      },
    });
    expect(badAllergen.status).toBe(400);
    expect(badAllergen.json.error.code).toBe("VALIDATION");
  });

  it("logs in with valid credentials and rejects wrong password", async () => {
    const ok = await req<AuthBody>("/api/auth/login", {
      method: "POST",
      body: { email: emailA, password: passwordA },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.token.length).toBeGreaterThan(20);
    expect(ok.json.profile.diet).toBe("eggetarian");

    const bad = await req<ErrorBody>("/api/auth/login", {
      method: "POST",
      body: { email: emailA, password: "wrong-password" },
    });
    expect(bad.status).toBe(401);
    expect(bad.json.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects missing, invalid, and expired tokens", async () => {
    const missing = await req<ErrorBody>("/api/profile");
    expect(missing.status).toBe(401);
    expect(missing.json.error.code).toBe("UNAUTHORIZED");

    const invalid = await req<ErrorBody>("/api/profile", { token: "not-a-real-token" });
    expect(invalid.status).toBe(401);
    expect(invalid.json.error.code).toBe("UNAUTHORIZED");

    const [userARow] = await db.select().from(users).where(eq(users.email, emailA));
    const expiredRaw = `expired-${crypto.randomBytes(16).toString("hex")}`;
    await db.insert(apiTokens).values({
      tokenHash: hashToken(expiredRaw),
      userId: userARow!.id,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const expired = await req<ErrorBody>("/api/profile", { token: expiredRaw });
    expect(expired.status).toBe(401);
    expect(expired.json.error.code).toBe("UNAUTHORIZED");
  });

  it("isolates profiles: user A cannot read or change user B's profile", async () => {
    const [userBRow] = await db.select().from(users).where(eq(users.email, emailB));

    const getA = await req<ProfileBody>("/api/profile", { token: tokenA });
    expect(getA.status).toBe(200);
    expect(getA.json.profile.address).toBe("100 MG Road");

    // Attempt to pass user_id in PUT body -> rejected by strict schema
    const hijack = await req<ErrorBody>("/api/profile", {
      method: "PUT",
      token: tokenA,
      body: { user_id: userBRow!.id, address: "HACKED" },
    });
    expect(hijack.status).toBe(400);
    expect(hijack.json.error.code).toBe("VALIDATION");

    // Legitimate update by A only changes A
    const putA = await req<ProfileBody>("/api/profile", {
      method: "PUT",
      token: tokenA,
      body: { address: "999 Indiranagar", default_budget: 750 },
    });
    expect(putA.status).toBe(200);
    expect(putA.json.profile.address).toBe("999 Indiranagar");
    expect(putA.json.profile.default_budget).toBe(750);

    // B's profile is untouched
    const getB = await req<ProfileBody>("/api/profile", { token: tokenB });
    expect(getB.status).toBe(200);
    expect(getB.json.profile.address).toBe("200 Marine Drive");
    expect(getB.json.profile.default_budget).toBe(450);
    expect(getB.json.profile.diet).toBe("jain");
  });

  it("rate limits auth endpoints", async () => {
    const limitedApp = createApp(db, { authRateLimitMax: 2, authRateLimitWindowMs: 60_000 });
    const limitedServer = await new Promise<Server>((resolve) => {
      const s = limitedApp.listen(0, () => resolve(s));
    });
    try {
      const port = (limitedServer.address() as AddressInfo).port;
      const hit = () =>
        fetch(`http://127.0.0.1:${port}/api/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: emailA, password: "wrong" }),
        });

      const r1 = await hit();
      const r2 = await hit();
      const r3 = await hit();
      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(429);
      const body = (await r3.json()) as ErrorBody;
      expect(body.error.code).toBe("RATE_LIMITED");
    } finally {
      await new Promise<void>((resolve) => limitedServer.close(() => resolve()));
    }
  });
});
