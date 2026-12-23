import { describe, expect, it } from "vitest";
import {
  computeEtaMinutes,
  computeTravelMinutes,
  haversineKm,
  isDishAllowedForDiet,
  isDishSafe,
  isOpenAtIstTime,
  type Allergen,
} from "./index.js";

describe("ETA and distance", () => {
  it("computes haversine distance and travel minutes using ceil(km / speed * 60)", () => {
    expect(haversineKm(12.97, 77.59, 12.97, 77.59)).toBe(0);
    expect(computeTravelMinutes(0, 20)).toBe(0);
    // 1 km at 20 km/h = 3 minutes
    expect(computeTravelMinutes(1, 20)).toBe(3);
    // 1.1 km at 20 km/h = 3.3 -> ceil 4 minutes
    expect(computeTravelMinutes(1.1, 20)).toBe(4);
    // ETA = prep + travel
    const km = haversineKm(12.9716, 77.5946, 13.04221, 77.61355);
    expect(computeEtaMinutes(10, 12.9716, 77.5946, 13.04221, 77.61355, 20)).toBe(
      10 + Math.ceil((km / 20) * 60),
    );
  });
});

describe("diet and allergen guardrails", () => {
  const vegPlain = { vegType: "veg", jainFriendly: false, allergens: [] as string[] };
  const vegJain = { vegType: "veg", jainFriendly: true, allergens: [] as string[] };
  const eggDish = { vegType: "egg", jainFriendly: false, allergens: ["egg"] };
  const nonvegDish = { vegType: "nonveg", jainFriendly: false, allergens: ["dairy"] };
  const peanutVeg = { vegType: "veg", jainFriendly: true, allergens: ["peanut"] };

  it("enforces diet rules for veg, jain, eggetarian, and nonveg", () => {
    expect(isDishAllowedForDiet(vegPlain, "veg")).toBe(true);
    expect(isDishAllowedForDiet(vegJain, "veg")).toBe(true);
    expect(isDishAllowedForDiet(eggDish, "veg")).toBe(false);
    expect(isDishAllowedForDiet(nonvegDish, "veg")).toBe(false);

    expect(isDishAllowedForDiet(vegJain, "jain")).toBe(true);
    expect(isDishAllowedForDiet(vegPlain, "jain")).toBe(false);
    expect(isDishAllowedForDiet(eggDish, "jain")).toBe(false);

    expect(isDishAllowedForDiet(vegPlain, "eggetarian")).toBe(true);
    expect(isDishAllowedForDiet(eggDish, "eggetarian")).toBe(true);
    expect(isDishAllowedForDiet(nonvegDish, "eggetarian")).toBe(false);

    expect(isDishAllowedForDiet(nonvegDish, "nonveg")).toBe(true);
  });

  it("blocks dishes containing any user allergen", () => {
    const blocked = new Set<Allergen>(["peanut", "dairy"]);
    expect(isDishSafe(peanutVeg, "jain", blocked)).toBe(false);
    expect(isDishSafe(nonvegDish, "nonveg", blocked)).toBe(false);
    expect(isDishSafe(vegJain, "jain", blocked)).toBe(true);
  });
});

describe("IST open_hours helper", () => {
  it("always rejects is_open=false", () => {
    expect(isOpenAtIstTime(false, "00:00-23:59", new Date(), false)).toBe(false);
    expect(isOpenAtIstTime(false, "00:00-23:59", new Date(), true)).toBe(false);
  });

  it("ignores open_hours when ENFORCE_OPEN_HOURS is false", () => {
    const midnightUtc = new Date("2026-12-23T00:00:00Z"); // 05:30 IST
    expect(isOpenAtIstTime(true, "18:00-02:00", midnightUtc, false)).toBe(true);
  });

  it("handles cross-midnight IST ranges when ENFORCE_OPEN_HOURS is true", () => {
    // 19:00 IST = 13:30 UTC -> open for 18:00-02:00
    expect(isOpenAtIstTime(true, "18:00-02:00", new Date("2026-12-23T13:30:00Z"), true)).toBe(true);
    // 01:00 IST = 19:30 UTC -> open for 18:00-02:00
    expect(isOpenAtIstTime(true, "18:00-02:00", new Date("2026-12-23T19:30:00Z"), true)).toBe(true);
    // 12:00 IST = 06:30 UTC -> closed for 18:00-02:00
    expect(isOpenAtIstTime(true, "18:00-02:00", new Date("2026-12-23T06:30:00Z"), true)).toBe(false);
  });
});
