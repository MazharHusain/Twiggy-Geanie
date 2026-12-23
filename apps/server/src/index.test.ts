import { describe, expect, it } from "vitest";
import { createApp } from "./index.js";

describe("@twiggy/server", () => {
  it("creates an Express application", () => {
    const app = createApp();
    expect(typeof app.use).toBe("function");
    expect(typeof app.get).toBe("function");
  });
});
