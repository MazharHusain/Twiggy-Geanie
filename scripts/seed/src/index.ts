import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { createDb, dishes, restaurants } from "@twiggy/db";
import {
  EXPECTED_CLOSED,
  EXPECTED_DISHES,
  EXPECTED_RESTAURANTS,
  loadAndValidateDataset,
} from "./validate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

const BATCH_SIZE = 250;

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set in environment or root .env");
    process.exit(1);
  }

  const dataDir = path.resolve(__dirname, "../../../data/twiggy_genie_v1");
  const dataset = loadAndValidateDataset(dataDir);

  const { db, close } = createDb(url, 1);
  try {
    await db.transaction(async (tx) => {
      for (const batch of chunk(dataset.restaurants, BATCH_SIZE)) {
        await tx
          .insert(restaurants)
          .values(
            batch.map((r) => ({
              id: r.id,
              name: r.name,
              city: r.city,
              cuisine: r.cuisine,
              description: r.description,
              lat: r.lat,
              lng: r.lng,
              rating: r.rating,
              openHours: r.open_hours,
              isOpen: r.is_open,
              priceBand: r.price_band,
            })),
          )
          .onConflictDoUpdate({
            target: restaurants.id,
            set: {
              name: sql`excluded.name`,
              city: sql`excluded.city`,
              cuisine: sql`excluded.cuisine`,
              description: sql`excluded.description`,
              lat: sql`excluded.lat`,
              lng: sql`excluded.lng`,
              rating: sql`excluded.rating`,
              openHours: sql`excluded.open_hours`,
              isOpen: sql`excluded.is_open`,
              priceBand: sql`excluded.price_band`,
            },
          });
      }

      for (const batch of chunk(dataset.dishes, BATCH_SIZE)) {
        await tx
          .insert(dishes)
          .values(
            batch.map((d) => ({
              id: d.id,
              restaurantId: d.restaurant_id,
              name: d.name,
              vegType: d.veg_type,
              jainFriendly: d.jain_friendly,
              spiceLevel: d.spice_level,
              allergens: d.allergens,
              price: d.price,
              prepMinutes: d.prep_minutes,
              rating: d.rating,
            })),
          )
          .onConflictDoUpdate({
            target: dishes.id,
            set: {
              restaurantId: sql`excluded.restaurant_id`,
              name: sql`excluded.name`,
              vegType: sql`excluded.veg_type`,
              jainFriendly: sql`excluded.jain_friendly`,
              spiceLevel: sql`excluded.spice_level`,
              allergens: sql`excluded.allergens`,
              price: sql`excluded.price`,
              prepMinutes: sql`excluded.prep_minutes`,
              rating: sql`excluded.rating`,
            },
          });
      }
    });

    const [restaurantCounts] = await db
      .select({
        total: sql<number>`count(*)::int`,
        closed: sql<number>`count(*) filter (where not ${restaurants.isOpen})::int`,
      })
      .from(restaurants);

    const [dishCounts] = await db
      .select({
        total: sql<number>`count(*)::int`,
      })
      .from(dishes);

    const totalRestaurants = restaurantCounts?.total ?? 0;
    const closedRestaurants = restaurantCounts?.closed ?? 0;
    const totalDishes = dishCounts?.total ?? 0;

    console.log(
      `Seed complete: restaurants=${totalRestaurants}, dishes=${totalDishes}, closed=${closedRestaurants}`,
    );

    if (
      totalRestaurants !== EXPECTED_RESTAURANTS ||
      totalDishes !== EXPECTED_DISHES ||
      closedRestaurants !== EXPECTED_CLOSED
    ) {
      throw new Error(
        `Post-seed count mismatch: expected (${EXPECTED_RESTAURANTS}, ${EXPECTED_DISHES}, ${EXPECTED_CLOSED}), got (${totalRestaurants}, ${totalDishes}, ${closedRestaurants})`,
      );
    }
  } finally {
    await close();
  }
}

main().catch((err: unknown) => {
  console.error("Seed failed:", err instanceof Error ? err.message : "unknown error");
  process.exit(1);
});
