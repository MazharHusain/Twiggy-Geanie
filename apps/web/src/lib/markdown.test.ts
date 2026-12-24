import { describe, expect, it } from "vitest";
import { getFriendlyToolLabel, parseInlineMarkdown, parseMarkdownBlocks } from "./markdown.js";

describe("Safe Markdown parser", () => {
  it("parses bold, italic, and inline code without leaking raw markers", () => {
    const tokens = parseInlineMarkdown("Added **Mysore Dosa** (*spicy*) — code `D0001`");
    expect(tokens).toEqual([
      { type: "text", value: "Added " },
      { type: "bold", value: "Mysore Dosa" },
      { type: "text", value: " (" },
      { type: "italic", value: "spicy" },
      { type: "text", value: ") — code " },
      { type: "code", value: "D0001" },
    ]);
  });

  it("parses headings, bullet lists, numbered lists, and keeps HTML as plain text", () => {
    const md = [
      "## Summary",
      "- **Total:** ₹272",
      "- ETA: 19 mins",
      "",
      "<script>alert(1)</script>",
    ].join("\n");

    const blocks = parseMarkdownBlocks(md);
    expect(blocks[0]).toEqual({
      type: "heading",
      level: 2,
      tokens: [{ type: "text", value: "Summary" }],
    });
    expect(blocks[1]?.type).toBe("ul");
    expect(blocks[2]).toEqual({
      type: "paragraph",
      lines: [[{ type: "text", value: "<script>alert(1)</script>" }]],
    });
  });

  it("formats tool calls as short customer-friendly steps", () => {
    expect(getFriendlyToolLabel("search_restaurants", { query: "dosa" })).toBe('Searched for "dosa"');
    expect(getFriendlyToolLabel("search_restaurants", { cuisine: "South Indian" })).toBe(
      "Searched South Indian restaurants",
    );
    expect(getFriendlyToolLabel("search_restaurants", { veg: true })).toBe("Searched nearby restaurants");
    expect(getFriendlyToolLabel("add_to_cart", { dish_id: "D0001" })).toBe("Added item to your cart");
    expect(getFriendlyToolLabel("update_cart", { quantity: 0 })).toBe("Removed item from your cart");
    expect(getFriendlyToolLabel("preview_order", {})).toBe("Prepared your order summary");
    expect(getFriendlyToolLabel("add_to_cart", { dish_id: "D0001" }, true)).toBe(
      "Added item to your cart (couldn't complete)",
    );
  });
});
