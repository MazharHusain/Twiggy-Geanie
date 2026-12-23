import { describe, expect, it } from "vitest";
import { ORDER_STATUS_SEQUENCE, canCancelOrder, computeOrderStatusAndTimeline } from "./index.js";

describe("order lifecycle helpers", () => {
  const start = new Date("2026-12-23T10:00:00.000Z");

  it("computes the full status sequence from created_at and SIM_STEP_SECONDS", () => {
    const stepSec = 10;
    ORDER_STATUS_SEQUENCE.forEach((expectedStatus, index) => {
      const now = new Date(start.getTime() + index * stepSec * 1000 + 1000);
      const { status, timeline } = computeOrderStatusAndTimeline("PLACED", start, [], now, stepSec);
      expect(status).toBe(expectedStatus);
      expect(timeline.map((t) => t.status)).toEqual(ORDER_STATUS_SEQUENCE.slice(0, index + 1));
    });

    // Stays DELIVERED long after completion
    const late = new Date(start.getTime() + 999 * stepSec * 1000);
    expect(computeOrderStatusAndTimeline("PLACED", start, [], late, stepSec).status).toBe("DELIVERED");
  });

  it("preserves CANCELLED status and stored timeline", () => {
    const cancelAt = new Date(start.getTime() + 5000);
    const { status, timeline } = computeOrderStatusAndTimeline(
      "CANCELLED",
      start,
      [
        { status: "CANCELLED", at: cancelAt },
        { status: "PLACED", at: start },
      ],
      new Date(start.getTime() + 100_000),
      10,
    );
    expect(status).toBe("CANCELLED");
    expect(timeline.map((t) => t.status)).toEqual(["PLACED", "CANCELLED"]);
  });

  it("allows cancel only in PLACED or ACCEPTED", () => {
    expect(canCancelOrder("PLACED")).toBe(true);
    expect(canCancelOrder("ACCEPTED")).toBe(true);
    expect(canCancelOrder("PREPARING")).toBe(false);
    expect(canCancelOrder("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrder("DELIVERED")).toBe(false);
    expect(canCancelOrder("CANCELLED")).toBe(false);
  });
});
