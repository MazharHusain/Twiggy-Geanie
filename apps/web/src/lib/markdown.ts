export type InlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "code"; value: string };

export type MarkdownBlock =
  | { type: "heading"; level: number; tokens: InlineToken[] }
  | { type: "paragraph"; lines: InlineToken[][] }
  | { type: "ul"; items: InlineToken[][] }
  | { type: "ol"; items: InlineToken[][] };

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;

export function parseInlineMarkdown(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ type: "text", value: input.slice(lastIndex, start) });
    }
    const raw = match[0];
    if (raw.startsWith("**") && raw.endsWith("**") && raw.length > 4) {
      tokens.push({ type: "bold", value: raw.slice(2, -2) });
    } else if (raw.startsWith("`") && raw.endsWith("`") && raw.length > 2) {
      tokens.push({ type: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("*") && raw.endsWith("*") && raw.length > 2) {
      tokens.push({ type: "italic", value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: "text", value: raw });
    }
    lastIndex = start + raw.length;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: "text", value: input.slice(lastIndex) });
  }

  return tokens;
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1]!.length,
        tokens: parseInlineMarkdown(headingMatch[2]!),
      });
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const itemMatch = /^[-*]\s+(.+)$/.exec(cur);
        if (!itemMatch) break;
        items.push(parseInlineMarkdown(itemMatch[1]!));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const itemMatch = /^\d+\.\s+(.+)$/.exec(cur);
        if (!itemMatch) break;
        items.push(parseInlineMarkdown(itemMatch[1]!));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    const paraLines: InlineToken[][] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (!cur || /^(#{1,3})\s+/.test(cur) || /^[-*]\s+/.test(cur) || /^\d+\.\s+/.test(cur)) {
        break;
      }
      paraLines.push(parseInlineMarkdown(cur));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", lines: paraLines });
    }
  }

  return blocks;
}

export function getFriendlyToolLabel(
  name: string,
  args: Record<string, unknown>,
  isError?: boolean,
): string {
  let label: string;
  switch (name) {
    case "search_restaurants": {
      if (typeof args.query === "string" && args.query.trim()) {
        label = `Searched for "${args.query.trim()}"`;
      } else if (typeof args.cuisine === "string" && args.cuisine.trim()) {
        label = `Searched ${args.cuisine.trim()} restaurants`;
      } else {
        label = "Searched nearby restaurants";
      }
      break;
    }
    case "get_menu":
      label = "Checked the menu";
      break;
    case "add_to_cart":
      label = "Added item to your cart";
      break;
    case "update_cart":
      label = Number(args.quantity) === 0 ? "Removed item from your cart" : "Updated item quantity";
      break;
    case "view_cart":
      label = "Checked your cart";
      break;
    case "preview_order":
      label = "Prepared your order summary";
      break;
    case "place_order":
      label = "Placed your order";
      break;
    case "track_order":
      label = "Checked order status";
      break;
    case "cancel_order":
      label = "Cancelled your order";
      break;
    default:
      label = "Checked your request";
      break;
  }

  return isError ? `${label} (couldn't complete)` : label;
}
