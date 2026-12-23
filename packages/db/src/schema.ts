import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}).enableRLS();

export const profiles = pgTable(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    diet: text("diet").notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    city: text("city").notNull(),
    address: text("address").notNull().default(""),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    defaultBudget: integer("default_budget").notNull(),
  },
  (table) => [
    check("profiles_diet_check", sql`${table.diet} in ('veg', 'jain', 'eggetarian', 'nonveg')`),
    check("profiles_default_budget_check", sql`${table.defaultBudget} >= 0`),
  ],
).enableRLS();

export const apiTokens = pgTable("api_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}).enableRLS();

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull().default(""),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (table) => [
    index("restaurants_city_cuisine_idx").on(table.city, table.cuisine),
    check("restaurants_price_band_check", sql`${table.priceBand} between 1 and 4`),
  ],
).enableRLS();

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (table) => [
    index("dishes_restaurant_id_idx").on(table.restaurantId),
    check("dishes_veg_type_check", sql`${table.vegType} in ('veg', 'egg', 'nonveg')`),
    check("dishes_spice_level_check", sql`${table.spiceLevel} between 0 and 5`),
    check("dishes_price_check", sql`${table.price} >= 0`),
    check("dishes_prep_minutes_check", sql`${table.prepMinutes} >= 0`),
  ],
).enableRLS();

export const carts = pgTable(
  "carts",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.id, { onDelete: "set null" }),
    version: integer("version").notNull().default(1),
    extraAllergens: text("extra_allergens").array().notNull().default(sql`'{}'::text[]`),
    maxTotal: integer("max_total"),
  },
  (table) => [check("carts_max_total_check", sql`${table.maxTotal} is null or ${table.maxTotal} >= 0`)],
).enableRLS();

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dishId] }),
    check("cart_items_quantity_check", sql`${table.quantity} between 1 and 50`),
  ],
).enableRLS();

export const confirmations = pgTable(
  "confirmations",
  {
    idHash: text("id_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartVersion: integer("cart_version").notNull(),
    total: integer("total").notNull(),
    addressSnapshot: text("address_snapshot").notNull(),
    highValue: boolean("high_value").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => [check("confirmations_total_check", sql`${table.total} >= 0`)],
).enableRLS();

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    total: integer("total").notNull(),
    status: text("status").notNull().default("PLACED"),
    addressSnapshot: text("address_snapshot").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("orders_user_id_created_at_idx").on(table.userId, table.createdAt),
    check("orders_total_check", sql`${table.total} >= 0`),
    check("orders_eta_minutes_check", sql`${table.etaMinutes} >= 0`),
    check(
      "orders_status_check",
      sql`${table.status} in ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')`,
    ),
  ],
).enableRLS();

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(),
    price: integer("price").notNull(),
    quantity: integer("quantity").notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.dishId] }),
    check("order_items_price_check", sql`${table.price} >= 0`),
    check("order_items_quantity_check", sql`${table.quantity} between 1 and 50`),
  ],
).enableRLS();

export const orderEvents = pgTable(
  "order_events",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.orderId, table.status] })],
).enableRLS();

export const ALL_TABLE_NAMES = [
  "users",
  "profiles",
  "api_tokens",
  "restaurants",
  "dishes",
  "carts",
  "cart_items",
  "confirmations",
  "orders",
  "order_items",
  "order_events",
] as const;
