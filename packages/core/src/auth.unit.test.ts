import { describe, expect, it } from "vitest";
import {
  DIETS,
  generateBearerToken,
  hashPassword,
  hashToken,
  normalizeAllergens,
  normalizeCity,
  verifyPassword,
} from "./index.js";

describe("core auth helpers", () => {
  it("supports all 4 diets including eggetarian", () => {
    expect(DIETS).toEqual(["veg", "jain", "eggetarian", "nonveg"]);
  });

  it("normalizes allergen synonyms and rejects unknown allergens", () => {
    expect(normalizeAllergens(["groundnut", "MILK", "wheat", "prawns", "cashew"])).toEqual([
      "peanut",
      "dairy",
      "gluten",
      "shellfish",
      "tree_nut",
    ]);
    expect(() => normalizeAllergens(["unicorn_dust"])).toThrow(/Unknown allergen/);
  });

  it("normalizes cities case-insensitively and rejects unknown cities", () => {
    expect(normalizeCity("bengaluru")).toBe("Bengaluru");
    expect(normalizeCity("  MUMBAI ")).toBe("Mumbai");
    expect(() => normalizeCity("Atlantis")).toThrow(/Unsupported city/);
  });

  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("super-secret-123");
    expect(hash).not.toBe("super-secret-123");
    expect(hash.startsWith("$2")).toBe(true);
    expect(await verifyPassword("super-secret-123", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("generates random bearer tokens and hashes with SHA-256", () => {
    const t1 = generateBearerToken();
    const t2 = generateBearerToken();
    expect(t1).not.toBe(t2);
    const h1 = hashToken(t1);
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(t1);
  });
});
