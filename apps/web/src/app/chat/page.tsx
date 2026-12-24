"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  STATUS_LABELS,
  STATUS_SEQUENCE,
  type AgentStreamEvent,
  type CartState,
  type OrderDetail,
  type PendingPreview,
  type ToolTraceEntry,
} from "@/lib/constants";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { getFriendlyToolLabel } from "@/lib/markdown";
import { readSseStream } from "@/lib/sse";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  toolCalls: ToolTraceEntry[];
  streaming?: boolean;
}

const STARTER_PROMPTS = [
  "Find me a spicy veg dish under 300",
  "Something nice for dinner",
  "I'm allergic to peanuts, suggest something safe",
];

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function ChatPage() {
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [chatError, setChatError] = useState<{ code?: string; message: string } | null>(null);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartBusyDish, setCartBusyDish] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PendingPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [overBudgetChecked, setOverBudgetChecked] = useState(false);

  const [activeOrder, setActiveOrder] = useState<OrderDetail | null>(null);
  const [orderStreamError, setOrderStreamError] = useState<string | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const orderStreamAbortRef = useRef<AbortController | null>(null);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as CartState;
      setCart(data);
    } catch {
      // Keep previous cart state if transient network blip occurs.
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      await refreshCart();
      if (active) setLoading(false);
    }
    void init();
    return () => {
      active = false;
      orderStreamAbortRef.current?.abort();
    };
  }, [refreshCart]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const startOrderStream = useCallback((orderId: string) => {
    orderStreamAbortRef.current?.abort();
    const controller = new AbortController();
    orderStreamAbortRef.current = controller;
    setOrderStreamError(null);

    void (async () => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/stream`, {
          method: "GET",
          headers: { accept: "text/event-stream" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          setOrderStreamError("Live order updates could not start. Check Orders page.");
          return;
        }
        await readSseStream<OrderDetail>(res, (orderEvent) => {
          setActiveOrder(orderEvent);
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setOrderStreamError("Live status connection interrupted. View updates in Orders.");
      }
    })();
  }, []);

  const consumeAgentResponse = useCallback(
    async (res: Response, assistantId: string) => {
      let cartTouched = false;

      await readSseStream<AgentStreamEvent>(res, (event) => {
        if (event.type === "text_delta") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: m.text + event.text } : m,
            ),
          );
        } else if (event.type === "tool_call") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, toolCalls: [...m.toolCalls, { name: event.name, args: event.args }] }
                : m,
            ),
          );
        } else if (event.type === "tool_result") {
          if (
            !event.isError &&
            (event.name === "add_to_cart" ||
              event.name === "update_cart" ||
              event.name === "place_order")
          ) {
            cartTouched = true;
          }
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const next = [...m.toolCalls];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i]!.name === event.name && next[i]!.result === undefined) {
                  next[i] = { ...next[i]!, result: event.result, isError: event.isError };
                  break;
                }
              }
              return { ...m, toolCalls: next };
            }),
          );
        } else if (event.type === "preview") {
          setPreview(event.preview);
          setHighValueChecked(event.preview.high_value_acked);
          setOverBudgetChecked(event.preview.over_budget_acked);
        } else if (event.type === "order") {
          setPreview(null);
          setHighValueChecked(false);
          setOverBudgetChecked(false);
          cartTouched = true;
          if (event.order.order_id) {
            startOrderStream(event.order.order_id);
          }
        } else if (event.type === "error") {
          setChatError({ code: event.code, message: event.message });
        } else if (event.type === "done") {
          setPreview(event.pending_preview);
          if (!event.pending_preview) {
            setHighValueChecked(false);
            setOverBudgetChecked(false);
          } else {
            setHighValueChecked(event.pending_preview.high_value_acked);
            setOverBudgetChecked(event.pending_preview.over_budget_acked);
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    text: m.text || event.text,
                    toolCalls: m.toolCalls.length > 0 ? m.toolCalls : event.tool_calls,
                    streaming: false,
                  }
                : m,
            ),
          );
        }
      });

      if (cartTouched) {
        await refreshCart();
      }
    },
    [refreshCart, startOrderStream],
  );

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    if (!text || sending || confirming) return;

    setChatError(null);
    setCartError(null);
    setInput("");
    setSending(true);

    const userMsg: ChatMessage = { id: makeId(), role: "user", text, toolCalls: [] };
    const assistantId = makeId();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      text: "",
      toolCalls: [],
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text }),
      });

      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        const msg = data?.error?.message ?? "Failed to send message.";
        setChatError({ code: data?.error?.code, message: msg });
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        return;
      }

      await consumeAgentResponse(res, assistantId);
    } catch {
      setChatError({ message: "Network error while talking to Genie. Please try again." });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, text: m.text || "Could not reach Genie.", streaming: false }
            : m,
        ),
      );
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  async function handleConfirmPreview() {
    if (!preview || confirming || sending) return;
    if (preview.requires_high_value_ack && !highValueChecked) return;
    if (preview.requires_over_budget_ack && !overBudgetChecked) return;

    setChatError(null);
    setConfirming(true);

    const assistantId = makeId();
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: "assistant", text: "", toolCalls: [], streaming: true },
    ]);

    try {
      const res = await fetch("/api/chat/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          high_value_ack: preview.requires_high_value_ack ? highValueChecked : undefined,
          over_budget_ack: preview.requires_over_budget_ack ? overBudgetChecked : undefined,
        }),
      });

      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        setChatError({ code: data?.error?.code, message: data?.error?.message ?? "Confirmation failed." });
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        return;
      }

      await consumeAgentResponse(res, assistantId);
    } catch {
      setChatError({ message: "Network error while placing order. Check Orders before retrying." });
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
    } finally {
      setConfirming(false);
    }
  }

  async function handleCartQuantity(dishId: string, nextQuantity: number) {
    setCartError(null);
    setCartBusyDish(dishId);
    try {
      const res =
        nextQuantity <= 0
          ? await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: "DELETE" })
          : await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ quantity: nextQuantity }),
            });
      const data = (await res.json()) as CartState & { error?: { message?: string } };
      if (!res.ok) {
        setCartError(data.error?.message ?? "Could not update cart.");
        return;
      }
      setCart(data);
      // Any cart change invalidates the active preview.
      setPreview(null);
      setHighValueChecked(false);
      setOverBudgetChecked(false);
    } catch {
      setCartError("Network error while updating cart.");
    } finally {
      setCartBusyDish(null);
    }
  }

  async function handleCancelActiveOrder() {
    if (!activeOrder || cancellingOrder) return;
    setOrderStreamError(null);
    setCancellingOrder(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(activeOrder.order_id)}/cancel`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        status?: string;
        timeline?: { status: string; at: string }[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setOrderStreamError(data.error?.message ?? "Could not cancel order.");
        return;
      }
      setActiveOrder((prev) =>
        prev
          ? {
              ...prev,
              status: "CANCELLED",
              timeline: data.timeline ?? prev.timeline,
            }
          : null,
      );
      orderStreamAbortRef.current?.abort();
    } catch {
      setOrderStreamError("Network error while cancelling order.");
    } finally {
      setCancellingOrder(false);
    }
  }

  async function handleResetChat() {
    setChatError(null);
    await fetch("/api/chat/reset", { method: "POST" });
    setMessages([]);
    setPreview(null);
    setHighValueChecked(false);
    setOverBudgetChecked(false);
  }

  if (loading) {
    return (
      <section className="chat-shell">
        <div className="card" style={{ minHeight: 360 }}>
          <div className="skeleton" style={{ width: "35%", height: 24, marginBottom: 18 }} />
          <div className="skeleton" style={{ width: "75%", height: 42, marginBottom: 12 }} />
          <div className="skeleton" style={{ width: "60%", height: 42 }} />
        </div>
        <div className="card" style={{ minHeight: 220 }}>
          <div className="skeleton" style={{ width: "45%", height: 24, marginBottom: 14 }} />
          <div className="skeleton" style={{ width: "100%", height: 60 }} />
        </div>
      </section>
    );
  }

  if (unauthenticated) {
    return (
      <section className="card empty-state">
        <h1 className="page-title">Sign in to chat with Genie</h1>
        <p className="page-subtitle">Your diet, allergens, cart, and order confirmations are tied to your account.</p>
        <div className="hero-actions" style={{ justifyContent: "center" }}>
          <Link href="/login" className="btn btn-primary">
            Log in
          </Link>
          <Link href="/signup" className="btn btn-secondary">
            Sign up
          </Link>
        </div>
      </section>
    );
  }

  const canSubmitConfirm =
    Boolean(preview) &&
    !confirming &&
    !sending &&
    (!preview?.requires_high_value_ack || highValueChecked) &&
    (!preview?.requires_over_budget_ack || overBudgetChecked);

  const canCancelActiveOrder =
    activeOrder?.status === "PLACED" || activeOrder?.status === "ACCEPTED";

  const activeStepIndex = activeOrder
    ? STATUS_SEQUENCE.indexOf(activeOrder.status as (typeof STATUS_SEQUENCE)[number])
    : -1;

  return (
    <section className="chat-shell">
      <div className="card chat-panel">
        <div className="chat-topbar">
          <div>
            <strong style={{ fontSize: "1.02rem" }}>Genie Chat</strong>
            <div className="muted" style={{ fontSize: "0.82rem" }}>
              Your food ordering assistant · nothing is ordered without your confirmation
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleResetChat()}
            disabled={sending || confirming}
          >
            New chat
          </button>
        </div>

        <div className="chat-messages">
          {messages.length === 0 ? (
            <div className="empty-state" style={{ margin: "auto 0" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.15rem" }}>What would you like to eat?</h2>
              <p className="muted" style={{ margin: "0 0 12px", fontSize: "0.9rem" }}>
                Tell Genie a dish, cuisine, spice level, allergy, or budget.
              </p>
              <div className="chat-suggestions">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chip"
                    onClick={() => void sendMessage(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`msg-row ${msg.role}`}>
                {msg.toolCalls.length > 0 && (
                  <div className="tool-steps">
                    <ul className="tool-steps-list">
                      {msg.toolCalls.map((tc, idx) => (
                        <li
                          key={`${tc.name}-${idx}`}
                          className={`tool-step ${tc.isError ? "tool-step-err" : ""}`}
                        >
                          <span className="tool-step-dot" aria-hidden="true" />
                          <span>{getFriendlyToolLabel(tc.name, tc.args, tc.isError)}</span>
                        </li>
                      ))}
                    </ul>
                    <details className="tool-details">
                      <summary>Technical details</summary>
                      <div className="tool-trace-list">
                        {msg.toolCalls.map((tc, idx) => (
                          <div key={`raw-${tc.name}-${idx}`} className="tool-trace-item">
                            <code>{tc.name}</code>
                            {tc.isError && <span className="tool-trace-err">error</span>}
                            <pre className="tool-trace-args">{JSON.stringify(tc.args)}</pre>
                          </div>
                        ))}
                      </div>
                    </details>
                  </div>
                )}

                <div className="msg-bubble">
                  {msg.text ? (
                    msg.role === "assistant" ? (
                      <SafeMarkdown text={msg.text} />
                    ) : (
                      msg.text
                    )
                  ) : msg.streaming ? (
                    <span className="typing-dot">Thinking...</span>
                  ) : (
                    ""
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {chatError && (
          <div
            className={`alert ${chatError.code === "RATE_LIMITED" ? "alert-warn" : "alert-error"}`}
            role="alert"
            style={{ margin: "0 14px 10px" }}
          >
            {chatError.code === "RATE_LIMITED" ? "Rate limit reached: " : ""}
            {chatError.message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="chat-composer">
          <input
            type="text"
            className="input"
            placeholder="Ask Genie for food, edits, allergies, or preview..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending || confirming}
            aria-label="Message Genie"
          />
          <button type="submit" className="btn btn-primary" disabled={sending || confirming || !input.trim()}>
            {sending ? "..." : "Send"}
          </button>
        </form>
      </div>

      <aside className="side-stack">
        {activeOrder && (
          <section className="card" aria-live="polite">
            <div className="order-header">
              <div>
                <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Live order status</h2>
                <div className="order-meta">
                  {activeOrder.restaurant_name} · ₹{activeOrder.total} · ETA {activeOrder.eta_minutes} mins
                </div>
              </div>
              <span className={`status-pill status-${activeOrder.status}`}>
                {STATUS_LABELS[activeOrder.status] ?? activeOrder.status}
              </span>
            </div>

            {orderStreamError && (
              <div className="alert alert-error" style={{ marginTop: 10 }}>
                {orderStreamError}
              </div>
            )}

            {activeOrder.status === "CANCELLED" ? (
              <p className="muted" style={{ margin: "12px 0 0", fontSize: "0.9rem" }}>
                This order has been cancelled.
              </p>
            ) : (
              <div className="progress-steps">
                {STATUS_SEQUENCE.map((step, idx) => {
                  const isDone = activeStepIndex > idx || activeOrder.status === "DELIVERED";
                  const isCurrent = activeStepIndex === idx && activeOrder.status !== "DELIVERED";
                  return (
                    <div
                      key={step}
                      className={`progress-step ${isDone ? "done" : ""} ${isCurrent ? "current" : ""}`}
                    >
                      <span className="step-dot" aria-hidden="true" />
                      <span>{STATUS_LABELS[step] ?? step}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="order-actions">
              {canCancelActiveOrder && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={cancellingOrder}
                  onClick={() => void handleCancelActiveOrder()}
                >
                  {cancellingOrder ? "Cancelling..." : "Cancel order"}
                </button>
              )}
              <Link href="/orders" className="btn btn-secondary btn-sm">
                All orders
              </Link>
            </div>
          </section>
        )}

        {preview && (
          <section className="card" style={{ borderColor: "var(--accent)" }}>
            <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>Confirm your order</h2>
            <p className="muted" style={{ margin: "0 0 12px", fontSize: "0.86rem" }}>
              Review the details below before placing. Nothing is charged until you confirm.
            </p>

            <div className="summary-row">
              <span>Total</span>
              <strong>₹{preview.total}</strong>
            </div>
            <div className="summary-row">
              <span>ETA</span>
              <span>{preview.eta_minutes} mins</span>
            </div>
            <div className="summary-row" style={{ alignItems: "flex-start", gap: 12 }}>
              <span>Address</span>
              <span style={{ textAlign: "right" }}>{preview.address || "City centre"}</span>
            </div>

            {preview.requires_high_value_ack && (
              <label className="ack-box">
                <input
                  type="checkbox"
                  checked={highValueChecked}
                  onChange={(e) => setHighValueChecked(e.target.checked)}
                />
                <span>
                  Yes, I&apos;m happy to place this order of <strong>₹{preview.total}</strong> (above ₹2,000).
                </span>
              </label>
            )}

            {preview.requires_over_budget_ack && (
              <label className="ack-box">
                <input
                  type="checkbox"
                  checked={overBudgetChecked}
                  onChange={(e) => setOverBudgetChecked(e.target.checked)}
                />
                <span>
                  Yes, I&apos;m happy to go over my usual budget for this order (<strong>₹{preview.total}</strong>).
                </span>
              </label>
            )}

            <div className="order-actions">
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!canSubmitConfirm}
                onClick={() => void handleConfirmPreview()}
              >
                {confirming ? "Placing order..." : "Confirm order"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={confirming}
                onClick={() => void sendMessage("no")}
              >
                Cancel
              </button>
            </div>
          </section>
        )}

        <section className="card">
          <div className="order-header" style={{ marginBottom: 8 }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Live cart</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void refreshCart()}
            >
              Refresh
            </button>
          </div>

          {cartError && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 10 }}>
              {cartError}
            </div>
          )}

          {cart && (cart.extra_allergens.length > 0 || cart.max_total !== null) && (
            <div className="chip-group" style={{ marginBottom: 10 }}>
              {cart.extra_allergens.map((a) => (
                <span key={a} className="badge-warn">
                  No {a}
                </span>
              ))}
              {cart.max_total !== null && (
                <span className="badge-warn">Max ₹{cart.max_total}</span>
              )}
            </div>
          )}

          {!cart || cart.items.length === 0 ? (
            <p className="muted" style={{ margin: "12px 0 0", fontSize: "0.9rem" }}>
              Your cart is empty. Ask Genie to search safe dishes and add one.
            </p>
          ) : (
            <>
              {cart.restaurant && (
                <div className="order-meta" style={{ marginBottom: 8 }}>
                  <strong>{cart.restaurant.name}</strong> · {cart.restaurant.cuisine}
                </div>
              )}

              <div>
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="cart-item">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{item.name}</div>
                      <div className="muted" style={{ fontSize: "0.82rem" }}>
                        ₹{item.price} × {item.quantity} = ₹{item.line_total}
                      </div>
                    </div>
                    <div className="qty-controls">
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label={`Decrease ${item.name}`}
                        disabled={cartBusyDish === item.dish_id}
                        onClick={() => void handleCartQuantity(item.dish_id, item.quantity - 1)}
                      >
                        −
                      </button>
                      <span style={{ minWidth: 18, textAlign: "center", fontSize: "0.9rem" }}>
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label={`Increase ${item.name}`}
                        disabled={cartBusyDish === item.dish_id || item.quantity >= 50}
                        onClick={() => void handleCartQuantity(item.dish_id, item.quantity + 1)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="summary-row" style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                <strong>Total</strong>
                <strong>₹{cart.total}</strong>
              </div>
              {cart.eta_minutes !== null && (
                <div className="summary-row">
                  <span className="muted">Estimated ETA</span>
                  <span>{cart.eta_minutes} mins</span>
                </div>
              )}

              {cart.warnings.map((w, i) => (
                <div key={i} className="alert alert-warn" style={{ marginTop: 10, fontSize: "0.84rem" }}>
                  {w}
                </div>
              ))}
            </>
          )}
        </section>
      </aside>
    </section>
  );
}
