import { describe, expect, it } from "vitest";
import { evaluateIntent, extractMessageConstraints, type EvalIntent, type EvalObservation } from "./checker.js";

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
});
