import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  cartItems,
  carts,
  confirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
  type Database,
} from "@twiggy/db";
import { getProfile } from "./auth.js";
import { buildCartResponse, ensureAndLockCart, fetchCartItemsWithDish, type CartResponse } from "./cart.js";
import type { Allergen } from "./constants.js";
import { generateBearerToken, hashToken } from "./crypto.js";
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

export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const HIGH_VALUE_THRESHOLD = 2000;

export const ORDER_STATUS_SEQUENCE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export type ActiveOrderStatus = (typeof ORDER_STATUS_SEQUENCE)[number];
export type OrderStatus = ActiveOrderStatus | "CANCELLED";

export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
}

export interface OrderListItem {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  eta_minutes: number;
  address: string;
  created_at: string;
}

export interface OrderDetailResponse extends OrderListItem {
  items: {
    dish_id: string;
    name: string;
    price: number;
    quantity: number;
    allergens: string[];
  }[];
  timeline: OrderTimelineEntry[];
}

export interface CancelOrderResponse {
  order_id: string;
  status: "CANCELLED";
  timeline: OrderTimelineEntry[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getSimStepSeconds(envValue = process.env.SIM_STEP_SECONDS): number {
  if (!envValue) return 30;
  const parsed = Number(envValue);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

export function computeOrderStatusAndTimeline(
  storedStatus: string,
  createdAt: Date,
  storedEvents: { status: string; at: Date }[],
  now: Date = new Date(),
  simStepSeconds: number = getSimStepSeconds(),
): { status: OrderStatus; timeline: OrderTimelineEntry[] } {
  if (storedStatus === "CANCELLED") {
    const timeline: OrderTimelineEntry[] =
      storedEvents.length > 0
        ? storedEvents
            .slice()
            .sort((a, b) => a.at.getTime() - b.at.getTime())
            .map((e) => ({ status: e.status as OrderStatus, at: e.at.toISOString() }))
        : [{ status: "PLACED", at: createdAt.toISOString() }];
    return { status: "CANCELLED", timeline };
  }

  const elapsedSec = Math.max(0, (now.getTime() - createdAt.getTime()) / 1000);
  const stepIndex = Math.min(
    ORDER_STATUS_SEQUENCE.length - 1,
    Math.floor(elapsedSec / simStepSeconds),
  );
  const status = ORDER_STATUS_SEQUENCE[stepIndex]!;
  const timeline: OrderTimelineEntry[] = [];
  for (let i = 0; i <= stepIndex; i++) {
    timeline.push({
      status: ORDER_STATUS_SEQUENCE[i]!,
      at: new Date(createdAt.getTime() + i * simStepSeconds * 1000).toISOString(),
    });
  }
  return { status, timeline };
}

export function canCancelOrder(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export const placeOrderInputSchema = z
  .object({
    confirmation_id: z.string().trim().min(1).max(256),
    high_value_ack: z.boolean().optional(),
    over_budget_ack: z.boolean().optional(),
  })
  .strict();

export interface OrderPreviewResponse {
  cart: CartResponse;
  total: number;
  eta_minutes: number;
  address: string;
  confirmation_id: string;
  expires_at: string;
  requires_high_value_ack: boolean;
  requires_over_budget_ack: boolean;
}

export interface PlacedOrderResponse {
  order_id: string;
  status: "PLACED";
  eta_minutes: number;
  total: number;
  address: string;
  created_at: string;
}

function assertCartRules(
  items: Awaited<ReturnType<typeof fetchCartItemsWithDish>>,
  restaurant: { isOpen: boolean; openHours: string } | undefined,
  diet: Parameters<typeof isDishAllowedForDiet>[1],
  profileAllergens: readonly string[],
  cartExtraAllergens: readonly string[],
  maxTotal: number | null,
): number {
  if (!restaurant || !isOpenAtIstTime(restaurant.isOpen, restaurant.openHours, new Date(), isEnforceOpenHours())) {
    throw new AppError("RESTAURANT_CLOSED", "This restaurant is currently closed", 400);
  }

  const blocked = new Set<Allergen>([...(profileAllergens as Allergen[]), ...(cartExtraAllergens as Allergen[])]);
  let total = 0;

  for (const item of items) {
    if (!isDishAllowedForDiet({ vegType: item.vegType, jainFriendly: item.jainFriendly }, diet)) {
      throw new AppError("DIET_BLOCKED", `"${item.name}" does not match your ${diet} diet`, 400);
    }
    const hits = findBlockedAllergens(item.allergens, blocked);
    if (hits.length > 0) {
      throw new AppError(
        "ALLERGEN_BLOCKED",
        `"${item.name}" contains blocked allergen(s): ${hits.join(", ")}`,
        400,
      );
    }
    total += item.price * item.quantity;
  }

  if (maxTotal !== null && total > maxTotal) {
    throw new AppError(
      "OVER_BUDGET",
      `Cart total (₹${total}) exceeds your stated max_total (₹${maxTotal})`,
      400,
    );
  }

  return total;
}

export async function previewOrder(db: Database, userId: string): Promise<OrderPreviewResponse> {
  return db.transaction(async (tx) => {
    const profile = await getProfile(tx as unknown as Database, userId);
    const cartRow = await ensureAndLockCart(tx, userId);
    const items = await fetchCartItemsWithDish(tx, userId);

    if (items.length === 0 || !cartRow.restaurantId) {
      throw new AppError("CART_EMPTY", "Your cart is empty", 400);
    }

    // Deliberately DO NOT select restaurants.description.
    const [restaurant] = await tx
      .select({
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        cuisine: restaurants.cuisine,
        lat: restaurants.lat,
        lng: restaurants.lng,
        rating: restaurants.rating,
        isOpen: restaurants.isOpen,
        openHours: restaurants.openHours,
        priceBand: restaurants.priceBand,
      })
      .from(restaurants)
      .where(eq(restaurants.id, cartRow.restaurantId))
      .limit(1);

    const total = assertCartRules(
      items,
      restaurant,
      profile.diet,
      profile.allergens,
      cartRow.extraAllergens,
      cartRow.maxTotal,
    );

    const maxPrep = items.reduce((m, i) => Math.max(m, i.prepMinutes), 0);
    const etaMinutes =
      maxPrep +
      computeTravelMinutes(
        haversineKm(profile.lat, profile.lng, restaurant!.lat, restaurant!.lng),
        getDeliveryKmph(),
      );

    const requiresHighValueAck = total > HIGH_VALUE_THRESHOLD;
    const requiresOverBudgetAck = cartRow.maxTotal === null && total > profile.default_budget;

    const confirmationId = generateBearerToken();
    const idHash = hashToken(confirmationId);
    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

    await tx.insert(confirmations).values({
      idHash,
      userId,
      cartVersion: cartRow.version,
      total,
      addressSnapshot: profile.address,
      highValue: requiresHighValueAck,
      expiresAt,
      usedAt: null,
    });

    const cart = await buildCartResponse(tx, userId, profile, cartRow, items, restaurant);

    return {
      cart,
      total,
      eta_minutes: etaMinutes,
      address: profile.address,
      confirmation_id: confirmationId,
      expires_at: expiresAt.toISOString(),
      requires_high_value_ack: requiresHighValueAck,
      requires_over_budget_ack: requiresOverBudgetAck,
    };
  });
}

export async function placeOrder(
  db: Database,
  userId: string,
  rawInput: unknown,
): Promise<PlacedOrderResponse> {
  const parsed = placeOrderInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw validationError(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;
  const idHash = hashToken(input.confirmation_id);

  return db.transaction(async (tx) => {
    const profile = await getProfile(tx as unknown as Database, userId);
    // Lock cart first so parallel placeOrder calls for the same user serialize cleanly.
    const cartRow = await ensureAndLockCart(tx, userId);

    const [confirmation] = await tx
      .select()
      .from(confirmations)
      .where(and(eq(confirmations.idHash, idHash), eq(confirmations.userId, userId)))
      .for("update")
      .limit(1);

    if (!confirmation) {
      throw new AppError("CONFIRMATION_INVALID", "Invalid confirmation id", 400);
    }
    if (confirmation.usedAt !== null) {
      throw new AppError("CONFIRMATION_INVALID", "Confirmation id has already been used", 400);
    }
    if (confirmation.expiresAt.getTime() <= Date.now()) {
      throw new AppError("CONFIRMATION_EXPIRED", "Confirmation id has expired", 400);
    }

    const items = await fetchCartItemsWithDish(tx, userId);
    if (items.length === 0 || !cartRow.restaurantId) {
      throw new AppError("CART_EMPTY", "Your cart is empty", 400);
    }

    if (confirmation.cartVersion !== cartRow.version) {
      throw new AppError(
        "CONFIRMATION_INVALID",
        "Cart has changed since preview. Please preview the order again.",
        400,
      );
    }
    if (confirmation.addressSnapshot !== profile.address) {
      throw new AppError(
        "CONFIRMATION_INVALID",
        "Delivery address has changed since preview. Please preview the order again.",
        400,
      );
    }

    // Deliberately DO NOT select restaurants.description.
    const [restaurant] = await tx
      .select({
        id: restaurants.id,
        lat: restaurants.lat,
        lng: restaurants.lng,
        isOpen: restaurants.isOpen,
        openHours: restaurants.openHours,
      })
      .from(restaurants)
      .where(eq(restaurants.id, cartRow.restaurantId))
      .limit(1);

    const total = assertCartRules(
      items,
      restaurant,
      profile.diet,
      profile.allergens,
      cartRow.extraAllergens,
      cartRow.maxTotal,
    );

    if (confirmation.total !== total) {
      throw new AppError(
        "CONFIRMATION_INVALID",
        "Order total has changed since preview. Please preview the order again.",
        400,
      );
    }

    // Check acknowledgements BEFORE consuming the confirmation id.
    const requiresHighValueAck = total > HIGH_VALUE_THRESHOLD;
    if (requiresHighValueAck && input.high_value_ack !== true) {
      throw new AppError(
        "HIGH_VALUE_ACK_REQUIRED",
        `Order total (₹${total}) exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit high_value_ack=true is required.`,
        400,
      );
    }

    const requiresOverBudgetAck = cartRow.maxTotal === null && total > profile.default_budget;
    if (requiresOverBudgetAck && input.over_budget_ack !== true) {
      throw new AppError(
        "OVER_BUDGET_ACK_REQUIRED",
        `Order total (₹${total}) exceeds your default budget (₹${profile.default_budget}). Explicit over_budget_ack=true is required.`,
        400,
      );
    }

    // Atomically consume the confirmation id (single use).
    const consumed = await tx
      .update(confirmations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(confirmations.idHash, idHash),
          eq(confirmations.userId, userId),
          isNull(confirmations.usedAt),
        ),
      )
      .returning({ idHash: confirmations.idHash });

    if (consumed.length === 0) {
      throw new AppError("CONFIRMATION_INVALID", "Confirmation id has already been used", 400);
    }

    const maxPrep = items.reduce((m, i) => Math.max(m, i.prepMinutes), 0);
    const etaMinutes =
      maxPrep +
      computeTravelMinutes(
        haversineKm(profile.lat, profile.lng, restaurant!.lat, restaurant!.lng),
        getDeliveryKmph(),
      );

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: cartRow.restaurantId,
        total,
        status: "PLACED",
        addressSnapshot: profile.address,
        etaMinutes,
      })
      .returning({
        id: orders.id,
        createdAt: orders.createdAt,
      });

    if (!createdOrder) {
      throw new Error("Failed to create order");
    }

    await tx.insert(orderItems).values(
      items.map((item) => ({
        orderId: createdOrder.id,
        dishId: item.dishId,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        allergens: item.allergens,
      })),
    );

    await tx.insert(orderEvents).values({
      orderId: createdOrder.id,
      status: "PLACED",
      at: createdOrder.createdAt,
    });

    // Empty the cart and reset restaurant, max_total, and extra_allergens now that order is placed.
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx
      .update(carts)
      .set({
        restaurantId: null,
        extraAllergens: [],
        maxTotal: null,
        version: sql`${carts.version} + 1`,
      })
      .where(eq(carts.userId, userId));

    return {
      order_id: createdOrder.id,
      status: "PLACED",
      eta_minutes: etaMinutes,
      total,
      address: profile.address,
      created_at: createdOrder.createdAt.toISOString(),
    };
  });
}

export async function listOrders(
  db: Database,
  userId: string,
  simStepSeconds: number = getSimStepSeconds(),
): Promise<{ orders: OrderListItem[] }> {
  // Deliberately DO NOT select restaurants.description.
  const rows = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      restaurantName: restaurants.name,
      status: orders.status,
      total: orders.total,
      etaMinutes: orders.etaMinutes,
      addressSnapshot: orders.addressSnapshot,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt));

  const now = new Date();
  return {
    orders: rows.map((row) => {
      const { status } = computeOrderStatusAndTimeline(row.status, row.createdAt, [], now, simStepSeconds);
      return {
        order_id: row.id,
        restaurant_id: row.restaurantId,
        restaurant_name: row.restaurantName,
        status,
        total: row.total,
        eta_minutes: row.etaMinutes,
        address: row.addressSnapshot,
        created_at: row.createdAt.toISOString(),
      };
    }),
  };
}

export async function getOrder(
  db: Database,
  userId: string,
  orderId: string,
  simStepSeconds: number = getSimStepSeconds(),
): Promise<OrderDetailResponse> {
  if (!UUID_REGEX.test(orderId)) {
    throw notFound("Order not found");
  }

  // Deliberately DO NOT select restaurants.description.
  const [row] = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      restaurantName: restaurants.name,
      status: orders.status,
      total: orders.total,
      etaMinutes: orders.etaMinutes,
      addressSnapshot: orders.addressSnapshot,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);

  if (!row) {
    throw notFound("Order not found");
  }

  const [items, events] = await Promise.all([
    db
      .select({
        dishId: orderItems.dishId,
        name: orderItems.name,
        price: orderItems.price,
        quantity: orderItems.quantity,
        allergens: orderItems.allergens,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, row.id)),
    db
      .select({
        status: orderEvents.status,
        at: orderEvents.at,
      })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, row.id))
      .orderBy(asc(orderEvents.at)),
  ]);

  const { status, timeline } = computeOrderStatusAndTimeline(
    row.status,
    row.createdAt,
    events,
    new Date(),
    simStepSeconds,
  );

  return {
    order_id: row.id,
    restaurant_id: row.restaurantId,
    restaurant_name: row.restaurantName,
    status,
    total: row.total,
    eta_minutes: row.etaMinutes,
    address: row.addressSnapshot,
    created_at: row.createdAt.toISOString(),
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      allergens: i.allergens,
    })),
    timeline,
  };
}

export async function cancelOrder(
  db: Database,
  userId: string,
  orderId: string,
  simStepSeconds: number = getSimStepSeconds(),
): Promise<CancelOrderResponse> {
  if (!UUID_REGEX.test(orderId)) {
    throw notFound("Order not found");
  }

  return db.transaction(async (tx) => {
    const [orderRow] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for("update")
      .limit(1);

    if (!orderRow) {
      throw notFound("Order not found");
    }

    if (orderRow.status === "CANCELLED") {
      throw new AppError("CANNOT_CANCEL", "Order is already cancelled", 400);
    }

    const now = new Date();
    const { status } = computeOrderStatusAndTimeline(orderRow.status, orderRow.createdAt, [], now, simStepSeconds);

    if (!canCancelOrder(status)) {
      throw new AppError(
        "CANNOT_CANCEL",
        `Order cannot be cancelled once status is ${status}`,
        400,
      );
    }

    await tx
      .update(orders)
      .set({ status: "CANCELLED" })
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));

    await tx
      .insert(orderEvents)
      .values({ orderId, status: "CANCELLED", at: now })
      .onConflictDoNothing();

    const events = await tx
      .select({ status: orderEvents.status, at: orderEvents.at })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId))
      .orderBy(asc(orderEvents.at));

    return {
      order_id: orderId,
      status: "CANCELLED",
      timeline: events.map((e) => ({ status: e.status as OrderStatus, at: e.at.toISOString() })),
    };
  });
}
