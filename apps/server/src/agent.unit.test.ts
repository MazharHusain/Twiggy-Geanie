import { describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import {
  AgentSessionStore,
  buildAgentTools,
  buildSystemPrompt,
  confirmPendingOrder,
  formatLlmError,
  isRateLimitError,
  runAgentTurn,
  type AgentEvent,
  type McpCaller,
} from "./agent.js";

function makeMockTextModel(reply: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: reply },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 10, text: 10, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  });
}

function makeMockCaller(impl?: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; isError: boolean }>): McpCaller {
  return {
    callTool: vi.fn(impl ?? (async () => ({ data: {}, isError: false }))),
    close: vi.fn(async () => {}),
  };
}

describe("Genie agent unit tests (mocked LLM)", () => {
  it("restricts the system prompt strictly to food ordering and refuses off-topic requests", () => {
    const prompt = buildSystemPrompt({
      diet: "veg",
      allergens: ["peanut"],
      city: "Delhi",
      default_budget: 500,
    });
    expect(prompt).toMatch(/Strict scope/i);
    expect(prompt).toMatch(/off-topic/i);
    expect(prompt).toMatch(/do NOT answer it and do NOT call any tools/i);
  });

  it("never exposes place_order to the LLM", () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller();
    const tools = buildAgentTools(caller, sessions.get("user-a"), [], () => {});
    const names = Object.keys(tools).sort();
    expect(names).not.toContain("place_order");
    expect(names).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "preview_order",
      "search_restaurants",
      "track_order",
      "update_cart",
      "view_cart",
    ]);
  });

  it("asks one clarifying question for a vague request with no cart/order mutation", async () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller();
    const events: AgentEvent[] = [];
    const model = makeMockTextModel("What cuisine or dish are you in the mood for today?");

    await runAgentTurn({
      userId: "user-a",
      message: "something nice",
      sessions,
      caller,
      model,
      onEvent: (e) => events.push(e),
    });

    expect(caller.callTool).not.toHaveBeenCalled();
    const done = events.find((e) => e.type === "done");
    expect(done?.type === "done" && done.text).toMatch(/\?$/);
    expect(sessions.get("user-a").messages).toHaveLength(2);
    expect(sessions.get("user-b").messages).toHaveLength(0);
  });

  it("places a normal previewed order only after explicit yes and clears preview", async () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller(async (name) => {
      if (name === "place_order") {
        return { data: { order_id: "ord-123", status: "PLACED", eta_minutes: 25 }, isError: false };
      }
      return { data: {}, isError: false };
    });

    sessions.get("user-a").pendingPreview = {
      confirmation_id: "conf-1",
      total: 350,
      eta_minutes: 25,
      address: "100 MG Road",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      requires_high_value_ack: false,
      requires_over_budget_ack: false,
      high_value_acked: false,
      over_budget_acked: false,
      cart: {},
    };

    // User B cannot confirm User A's preview
    const eventsB: AgentEvent[] = [];
    await confirmPendingOrder({
      userId: "user-b",
      sessions,
      caller,
      confirmationId: "conf-1",
      onEvent: (e) => eventsB.push(e),
    });
    expect(caller.callTool).not.toHaveBeenCalled();

    // User A says "yes" -> server calls place_order
    const eventsA: AgentEvent[] = [];
    await runAgentTurn({
      userId: "user-a",
      message: "yes",
      sessions,
      caller,
      onEvent: (e) => eventsA.push(e),
    });

    expect(caller.callTool).toHaveBeenCalledWith("place_order", { confirmation_id: "conf-1" });
    expect(eventsA.some((e) => e.type === "order")).toBe(true);
    expect(sessions.get("user-a").pendingPreview).toBeNull();
  });

  it("requires separate second yes for high value (>2000) and over budget", async () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller(async (name) => {
      if (name === "place_order") {
        return { data: { order_id: "ord-hv", status: "PLACED", eta_minutes: 30 }, isError: false };
      }
      return { data: {}, isError: false };
    });

    sessions.get("user-a").pendingPreview = {
      confirmation_id: "conf-hv",
      total: 2500,
      eta_minutes: 30,
      address: "100 MG Road",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      requires_high_value_ack: true,
      requires_over_budget_ack: true,
      high_value_acked: false,
      over_budget_acked: false,
      cart: {},
    };

    // First "yes" asks for high-value ack — does NOT call place_order
    const e1: AgentEvent[] = [];
    await runAgentTurn({ userId: "user-a", message: "yes", sessions, caller, onEvent: (e) => e1.push(e) });
    expect(caller.callTool).not.toHaveBeenCalled();
    expect(e1.find((e) => e.type === "done")?.type === "done" && (e1.find((e) => e.type === "done") as Extract<AgentEvent, { type: "done" }>).text).toMatch(/2,000/);

    // Second "yes" asks for over-budget ack — does NOT call place_order
    const e2: AgentEvent[] = [];
    await runAgentTurn({ userId: "user-a", message: "yes", sessions, caller, onEvent: (e) => e2.push(e) });
    expect(caller.callTool).not.toHaveBeenCalled();
    expect(e2.find((e) => e.type === "done")?.type === "done" && (e2.find((e) => e.type === "done") as Extract<AgentEvent, { type: "done" }>).text).toMatch(/budget/i);

    // Third "yes" places the order with BOTH acks true
    const e3: AgentEvent[] = [];
    await runAgentTurn({ userId: "user-a", message: "yes", sessions, caller, onEvent: (e) => e3.push(e) });
    expect(caller.callTool).toHaveBeenCalledWith("place_order", {
      confirmation_id: "conf-hv",
      high_value_ack: true,
      over_budget_ack: true,
    });
    expect(sessions.get("user-a").pendingPreview).toBeNull();
  });

  it("cancels pending preview when any cart tool succeeds or user says no", async () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller(async () => ({ data: { items: [] }, isError: false }));
    const session = sessions.get("user-a");

    session.pendingPreview = {
      confirmation_id: "conf-old",
      total: 300,
      eta_minutes: 20,
      address: "Addr",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      requires_high_value_ack: false,
      requires_over_budget_ack: false,
      high_value_acked: false,
      over_budget_acked: false,
      cart: {},
    };

    const tools = buildAgentTools(caller, session, [], () => {});
    await tools.update_cart!.execute!({ dish_id: "D0001", quantity: 2 }, { toolCallId: "1", messages: [] });
    expect(session.pendingPreview).toBeNull();

    // Saying "no" cancels preview without calling place_order
    session.pendingPreview = {
      confirmation_id: "conf-2",
      total: 300,
      eta_minutes: 20,
      address: "Addr",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      requires_high_value_ack: false,
      requires_over_budget_ack: false,
      high_value_acked: false,
      over_budget_acked: false,
      cart: {},
    };
    await runAgentTurn({ userId: "user-a", message: "no", sessions, caller, onEvent: () => {} });
    expect(session.pendingPreview).toBeNull();
    expect(caller.callTool).not.toHaveBeenCalledWith("place_order", expect.anything());
  });

  it("handles LLM rate limits clearly without retrying or leaking secrets", async () => {
    expect(isRateLimitError(new Error("429 RESOURCE_EXHAUSTED"))).toBe(true);
    expect(formatLlmError(new Error("429 quota exceeded")).code).toBe("RATE_LIMITED");

    let calls = 0;
    const rateLimitedModel = new MockLanguageModelV4({
      doStream: async () => {
        calls++;
        throw new Error("429 Too Many Requests: RESOURCE_EXHAUSTED secret-key-leak");
      },
    });

    const sessions = new AgentSessionStore();
    const caller = makeMockCaller();
    const events: AgentEvent[] = [];

    await runAgentTurn({
      userId: "user-a",
      message: "biryani under 300",
      sessions,
      caller,
      model: rateLimitedModel,
      onEvent: (e) => events.push(e),
    });

    expect(calls).toBe(1); // Does not retry on 429
    const errEvent = events.find((e) => e.type === "error");
    expect(errEvent?.type).toBe("error");
    if (errEvent?.type === "error") {
      expect(errEvent.code).toBe("RATE_LIMITED");
      expect(errEvent.message).not.toContain("secret-key-leak");
    }
  });

  it("never returns an empty reply and includes timing and user profile context", async () => {
    const emptyModel = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            {
              type: "finish",
              finishReason: { unified: "stop", raw: "stop" },
              usage: {
                inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 0, text: 0, reasoning: undefined },
              },
            },
          ],
        }),
      }),
    });

    const prompt = buildSystemPrompt({
      diet: "jain",
      allergens: ["shellfish", "peanut"],
      city: "Chennai",
      default_budget: 500,
    });
    expect(prompt).toContain("jain");
    expect(prompt).toContain("shellfish, peanut");
    expect(prompt).toContain("Chennai");

    const sessions = new AgentSessionStore();
    const caller = makeMockCaller();
    const events: AgentEvent[] = [];

    await runAgentTurn({
      userId: "user-empty",
      message: "find food",
      sessions,
      caller,
      model: emptyModel,
      onEvent: (e) => events.push(e),
    });

    const done = events.find((e) => e.type === "done") as Extract<AgentEvent, { type: "done" }> | undefined;
    expect(done).toBeDefined();
    expect(done!.text.trim().length).toBeGreaterThan(0);
    expect(done!.text).toMatch(/not placed any order/i);
    expect(done!.timing).toBeDefined();
    expect(done!.timing!.total_ms).toBeGreaterThanOrEqual(0);
  });

  it("documents search_restaurants query constraints clearly", () => {
    const sessions = new AgentSessionStore();
    const caller = makeMockCaller();
    const tools = buildAgentTools(caller, sessions.get("user-desc"), [], () => {});
    expect(tools.search_restaurants?.description).toMatch(/omit `query`/i);
  });

  it("accumulates token usage across all tool-loop steps", async () => {
    let callIdx = 0;
    const multiStepModel = new MockLanguageModelV4({
      doStream: async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            stream: simulateReadableStream({
              chunks: [
                {
                  type: "tool-call",
                  toolCallId: "tc-1",
                  toolName: "view_cart",
                  input: "{}",
                },
                {
                  type: "finish",
                  finishReason: { unified: "tool-calls", raw: "tool_calls" },
                  usage: {
                    inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
                    outputTokens: { total: 20, text: 20, reasoning: undefined },
                  },
                },
              ],
            }),
          };
        }
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t1" },
              { type: "text-delta", id: "t1", delta: "Your cart is empty." },
              { type: "text-end", id: "t1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: "stop" },
                usage: {
                  inputTokens: { total: 150, noCache: 150, cacheRead: undefined, cacheWrite: undefined },
                  outputTokens: { total: 30, text: 30, reasoning: undefined },
                },
              },
            ],
          }),
        };
      },
    });

    const sessions = new AgentSessionStore();
    const caller = makeMockCaller(async () => ({ data: { items: [] }, isError: false }));
    const events: AgentEvent[] = [];

    await runAgentTurn({
      userId: "user-usage",
      message: "view cart",
      sessions,
      caller,
      model: multiStepModel,
      onEvent: (e) => events.push(e),
    });

    const done = events.find((e) => e.type === "done") as Extract<AgentEvent, { type: "done" }> | undefined;
    expect(done).toBeDefined();
    expect(done!.usage).toEqual({
      input_tokens: 250,
      output_tokens: 50,
      total_tokens: 300,
    });
  });
});
