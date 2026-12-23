import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EXPECTED_CLOSED,
  EXPECTED_DISHES,
  EXPECTED_RESTAURANTS,
  loadAndValidateDataset,
  validateDataset,
} from "./validate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../../data/twiggy_genie_v1");

describe("scripts/seed validation", () => {
  it("loads and validates data/twiggy_genie_v1 with expected counts", () => {
    const dataset = loadAndValidateDataset(dataDir);
    expect(dataset.restaurants).toHaveLength(EXPECTED_RESTAURANTS);
    expect(dataset.dishes).toHaveLength(EXPECTED_DISHES);
    expect(dataset.closedCount).toBe(EXPECTED_CLOSED);
    expect(dataset.restaurants[0]?.id).toBe("R001");
    expect(dataset.dishes[0]?.id).toBe("D0001");
  });

  it("fails loudly on wrong counts", () => {
    expect(() => validateDataset([], [])).toThrow(/Expected 120 restaurants/);
  });

  it("fails loudly on invalid dish spice_level or unknown restaurant_id", () => {
    const dataset = loadAndValidateDataset(dataDir);
    const badSpice = dataset.dishes.map((d, idx) => (idx === 0 ? { ...d, spice_level: 6 } : d));
    expect(() => validateDataset(dataset.restaurants, badSpice)).toThrow();

    const badRef = dataset.dishes.map((d, idx) => (idx === 0 ? { ...d, restaurant_id: "R999" } : d));
    expect(() => validateDataset(dataset.restaurants, badRef)).toThrow(/unknown restaurant_id: R999/);
  });
});
