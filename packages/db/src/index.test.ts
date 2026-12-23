import { describe, expect, it } from "vitest";
import { DB_PACKAGE_NAME } from "./index.js";

describe("@twiggy/db", () => {
  it("exports package identifier", () => {
    expect(DB_PACKAGE_NAME).toBe("@twiggy/db");
  });
});
