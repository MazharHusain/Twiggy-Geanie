import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { carts, dishes, restaurants, type Database } from "@twiggy/db";
import { getProfile, type UserProfile } from "./auth.js";
import { normalizeAllergens, type Allergen } from "./constants.js";
import { notFound, validationError } from "./errors.js";
import {
  computeTravelMinutes,
  getDeliveryKmph,
  haversineKm,
  isDishSafe,
  isEnforceOpenHours,
  isOpenAtIstTime,
} from "./rules.js";

const optionalBoolSchema = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .transform((v) => v === true || v === "true" || v === "1")
  .optional();

export const searchRestaurantsInputSchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    cuisine: z.string().trim().max(100).optional(),
    veg: optionalBoolSchema,
    max_price: z.coerce.number().int().min(0).max(100000).optional(),
    min_rating: z.coerce.number().finite().min(0).max(5).optional(),
    max_eta: z.coerce.number().int().min(1).max(600).optional(),
    spice_min: z.coerce.number().int().min(0).max(5).optional(),
    exclude_allergens: z.array(z.string().min(1)).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();

export const menuInputSchema = z
  .object({
    exclude_allergens: z.array(z.string().min(1)).optional(),
  })
  .strict();

export interface SafeDishOutput {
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

export interface RestaurantSummaryOutput {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  eta_minutes: number;
}

export interface SearchRestaurantResult extends RestaurantSummaryOutput {
  matching_dishes: SafeDishOutput[];
}

export interface SearchRestaurantsResponse {
  restaurants: SearchRestaurantResult[];
}

export interface MenuResponse {
  restaurant: RestaurantSummaryOutput;
  dishes: SafeDishOutput[];
  hidden_count: number;
}

export interface CatalogContext {
  profile?: UserProfile;
  extraAllergens?: Allergen[];
}

async function buildBlockedAllergens(
  db: Database,
  userId: string,
  profileAllergens: readonly string[],
  extra?: readonly string[],
  prefetchedExtraAllergens?: readonly Allergen[],
): Promise<Set<Allergen>> {
  let cartExtra = prefetchedExtraAllergens;
  if (cartExtra === undefined) {
    const [cartRow] = await db
      .select({ extraAllergens: carts.extraAllergens })
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);
    cartExtra = (cartRow?.extraAllergens ?? []) as Allergen[];
  }

  const blocked = new Set<Allergen>([
    ...(profileAllergens as Allergen[]),
    ...cartExtra,
  ]);
  if (extra && extra.length > 0) {
    for (const a of normalizeAllergens(extra)) {
      blocked.add(a);
    }
  }
  return blocked;
}

export async function searchRestaurants(
  db: Database,
  userId: string,
  rawQuery: unknown,
  context: CatalogContext = {},
): Promise<SearchRestaurantsResponse> {
  const parsed = searchRestaurantsInputSchema.safeParse(rawQuery ?? {});
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;

  const profile = context.profile ?? (await getProfile(db, userId));
  const blockedAllergens = await buildBlockedAllergens(
    db,
    userId,
    profile.allergens,
    input.exclude_allergens,
    context.extraAllergens,
  );
  const speedKmph = getDeliveryKmph();
  const enforceHours = isEnforceOpenHours();
  const now = new Date();

  const conditions = [eq(restaurants.city, profile.city), eq(restaurants.isOpen, true)];
  if (input.cuisine) {
    conditions.push(eq(restaurants.cuisine, input.cuisine));
  }

  // Single JOIN query for open restaurants + their dishes in the user's city.
  // Deliberately DO NOT select restaurants.description (never leaves the database).
  const joinedRows = await db
    .select({
      rId: restaurants.id,
      rName: restaurants.name,
      rCity: restaurants.city,
      rCuisine: restaurants.cuisine,
      rLat: restaurants.lat,
      rLng: restaurants.lng,
      rRating: restaurants.rating,
      rOpenHours: restaurants.openHours,
      rIsOpen: restaurants.isOpen,
      rPriceBand: restaurants.priceBand,
      dId: dishes.id,
      dName: dishes.name,
      dVegType: dishes.vegType,
      dJainFriendly: dishes.jainFriendly,
      dSpiceLevel: dishes.spiceLevel,
      dAllergens: dishes.allergens,
      dPrice: dishes.price,
      dPrepMinutes: dishes.prepMinutes,
      dRating: dishes.rating,
    })
    .from(restaurants)
    .innerJoin(dishes, eq(dishes.restaurantId, restaurants.id))
    .where(and(...conditions));

  type JoinedRestaurant = {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    lat: number;
    lng: number;
    rating: number;
    openHours: string;
    isOpen: boolean;
    priceBand: number;
  };
  type JoinedDish = {
    id: string;
    restaurantId: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    price: number;
    prepMinutes: number;
    rating: number;
  };

  const openRestaurantsMap = new Map<string, JoinedRestaurant>();
  const dishesByRestaurant = new Map<string, JoinedDish[]>();

  for (const row of joinedRows) {
    if (!openRestaurantsMap.has(row.rId)) {
      if (!isOpenAtIstTime(row.rIsOpen, row.rOpenHours, now, enforceHours)) continue;
      if (input.min_rating !== undefined && row.rRating < input.min_rating) continue;
      openRestaurantsMap.set(row.rId, {
        id: row.rId,
        name: row.rName,
        city: row.rCity,
        cuisine: row.rCuisine,
        lat: row.rLat,
        lng: row.rLng,
        rating: row.rRating,
        openHours: row.rOpenHours,
        isOpen: row.rIsOpen,
        priceBand: row.rPriceBand,
      });
    }
    const list = dishesByRestaurant.get(row.rId) ?? [];
    list.push({
      id: row.dId,
      restaurantId: row.rId,
      name: row.dName,
      vegType: row.dVegType,
      jainFriendly: row.dJainFriendly,
      spiceLevel: row.dSpiceLevel,
      allergens: row.dAllergens,
      price: row.dPrice,
      prepMinutes: row.dPrepMinutes,
      rating: row.dRating,
    });
    dishesByRestaurant.set(row.rId, list);
  }

  const openRestaurants = [...openRestaurantsMap.values()];
  if (openRestaurants.length === 0) {
    return { restaurants: [] };
  }

  const needle = input.q?.toLowerCase();
  const results: SearchRestaurantResult[] = [];

  for (const r of openRestaurants) {
    const travelMinutes = computeTravelMinutes(
      haversineKm(profile.lat, profile.lng, r.lat, r.lng),
      speedKmph,
    );
    const restaurantMatchesQuery = needle ? r.name.toLowerCase().includes(needle) : false;
    const restaurantDishes = dishesByRestaurant.get(r.id) ?? [];

    // ALL constraints (diet, allergen, veg narrowing, max_price, spice_min, max_eta, q)
    // MUST hold on the SAME safe dish.
    const matchingDishes: SafeDishOutput[] = [];
    for (const d of restaurantDishes) {
      if (!isDishSafe(d, profile.diet, blockedAllergens)) continue;
      // veg=true only narrows; veg=false never relaxes profile diet.
      if (input.veg === true && d.vegType !== "veg") continue;
      if (input.max_price !== undefined && d.price > input.max_price) continue;
      if (input.spice_min !== undefined && d.spiceLevel < input.spice_min) continue;
      const etaMinutes = d.prepMinutes + travelMinutes;
      if (input.max_eta !== undefined && etaMinutes > input.max_eta) continue;
      if (needle && !restaurantMatchesQuery && !d.name.toLowerCase().includes(needle)) continue;

      matchingDishes.push({
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType as "veg" | "egg" | "nonveg",
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        rating: d.rating,
        eta_minutes: etaMinutes,
      });
    }

    if (matchingDishes.length === 0) continue;

    matchingDishes.sort((a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating);
    const quickestEta = matchingDishes[0]!.eta_minutes;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      price_band: r.priceBand,
      eta_minutes: quickestEta,
      matching_dishes: matchingDishes.slice(0, 5),
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);
  return { restaurants: results.slice(0, input.limit) };
}

export async function getRestaurantMenu(
  db: Database,
  userId: string,
  restaurantId: string,
  rawQuery: unknown = {},
  context: CatalogContext = {},
): Promise<MenuResponse> {
  const parsed = menuInputSchema.safeParse(rawQuery ?? {});
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;

  const profile = context.profile ?? (await getProfile(db, userId));
  const blockedAllergens = await buildBlockedAllergens(
    db,
    userId,
    profile.allergens,
    input.exclude_allergens,
    context.extraAllergens,
  );
  const speedKmph = getDeliveryKmph();

  // Deliberately DO NOT select restaurants.description (never leaves the database).
  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    throw notFound(`Restaurant not found: ${restaurantId}`);
  }

  const allDishes = await db
    .select({
      id: dishes.id,
      restaurantId: dishes.restaurantId,
      name: dishes.name,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      spiceLevel: dishes.spiceLevel,
      allergens: dishes.allergens,
      price: dishes.price,
      prepMinutes: dishes.prepMinutes,
      rating: dishes.rating,
    })
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantId));

  const travelMinutes = computeTravelMinutes(
    haversineKm(profile.lat, profile.lng, restaurant.lat, restaurant.lng),
    speedKmph,
  );

  const safeDishes: SafeDishOutput[] = [];
  let hiddenCount = 0;

  for (const d of allDishes) {
    if (!isDishSafe(d, profile.diet, blockedAllergens)) {
      hiddenCount += 1;
      continue;
    }
    safeDishes.push({
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType as "veg" | "egg" | "nonveg",
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
      eta_minutes: d.prepMinutes + travelMinutes,
    });
  }

  safeDishes.sort((a, b) => a.price - b.price || b.rating - a.rating);
  const etaMinutes =
    safeDishes.length > 0
      ? Math.min(...safeDishes.map((d) => d.eta_minutes))
      : travelMinutes;

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      price_band: restaurant.priceBand,
      eta_minutes: etaMinutes,
    },
    dishes: safeDishes,
    hidden_count: hiddenCount,
  };
}
