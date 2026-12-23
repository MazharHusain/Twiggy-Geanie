import { describe, expect, it } from "vitest";
import { CORE_PACKAGE_NAME, getHealth } from "./index.js";

describe("@twiggy/core", () => {
  it("returns validated health payload", () => {
    expect(CORE_PACKAGE_NAME).toBe("@twiggy/core");
    expect(getHealth("twiggy-server")).toEqual({
      ok: true,
      service: "twiggy-server",
      dbPackage: "@twiggy/db",
    });
  });
});
