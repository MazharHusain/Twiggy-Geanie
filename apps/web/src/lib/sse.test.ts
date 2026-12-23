import { describe, expect, it } from "vitest";
import { parseSseBuffer } from "./sse.js";

describe("SSE buffer parser", () => {
  it("parses complete events and keeps incomplete trailing chunks", () => {
    const input = 'data: {"type":"text_delta","text":"Hi"}\n\ndata: {"type":"done","text":"Hi"}';
    const first = parseSseBuffer<{ type: string; text: string }>(input);
    expect(first.events).toEqual([{ type: "text_delta", text: "Hi" }]);
    expect(first.rest).toBe('data: {"type":"done","text":"Hi"}');

    const second = parseSseBuffer<{ type: string; text: string }>(`${first.rest}\n\n`);
    expect(second.events).toEqual([{ type: "done", text: "Hi" }]);
    expect(second.rest).toBe("");
  });

  it("handles CRLF line endings and skips malformed JSON", () => {
    const input = 'data: {bad}\r\n\r\ndata: {"ok":true}\r\n\r\n';
    const parsed = parseSseBuffer<{ ok: boolean }>(input);
    expect(parsed.events).toEqual([{ ok: true }]);
    expect(parsed.rest).toBe("");
  });
});
