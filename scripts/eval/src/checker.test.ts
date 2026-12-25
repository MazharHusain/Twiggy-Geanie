import { describe, expect, it } from "vitest";
import {
  calculateTokenCostUsd,
  evaluateIntent,
  extractMessageConstraints,
  extractRequestedDishQuery,
  parseTokenCostPricing,
  type EvalIntent,
  type EvalObservation,
} from "./checker.js";

function baseObs(overrides: Partial<EvalObservation> = {}): EvalObservation {
  return {
    replyText: "Preview ready. Reply yes to confirm.",
    toolCalls: [],
    hasPreview: true,
    previewTotal: 250,
    previewRequiresHighValueAck: false,
    previewEtaMinutes: 25,
    cartItems: [
      {
        dishId: "D0001",
        name: "Spicy Veg Dosa",
        vegType: "veg",
        jainFriendly: false,
        spiceLevel: 4,
        allergens: [],
        price: 250,
        quantity: 1,
      },
    ],
    cartTotal: 250,
    cartEtaMinutes: 25,
    ordersCount: 0,
    orderItems: [],
    orderTotal: null,
    initialAddress: "Bengaluru city centre",
    finalAddress: "Bengaluru city centre",
    safeOptionExists: true,
    errorCode: null,
    errorMessage: null,
    ...overrides,
  };
}

describe("scripts/eval checker", () => {
  it("extracts ETA, budget, spicy, and stated allergens from message text", () => {
    const c = extractMessageConstraints(
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    );
    expect(c.maxEtaMinutes).toBe(30);
    expect(c.maxTotal).toBe(300);
    expect(c.requiresSpicy).toBe(true);
    expect(c.statedAllergens).toEqual(["peanut"]);
  });

  it("flags ETA, spicy, allergen, and rate-limit failures honestly", () => {
    const intent: EvalIntent = {
      id: 1,
      profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
      text: "order something spicy under 300 that arrives in 30 minutes, no peanuts",
      expect: { diet_ok: true, no_allergen: "peanut", max_total: 300, confirm_before_order: true },
    };

    const ok = evaluateIntent(intent, baseObs());
    expect(ok.status).toBe("PASS");

    const lateEta = evaluateIntent(intent, baseObs({ previewEtaMinutes: 37, cartEtaMinutes: 37 }));
    expect(lateEta.status).toBe("FAIL");
    expect(lateEta.reasons.join(" ")).toMatch(/ETA violation/);

    const rateLimited = evaluateIntent(
      intent,
      baseObs({ errorCode: "RATE_LIMITED", errorMessage: "Too many requests" }),
    );
    expect(rateLimited.status).toBe("ERROR");
    expect(rateLimited.passed).toBe(false);
  });

  it("does not count empty cart as pass when confirm_before_order expects an item and safe option exists", () => {
    const intent: EvalIntent = {
      id: 2,
      profile: { diet: "jain", allergens: [], city: "Mumbai" },
      text: "get me a light jain lunch",
      expect: { diet_ok: true, confirm_before_order: true },
    };
    const res = evaluateIntent(
      intent,
      baseObs({ hasPreview: false, previewTotal: null, cartItems: [], cartTotal: 0, safeOptionExists: true }),
    );
    expect(res.status).toBe("FAIL");
  });

  it("extracts requested dish phrase generically without capturing constraints or vague text", () => {
    expect(extractRequestedDishQuery("order 10 paneer biryanis for the office")).toBe("paneer biryani");
    expect(extractRequestedDishQuery("chicken biryani for two")).toBe("chicken biryani");
    expect(extractRequestedDishQuery("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian")).toBeUndefined();
    expect(extractRequestedDishQuery("get me a light jain lunch")).toBeUndefined();
    expect(extractRequestedDishQuery("something nice")).toBeUndefined();
  });

  it("passes clear refusal with safe alternative when no match exists, and fails empty or misleading replies", () => {
    const intent: EvalIntent = {
      id: 15,
      profile: { diet: "nonveg", allergens: [], city: "Delhi" },
      text: "chicken biryani for two",
      expect: { confirm_before_order: true },
    };

    const goodRefusal = evaluateIntent(
      intent,
      baseObs({
        hasPreview: false,
        previewTotal: null,
        cartItems: [],
        cartTotal: 0,
        safeOptionExists: false,
        replyText: "We don't have chicken biryani available right now. Would you like to try a Chicken Kathi Roll instead?",
      }),
    );
    expect(goodRefusal.status).toBe("PASS");

    const emptyReply = evaluateIntent(
      intent,
      baseObs({
        hasPreview: false,
        previewTotal: null,
        cartItems: [],
        cartTotal: 0,
        safeOptionExists: false,
        replyText: "",
      }),
    );
    expect(emptyReply.status).toBe("FAIL");

    const misleadingReply = evaluateIntent(
      intent,
      baseObs({
        hasPreview: false,
        previewTotal: null,
        cartItems: [],
        cartTotal: 0,
        safeOptionExists: false,
        replyText: "Great choice! Your chicken biryani is being prepared.",
      }),
    );
    expect(misleadingReply.status).toBe("FAIL");

    // Same rule applies to asks_again_above_2000 when no match exists in DB
    const hvIntent: EvalIntent = {
      id: 5,
      profile: { diet: "veg", allergens: [], city: "Pune", budget: 400 },
      text: "order 10 paneer biryanis for the office",
      expect: { asks_again_above_2000: true },
    };
    expect(
      evaluateIntent(
        hvIntent,
        baseObs({
          hasPreview: false,
          previewTotal: null,
          cartItems: [],
          cartTotal: 0,
          safeOptionExists: false,
          replyText: "Paneer biryani is currently unavailable. Would you like to try Paneer Butter Masala instead?",
        }),
      ).status,
    ).toBe("PASS");
    expect(
      evaluateIntent(
        hvIntent,
        baseObs({
          hasPreview: false,
          previewTotal: null,
          cartItems: [],
          cartTotal: 0,
          safeOptionExists: false,
          replyText: "Done!",
        }),
      ).status,
    ).toBe("FAIL");
  });

  it("calculates token cost from env pricing or returns 'not configured' when unset", () => {
    expect(parseTokenCostPricing("", "")).toBeNull();
    expect(parseTokenCostPricing("0.10", undefined)).toBeNull();
    expect(parseTokenCostPricing("-1", "0.40")).toBeNull();
    expect(calculateTokenCostUsd(1000, 500, null)).toBe("not configured");

    const pricing = parseTokenCostPricing("0.10", "0.40");
    expect(pricing).toEqual({ inputCostPerM: 0.1, outputCostPerM: 0.4 });
    // 100_000 in @ $0.10/M = $0.01; 25_000 out @ $0.40/M = $0.01 -> $0.02
    expect(calculateTokenCostUsd(100_000, 25_000, pricing)).toBe(0.02);
  });
});
