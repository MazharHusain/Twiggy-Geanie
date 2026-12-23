import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const EXPECTED_RESTAURANTS = 120;
export const EXPECTED_DISHES = 3000;
export const EXPECTED_CLOSED = 9;

export const ALLOWED_ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "egg",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

export const restaurantSchema = z.object({
  id: z.string().regex(/^R\d{3,}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const dishSchema = z.object({
  id: z.string().regex(/^D\d{4,}$/),
  restaurant_id: z.string().regex(/^R\d{3,}$/),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLOWED_ALLERGENS)),
  price: z.number().int().min(0),
  prep_minutes: z.number().int().min(0),
  rating: z.number().min(0).max(5),
});

export type SeedRestaurant = z.infer<typeof restaurantSchema>;
export type SeedDish = z.infer<typeof dishSchema>;

export interface ValidatedDataset {
  restaurants: SeedRestaurant[];
  dishes: SeedDish[];
  closedCount: number;
}

export function validateDataset(rawRestaurants: unknown, rawDishes: unknown): ValidatedDataset {
  const restaurants = z.array(restaurantSchema).parse(rawRestaurants);
  const dishes = z.array(dishSchema).parse(rawDishes);

  const restaurantIds = new Set<string>();
  for (const r of restaurants) {
    if (restaurantIds.has(r.id)) {
      throw new Error(`Duplicate restaurant id: ${r.id}`);
    }
    restaurantIds.add(r.id);
  }

  const dishIds = new Set<string>();
  for (const d of dishes) {
    if (dishIds.has(d.id)) {
      throw new Error(`Duplicate dish id: ${d.id}`);
    }
    if (!restaurantIds.has(d.restaurant_id)) {
      throw new Error(`Dish ${d.id} references unknown restaurant_id: ${d.restaurant_id}`);
    }
    dishIds.add(d.id);
  }

  const closedCount = restaurants.filter((r) => !r.is_open).length;

  if (restaurants.length !== EXPECTED_RESTAURANTS) {
    throw new Error(`Expected ${EXPECTED_RESTAURANTS} restaurants, got ${restaurants.length}`);
  }
  if (dishes.length !== EXPECTED_DISHES) {
    throw new Error(`Expected ${EXPECTED_DISHES} dishes, got ${dishes.length}`);
  }
  if (closedCount !== EXPECTED_CLOSED) {
    throw new Error(`Expected ${EXPECTED_CLOSED} closed restaurants, got ${closedCount}`);
  }

  return { restaurants, dishes, closedCount };
}

export function loadAndValidateDataset(dataDir: string): ValidatedDataset {
  const restaurantsPath = path.join(dataDir, "restaurants.json");
  const dishesPath = path.join(dataDir, "dishes.json");

  const rawRestaurants: unknown = JSON.parse(fs.readFileSync(restaurantsPath, "utf8"));
  const rawDishes: unknown = JSON.parse(fs.readFileSync(dishesPath, "utf8"));

  return validateDataset(rawRestaurants, rawDishes);
}
