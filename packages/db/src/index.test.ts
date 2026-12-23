import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  ALL_TABLE_NAMES,
  DB_PACKAGE_NAME,
  apiTokens,
  cartItems,
  carts,
  confirmations,
  dishes,
  orderEvents,
  orderItems,
  orders,
  profiles,
  restaurants,
  users,
} from "./index.js";

const allTables = [
  users,
  profiles,
  apiTokens,
  restaurants,
  dishes,
  carts,
  cartItems,
  confirmations,
  orders,
  orderItems,
  orderEvents,
];

describe("@twiggy/db", () => {
  it("exports package identifier", () => {
    expect(DB_PACKAGE_NAME).toBe("@twiggy/db");
  });

  it("defines all 11 tables from docs/DATABASE.md with RLS enabled", () => {
    const names = allTables.map((t) => getTableConfig(t).name);
    expect(names).toEqual([...ALL_TABLE_NAMES]);

    for (const table of allTables) {
      expect(getTableConfig(table).enableRLS, `${getTableConfig(table).name} should enable RLS`).toBe(true);
    }
  });

  it("defines required indexes", () => {
    expect(getTableConfig(dishes).indexes.map((i) => i.config.name)).toContain("dishes_restaurant_id_idx");
    expect(getTableConfig(restaurants).indexes.map((i) => i.config.name)).toContain("restaurants_city_cuisine_idx");
    expect(getTableConfig(orders).indexes.map((i) => i.config.name)).toContain("orders_user_id_created_at_idx");
  });
});
