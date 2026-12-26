import { describe, expect, it } from "vitest";
import {
  consumePendingCraving,
  hasPendingCraving,
  savePendingCraving,
  type StorageLike,
} from "./pendingCraving.js";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("pending craving sessionStorage handoff", () => {
  it("saves, persists through navigation/login, and consumes exactly once", () => {
    const store = createMemoryStorage();
    expect(hasPendingCraving(store)).toBe(false);
    expect(consumePendingCraving(store)).toBeNull();

    expect(savePendingCraving("  spicy veg dosa under 300  ", store)).toBe(true);
    expect(hasPendingCraving(store)).toBe(true);

    // Checking existence does not clear it (survives redirect through login/signup)
    expect(hasPendingCraving(store)).toBe(true);

    // Consuming returns trimmed text and clears it immediately
    expect(consumePendingCraving(store)).toBe("spicy veg dosa under 300");
    expect(hasPendingCraving(store)).toBe(false);
    expect(consumePendingCraving(store)).toBeNull();
  });

  it("ignores empty or whitespace-only requests", () => {
    const store = createMemoryStorage();
    expect(savePendingCraving("   ", store)).toBe(false);
    expect(hasPendingCraving(store)).toBe(false);
  });
});
