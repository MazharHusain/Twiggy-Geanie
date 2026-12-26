import { describe, expect, it } from "vitest";
import type { ToolTraceEntry } from "./constants.js";
import { extractDishCards, formatCartAddError } from "./dishes.js";

describe("dish card extractor", () => {
  it("builds deduplicated dish cards only from real successful search_restaurants and get_menu results", () => {
    const calls: ToolTraceEntry[] = [
      {
        name: "search_restaurants",
        args: { veg: true },
        isError: false,
        result: {
          restaurants: [
            {
              id: "R001",
              name: "Chaat Hub 1",
              cuisine: "South Indian",
              matching_dishes: [
                {
                  id: "D0001",
                  restaurant_id: "R001",
                  name: "Mysore Masala Dosa",
                  veg_type: "veg",
                  jain_friendly: false,
                  spice_level: 4,
                  allergens: [],
                  price: 272,
                  rating: 4.5,
                  eta_minutes: 22,
                },
              ],
            },
          ],
        },
      },
      {
        name: "get_menu",
        args: { restaurant_id: "R001" },
        isError: false,
        result: {
          restaurant: { id: "R001", name: "Chaat Hub 1", cuisine: "South Indian" },
          dishes: [
            {
              id: "D0001", // duplicate -> skipped
              restaurant_id: "R001",
              name: "Mysore Masala Dosa",
              veg_type: "veg",
              jain_friendly: false,
              spice_level: 4,
              allergens: [],
              price: 272,
              rating: 4.5,
              eta_minutes: 22,
            },
            {
              id: "D0002",
              restaurant_id: "R001",
              name: "Idli Sambar",
              veg_type: "veg",
              jain_friendly: true,
              spice_level: 1,
              allergens: [],
              price: 160,
              rating: 4.2,
              eta_minutes: 18,
            },
          ],
        },
      },
      {
        name: "search_restaurants",
        args: {},
        isError: true, // error result ignored
        result: {
          restaurants: [
            {
              id: "R999",
              name: "Bad",
              cuisine: "Other",
              matching_dishes: [
                {
                  id: "D9999",
                  restaurant_id: "R999",
                  name: "Ghost Dish",
                  veg_type: "nonveg",
                  price: 100,
                  eta_minutes: 10,
                },
              ],
            },
          ],
        },
      },
    ];

    const cards = extractDishCards(calls);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual({
      id: "D0001",
      restaurant_id: "R001",
      restaurant_name: "Chaat Hub 1",
      cuisine: "South Indian",
      name: "Mysore Masala Dosa",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 4,
      allergens: [],
      price: 272,
      rating: 4.5,
      eta_minutes: 22,
    });
    expect(cards[1]?.id).toBe("D0002");
    expect(cards[1]?.jain_friendly).toBe(true);
  });

  it("caps search_restaurants cards per restaurant and skips duplicate dish names within the same restaurant", () => {
    const calls: ToolTraceEntry[] = [
      {
        name: "search_restaurants",
        args: { veg: true },
        isError: false,
        result: {
          restaurants: [
            {
              id: "R021",
              name: "Dosa Cafe 21",
              cuisine: "Street Food",
              matching_dishes: [
                { id: "D1", restaurant_id: "R021", name: "Pani Puri (Combo)", veg_type: "veg", price: 92, eta_minutes: 22 },
                { id: "D2", restaurant_id: "R021", name: "Pani Puri (Combo)", veg_type: "veg", price: 92, eta_minutes: 27 }, // duplicate name
                { id: "D3", restaurant_id: "R021", name: "Pani Puri (Regular)", veg_type: "veg", price: 92, eta_minutes: 32 },
                { id: "D4", restaurant_id: "R021", name: "Bhel Puri", veg_type: "veg", price: 85, eta_minutes: 24 }, // over cap (2)
              ],
            },
            {
              id: "R009",
              name: "Dragon Express 9",
              cuisine: "North Indian",
              matching_dishes: [
                { id: "D5", restaurant_id: "R009", name: "Jeera Rice", veg_type: "veg", price: 210, eta_minutes: 28 },
              ],
            },
          ],
        },
      },
    ];

    const cards = extractDishCards(calls);
    expect(cards.map((c) => c.id)).toEqual(["D1", "D3", "D5"]);
  });

  it("maps cart error codes to simple human messages and marks only MIXED_RESTAURANT for replace confirmation", () => {
    expect(formatCartAddError("ALLERGEN_BLOCKED").requiresReplace).toBe(false);
    expect(formatCartAddError("ALLERGEN_BLOCKED").message).toMatch(/avoid/i);

    expect(formatCartAddError("DIET_BLOCKED").requiresReplace).toBe(false);
    expect(formatCartAddError("DIET_BLOCKED").message).toMatch(/diet/i);

    expect(formatCartAddError("OVER_BUDGET").requiresReplace).toBe(false);
    expect(formatCartAddError("OVER_BUDGET").message).toMatch(/budget/i);

    const mixed = formatCartAddError("MIXED_RESTAURANT");
    expect(mixed.requiresReplace).toBe(true);
    expect(mixed.message).toMatch(/another restaurant/i);

    expect(formatCartAddError("RESTAURANT_CLOSED").message).toMatch(/closed/i);
  });
});
