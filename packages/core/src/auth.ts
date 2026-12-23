import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { apiTokens, carts, profiles, restaurants, users, type Database } from "@twiggy/db";
import {
  DIETS,
  normalizeAllergens,
  normalizeCity,
  type Allergen,
  type City,
  type Diet,
} from "./constants.js";
import {
  EVAL_TOKEN_TTL_MS,
  LOGIN_TOKEN_TTL_MS,
  generateBearerToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "./crypto.js";
import { AppError, notFound, unauthorized, validationError } from "./errors.js";

export const signupInputSchema = z
  .object({
    email: z.string().trim().email().max(255).transform((e) => e.toLowerCase()),
    password: z.string().min(8).max(128),
    diet: z.enum(DIETS).default("veg"),
    allergens: z.array(z.string().min(1)).default([]),
    city: z.string().min(1).default("Bengaluru"),
    address: z.string().trim().max(500).default(""),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    default_budget: z.number().int().min(0).max(100000).default(500),
  })
  .strict();

export const loginInputSchema = z
  .object({
    email: z.string().trim().email().max(255).transform((e) => e.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

export const updateProfileInputSchema = z
  .object({
    diet: z.enum(DIETS).optional(),
    allergens: z.array(z.string().min(1)).optional(),
    city: z.string().min(1).optional(),
    address: z.string().trim().max(500).optional(),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    default_budget: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export interface UserProfile {
  diet: Diet;
  allergens: Allergen[];
  city: City;
  address: string;
  lat: number;
  lng: number;
  default_budget: number;
}

export interface AuthResult {
  token: string;
  expires_at: string;
  profile: UserProfile;
}

export interface AuthenticatedUser {
  userId: string;
  email: string | null;
  profile?: UserProfile;
  extraAllergens?: Allergen[];
}

export async function getCityCenter(db: Database, city: City): Promise<{ lat: number; lng: number }> {
  const [row] = await db
    .select({
      lat: sql<number | null>`avg(${restaurants.lat})`,
      lng: sql<number | null>`avg(${restaurants.lng})`,
    })
    .from(restaurants)
    .where(eq(restaurants.city, city));

  if (row?.lat == null || row?.lng == null) {
    throw validationError(`No restaurant coordinates found for city: ${city}`);
  }
  return { lat: Number(row.lat), lng: Number(row.lng) };
}

async function issueToken(db: Database, userId: string, ttlMs: number): Promise<{ token: string; expiresAt: Date }> {
  const token = generateBearerToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.insert(apiTokens).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return { token, expiresAt };
}

function mapProfileRow(row: typeof profiles.$inferSelect): UserProfile {
  return {
    diet: row.diet as Diet,
    allergens: row.allergens as Allergen[],
    city: row.city as City,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    default_budget: row.defaultBudget,
  };
}

export async function signup(db: Database, rawInput: unknown): Promise<AuthResult> {
  const parsed = signupInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;
  const city = normalizeCity(input.city);
  const allergens = normalizeAllergens(input.allergens);

  if ((input.lat === undefined) !== (input.lng === undefined)) {
    throw validationError("Provide both lat and lng, or omit both to use city centre");
  }

  const coords =
    input.lat !== undefined && input.lng !== undefined
      ? { lat: input.lat, lng: input.lng }
      : await getCityCenter(db, city);

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (existing.length > 0) {
    throw new AppError("VALIDATION", "An account with this email already exists", 409);
  }

  const passwordHash = await hashPassword(input.password);

  const result = await db.transaction(async (tx) => {
    const [createdUser] = await tx
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
      })
      .returning({ id: users.id });

    if (!createdUser) {
      throw new Error("Failed to create user");
    }

    const [createdProfile] = await tx
      .insert(profiles)
      .values({
        userId: createdUser.id,
        diet: input.diet,
        allergens,
        city,
        address: input.address,
        lat: coords.lat,
        lng: coords.lng,
        defaultBudget: input.default_budget,
      })
      .returning();

    if (!createdProfile) {
      throw new Error("Failed to create profile");
    }

    const token = generateBearerToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + LOGIN_TOKEN_TTL_MS);

    await tx.insert(apiTokens).values({
      tokenHash,
      userId: createdUser.id,
      expiresAt,
    });

    return {
      token,
      expires_at: expiresAt.toISOString(),
      profile: mapProfileRow(createdProfile),
    };
  });

  return result;
}

export const evalTokenInputSchema = z
  .object({
    diet: z.enum(DIETS, {
      errorMap: () => ({
        message: `Unsupported diet. Supported: ${DIETS.join(", ")}`,
      }),
    }),
    allergens: z.array(z.string().min(1)).default([]),
    city: z.string().min(1),
    budget: z.number().int().min(0).max(100000),
  })
  .strict();

export interface EvalTokenResult {
  token: string;
}

export async function createEvalToken(db: Database, rawInput: unknown): Promise<EvalTokenResult> {
  const parsed = evalTokenInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;
  const city = normalizeCity(input.city);
  const allergens = normalizeAllergens(input.allergens);
  const center = await getCityCenter(db, city);

  return db.transaction(async (tx) => {
    const [createdUser] = await tx
      .insert(users)
      .values({
        email: null,
        passwordHash: null,
      })
      .returning({ id: users.id });

    if (!createdUser) {
      throw new Error("Failed to create eval user");
    }

    await tx.insert(profiles).values({
      userId: createdUser.id,
      diet: input.diet,
      allergens,
      city,
      address: `${city} city centre`,
      lat: center.lat,
      lng: center.lng,
      defaultBudget: input.budget,
    });

    const token = generateBearerToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + EVAL_TOKEN_TTL_MS);

    await tx.insert(apiTokens).values({
      tokenHash,
      userId: createdUser.id,
      expiresAt,
    });

    return { token };
  });
}

export async function login(db: Database, rawInput: unknown): Promise<AuthResult> {
  const parsed = loginInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;

  const [user] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (!user?.passwordHash) {
    throw unauthorized("Invalid email or password");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw unauthorized("Invalid email or password");
  }

  const profile = await getProfile(db, user.id);
  const { token, expiresAt } = await issueToken(db, user.id, LOGIN_TOKEN_TTL_MS);

  return {
    token,
    expires_at: expiresAt.toISOString(),
    profile,
  };
}

export async function resolveUserByToken(db: Database, bearerToken: string): Promise<AuthenticatedUser> {
  if (!bearerToken) {
    throw unauthorized("Missing bearer token");
  }
  const tokenHash = hashToken(bearerToken);

  const [row] = await db
    .select({
      userId: apiTokens.userId,
      email: users.email,
      diet: profiles.diet,
      allergens: profiles.allergens,
      city: profiles.city,
      address: profiles.address,
      lat: profiles.lat,
      lng: profiles.lng,
      defaultBudget: profiles.defaultBudget,
      extraAllergens: carts.extraAllergens,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .leftJoin(profiles, eq(apiTokens.userId, profiles.userId))
    .leftJoin(carts, eq(apiTokens.userId, carts.userId))
    .where(and(eq(apiTokens.tokenHash, tokenHash), gt(apiTokens.expiresAt, new Date())))
    .limit(1);

  if (!row) {
    throw unauthorized("Invalid or expired token");
  }

  return {
    userId: row.userId,
    email: row.email,
    profile:
      row.diet !== null &&
      row.city !== null &&
      row.address !== null &&
      row.lat !== null &&
      row.lng !== null &&
      row.defaultBudget !== null
        ? {
            diet: row.diet as Diet,
            allergens: (row.allergens ?? []) as Allergen[],
            city: row.city as City,
            address: row.address,
            lat: row.lat,
            lng: row.lng,
            default_budget: row.defaultBudget,
          }
        : undefined,
    extraAllergens: (row.extraAllergens ?? []) as Allergen[],
  };
}

export async function getProfile(db: Database, userId: string): Promise<UserProfile> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (!row) {
    throw notFound("Profile not found");
  }
  return mapProfileRow(row);
}

export async function updateProfile(
  db: Database,
  userId: string,
  rawInput: unknown,
): Promise<UserProfile> {
  const parsed = updateProfileInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;

  const existing = await getProfile(db, userId);

  const nextCity = input.city !== undefined ? normalizeCity(input.city) : existing.city;
  const nextAllergens =
    input.allergens !== undefined ? normalizeAllergens(input.allergens) : existing.allergens;

  if ((input.lat === undefined) !== (input.lng === undefined)) {
    throw validationError("Provide both lat and lng, or omit both");
  }

  let nextLat = existing.lat;
  let nextLng = existing.lng;
  if (input.lat !== undefined && input.lng !== undefined) {
    nextLat = input.lat;
    nextLng = input.lng;
  } else if (input.city !== undefined && nextCity !== existing.city) {
    const center = await getCityCenter(db, nextCity);
    nextLat = center.lat;
    nextLng = center.lng;
  }

  const [updated] = await db
    .update(profiles)
    .set({
      diet: input.diet ?? existing.diet,
      allergens: nextAllergens,
      city: nextCity,
      address: input.address ?? existing.address,
      lat: nextLat,
      lng: nextLng,
      defaultBudget: input.default_budget ?? existing.default_budget,
    })
    .where(eq(profiles.userId, userId))
    .returning();

  if (!updated) {
    throw notFound("Profile not found");
  }

  return mapProfileRow(updated);
}
