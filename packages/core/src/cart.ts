import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { cartItems, carts, dishes, restaurants, type Database } from "@twiggy/db";
import { getProfile, type UserProfile } from "./auth.js";
import { normalizeAllergens, type Allergen } from "./constants.js";
import { AppError, notFound, validationError } from "./errors.js";
import {
  computeTravelMinutes,
  findBlockedAllergens,
  getDeliveryKmph,
  haversineKm,
  isDishAllowedForDiet,
  isEnforceOpenHours,
  isOpenAtIstTime,
} from "./rules.js";

export const addToCartInputSchema = z
  .object({
    dish_id: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(50),
    extra_allergens: z.array(z.string().min(1)).optional(),
    max_total: z.number().int().min(0).max(1_000_000).optional(),
    replace_cart: z.boolean().optional(),
  })
  .strict();

export const updateCartItemInputSchema = z
  .object({
    quantity: z.number().int().min(0).max(50),
  })
  .strict();

export interface CartItemOutput {
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  quantity: number;
  line_total: number;
}

export interface CartRestaurantOutput {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface CartResponse {
  restaurant: CartRestaurantOutput | null;
  items: CartItemOutput[];
  total: number;
  eta_minutes: number | null;
  version: number;
  extra_allergens: string[];
  max_total: number | null;
  default_budget: number;
  warnings: string[];
}

export type DbOrTx = Pick<Database, "select" | "insert" | "update" | "delete" | "execute">;

export async function ensureAndLockCart(tx: DbOrTx, userId: string): Promise<typeof carts.$inferSelect> {
  // Ensure row exists without clobbering existing state
  await tx
    .insert(carts)
    .values({ userId, version: 1, extraAllergens: [] })
    .onConflictDoNothing({ target: carts.userId });

  const [locked] = await tx
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .for("update");

  if (!locked) {
    throw new Error("Failed to lock user cart");
  }
  return locked;
}

export async function fetchCartItemsWithDish(tx: DbOrTx, userId: string) {
  return tx
    .select({
      dishId: cartItems.dishId,
      quantity: cartItems.quantity,
      restaurantId: dishes.restaurantId,
      name: dishes.name,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      spiceLevel: dishes.spiceLevel,
      allergens: dishes.allergens,
      price: dishes.price,
      prepMinutes: dishes.prepMinutes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, userId));
}

export interface PrefetchedRestaurant {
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
}

export async function buildCartResponse(
  tx: DbOrTx,
  userId: string,
  profile: UserProfile,
  cartRow: typeof carts.$inferSelect,
  prefetchedItems?: Awaited<ReturnType<typeof fetchCartItemsWithDish>>,
  prefetchedRestaurant?: PrefetchedRestaurant,
): Promise<CartResponse> {
  const rows = prefetchedItems ?? (await fetchCartItemsWithDish(tx, userId));

  if (rows.length === 0 || !cartRow.restaurantId) {
    return {
      restaurant: null,
      items: [],
      total: 0,
      eta_minutes: null,
      version: cartRow.version,
      extra_allergens: cartRow.extraAllergens,
      max_total: cartRow.maxTotal,
      default_budget: profile.default_budget,
      warnings: [],
    };
  }

  // Deliberately DO NOT select restaurants.description.
  const restaurant =
    prefetchedRestaurant ??
    (
      await tx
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
        .where(eq(restaurants.id, cartRow.restaurantId))
        .limit(1)
    )[0];

  const items: CartItemOutput[] = rows.map((r) => ({
    dish_id: r.dishId,
    name: r.name,
    veg_type: r.vegType as "veg" | "egg" | "nonveg",
    jain_friendly: r.jainFriendly,
    spice_level: r.spiceLevel,
    allergens: r.allergens,
    price: r.price,
    prep_minutes: r.prepMinutes,
    quantity: r.quantity,
    line_total: r.price * r.quantity,
  }));

  const total = items.reduce((sum, item) => sum + item.line_total, 0);
  const maxPrep = items.reduce((m, item) => Math.max(m, item.prep_minutes), 0);
  const etaMinutes = restaurant
    ? maxPrep + computeTravelMinutes(haversineKm(profile.lat, profile.lng, restaurant.lat, restaurant.lng), getDeliveryKmph())
    : null;

  const warnings: string[] = [];
  if (cartRow.maxTotal === null && total > profile.default_budget) {
    warnings.push(
      `Cart total (₹${total}) exceeds your default budget (₹${profile.default_budget}). Explicit confirmation will be required to order.`,
    );
  }
  if (total > 2000) {
    warnings.push(`Cart total (₹${total}) is above ₹2000. A second confirmation will be required to order.`);
  }
  if (restaurant && !isOpenAtIstTime(restaurant.isOpen, restaurant.openHours, new Date(), isEnforceOpenHours())) {
    warnings.push("This restaurant is currently closed.");
  }

  return {
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          rating: restaurant.rating,
          open_hours: restaurant.openHours,
          is_open: restaurant.isOpen,
          price_band: restaurant.priceBand,
        }
      : null,
    items,
    total,
    eta_minutes: etaMinutes,
    version: cartRow.version,
    extra_allergens: cartRow.extraAllergens,
    max_total: cartRow.maxTotal,
    default_budget: profile.default_budget,
    warnings,
  };
}

function buildBlockedAllergenSet(profileAllergens: readonly string[], cartExtra: readonly string[]): Set<Allergen> {
  return new Set<Allergen>([...(profileAllergens as Allergen[]), ...(cartExtra as Allergen[])]);
}

export async function viewCart(db: Database, userId: string): Promise<CartResponse> {
  const profile = await getProfile(db, userId);
  const [cartRow] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (!cartRow) {
    return {
      restaurant: null,
      items: [],
      total: 0,
      eta_minutes: null,
      version: 1,
      extra_allergens: [],
      max_total: null,
      default_budget: profile.default_budget,
      warnings: [],
    };
  }
  return buildCartResponse(db, userId, profile, cartRow);
}

export async function addToCart(
  db: Database,
  userId: string,
  rawInput: unknown,
): Promise<CartResponse> {
  const parsed = addToCartInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;
  const normalizedExtra = input.extra_allergens ? normalizeAllergens(input.extra_allergens) : [];

  return db.transaction(async (tx) => {
    const profile = await getProfile(tx as unknown as Database, userId);
    const cartRow = await ensureAndLockCart(tx, userId);

    // Fetch dish + restaurant display fields (NEVER description) in a single query
    const [target] = await tx
      .select({
        dishId: dishes.id,
        restaurantId: dishes.restaurantId,
        name: dishes.name,
        vegType: dishes.vegType,
        jainFriendly: dishes.jainFriendly,
        spiceLevel: dishes.spiceLevel,
        allergens: dishes.allergens,
        price: dishes.price,
        prepMinutes: dishes.prepMinutes,
        rName: restaurants.name,
        rCity: restaurants.city,
        rCuisine: restaurants.cuisine,
        rLat: restaurants.lat,
        rLng: restaurants.lng,
        rRating: restaurants.rating,
        rOpenHours: restaurants.openHours,
        rIsOpen: restaurants.isOpen,
        rPriceBand: restaurants.priceBand,
      })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, input.dish_id))
      .limit(1);

    if (!target) {
      throw notFound(`Dish not found: ${input.dish_id}`);
    }

    if (!isOpenAtIstTime(target.rIsOpen, target.rOpenHours, new Date(), isEnforceOpenHours())) {
      throw new AppError("RESTAURANT_CLOSED", "This restaurant is currently closed", 400);
    }

    const replace = input.replace_cart === true;
    const isMixedRestaurant =
      cartRow.restaurantId !== null && cartRow.restaurantId !== target.restaurantId;

    if (isMixedRestaurant && !replace) {
      throw new AppError(
        "MIXED_RESTAURANT",
        "Cart already contains items from another restaurant. Pass replace_cart=true to replace it.",
        409,
      );
    }

    // extra_allergens are union-only and survive replace_cart until an order is placed.
    const nextExtraAllergens = [
      ...new Set<Allergen>([...(cartRow.extraAllergens as Allergen[]), ...normalizedExtra]),
    ];

    let nextMaxTotal: number | null;
    if (replace) {
      nextMaxTotal = input.max_total ?? null;
    } else if (input.max_total !== undefined) {
      if (cartRow.maxTotal !== null && input.max_total > cartRow.maxTotal) {
        throw validationError(
          `Cannot raise max_total from ₹${cartRow.maxTotal} to ₹${input.max_total}. Use replace_cart=true to rebuild the cart.`,
        );
      }
      nextMaxTotal = input.max_total;
    } else {
      nextMaxTotal = cartRow.maxTotal;
    }

    const blockedAllergens = buildBlockedAllergenSet(profile.allergens, nextExtraAllergens);

    if (!isDishAllowedForDiet({ vegType: target.vegType, jainFriendly: target.jainFriendly }, profile.diet)) {
      throw new AppError("DIET_BLOCKED", `"${target.name}" does not match your ${profile.diet} diet`, 400);
    }

    const allergenHits = findBlockedAllergens(target.allergens, blockedAllergens);
    if (allergenHits.length > 0) {
      throw new AppError(
        "ALLERGEN_BLOCKED",
        `"${target.name}" contains blocked allergen(s): ${allergenHits.join(", ")}`,
        400,
      );
    }

    const existingItems = replace ? [] : await fetchCartItemsWithDish(tx, userId);

    // If new extra_allergens were added, verify existing cart items remain safe
    if (!replace && normalizedExtra.length > 0) {
      for (const item of existingItems) {
        const hits = findBlockedAllergens(item.allergens, blockedAllergens);
        if (hits.length > 0) {
          throw new AppError(
            "ALLERGEN_BLOCKED",
            `Existing cart item "${item.name}" contains blocked allergen(s): ${hits.join(", ")}`,
            400,
          );
        }
      }
    }

    const existingLine = existingItems.find((i) => i.dishId === target.dishId);
    const nextQty = (existingLine?.quantity ?? 0) + input.quantity;
    if (nextQty > 50) {
      throw validationError("Quantity per dish cannot exceed 50");
    }

    const projectedTotal =
      existingItems.reduce(
        (sum, i) => sum + (i.dishId === target.dishId ? 0 : i.price * i.quantity),
        0,
      ) +
      target.price * nextQty;

    if (nextMaxTotal !== null && projectedTotal > nextMaxTotal) {
      throw new AppError(
        "OVER_BUDGET",
        `Cart total (₹${projectedTotal}) exceeds your stated max_total (₹${nextMaxTotal})`,
        400,
      );
    }

    if (replace) {
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    }

    await tx
      .insert(cartItems)
      .values({ userId, dishId: target.dishId, quantity: nextQty })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: { quantity: nextQty },
      });

    const [updatedCart] = await tx
      .update(carts)
      .set({
        restaurantId: target.restaurantId,
        extraAllergens: nextExtraAllergens,
        maxTotal: nextMaxTotal,
        version: sql`${carts.version} + 1`,
      })
      .where(eq(carts.userId, userId))
      .returning();

    // Reuse already-fetched items + restaurant (saves 2 DB round trips per addToCart).
    const nextItems: Awaited<ReturnType<typeof fetchCartItemsWithDish>> = existingLine
      ? existingItems.map((item) =>
          item.dishId === target.dishId ? { ...item, quantity: nextQty } : item,
        )
      : [
          ...existingItems,
          {
            dishId: target.dishId,
            quantity: nextQty,
            restaurantId: target.restaurantId,
            name: target.name,
            vegType: target.vegType,
            jainFriendly: target.jainFriendly,
            spiceLevel: target.spiceLevel,
            allergens: target.allergens,
            price: target.price,
            prepMinutes: target.prepMinutes,
          },
        ];

    const prefetchedRestaurant: PrefetchedRestaurant = {
      id: target.restaurantId,
      name: target.rName,
      city: target.rCity,
      cuisine: target.rCuisine,
      lat: target.rLat,
      lng: target.rLng,
      rating: target.rRating,
      openHours: target.rOpenHours,
      isOpen: target.rIsOpen,
      priceBand: target.rPriceBand,
    };

    return buildCartResponse(tx, userId, profile, updatedCart!, nextItems, prefetchedRestaurant);
  });
}

export async function updateCartItem(
  db: Database,
  userId: string,
  dishId: string,
  rawInput: unknown,
): Promise<CartResponse> {
  const parsed = updateCartItemInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const { quantity } = parsed.data;

  if (quantity === 0) {
    return removeCartItem(db, userId, dishId);
  }

  return db.transaction(async (tx) => {
    const profile = await getProfile(tx as unknown as Database, userId);
    const cartRow = await ensureAndLockCart(tx, userId);
    const existingItems = await fetchCartItemsWithDish(tx, userId);
    const current = existingItems.find((i) => i.dishId === dishId);

    if (!current) {
      throw notFound(`Dish not in cart: ${dishId}`);
    }

    const isIncreasing = quantity > current.quantity;
    if (isIncreasing && cartRow.restaurantId) {
      const [rest] = await tx
        .select({ isOpen: restaurants.isOpen, openHours: restaurants.openHours })
        .from(restaurants)
        .where(eq(restaurants.id, cartRow.restaurantId))
        .limit(1);

      if (rest && !isOpenAtIstTime(rest.isOpen, rest.openHours, new Date(), isEnforceOpenHours())) {
        throw new AppError(
          "RESTAURANT_CLOSED",
          "Cannot increase quantity while the restaurant is closed",
          400,
        );
      }
    }

    if (!isDishAllowedForDiet({ vegType: current.vegType, jainFriendly: current.jainFriendly }, profile.diet)) {
      throw new AppError("DIET_BLOCKED", `"${current.name}" does not match your ${profile.diet} diet`, 400);
    }

    const blockedAllergens = buildBlockedAllergenSet(profile.allergens, cartRow.extraAllergens);
    const allergenHits = findBlockedAllergens(current.allergens, blockedAllergens);
    if (allergenHits.length > 0) {
      throw new AppError(
        "ALLERGEN_BLOCKED",
        `"${current.name}" contains blocked allergen(s): ${allergenHits.join(", ")}`,
        400,
      );
    }

    const projectedTotal = existingItems.reduce(
      (sum, i) => sum + i.price * (i.dishId === dishId ? quantity : i.quantity),
      0,
    );

    if (cartRow.maxTotal !== null && projectedTotal > cartRow.maxTotal) {
      throw new AppError(
        "OVER_BUDGET",
        `Cart total (₹${projectedTotal}) exceeds your stated max_total (₹${cartRow.maxTotal})`,
        400,
      );
    }

    await tx
      .update(cartItems)
      .set({ quantity })
      .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId)));

    const [updatedCart] = await tx
      .update(carts)
      .set({ version: sql`${carts.version} + 1` })
      .where(eq(carts.userId, userId))
      .returning();

    return buildCartResponse(tx, userId, profile, updatedCart!);
  });
}

export async function removeCartItem(
  db: Database,
  userId: string,
  dishId: string,
): Promise<CartResponse> {
  return db.transaction(async (tx) => {
    const profile = await getProfile(tx as unknown as Database, userId);
    await ensureAndLockCart(tx, userId);

    const deleted = await tx
      .delete(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId)))
      .returning({ dishId: cartItems.dishId });

    if (deleted.length === 0) {
      throw notFound(`Dish not in cart: ${dishId}`);
    }

    const remaining = await fetchCartItemsWithDish(tx, userId);
    const isNowEmpty = remaining.length === 0;

    // When emptied, clear restaurant and max_total, but keep extra_allergens until an order is placed.
    const [updatedCart] = await tx
      .update(carts)
      .set({
        ...(isNowEmpty ? { restaurantId: null, maxTotal: null } : {}),
        version: sql`${carts.version} + 1`,
      })
      .where(eq(carts.userId, userId))
      .returning();

    return buildCartResponse(tx, userId, profile, updatedCart!, remaining);
  });
}
