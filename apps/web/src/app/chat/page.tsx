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
import { MushroomMascot, type MascotMood } from "@/components/MushroomMascot";
import { extractDishCards, formatCartAddError, type ToolDishCard } from "@/lib/dishes";
import { getFriendlyToolLabel } from "@/lib/markdown";
import { consumePendingCraving } from "@/lib/pendingCraving";
import { ACTIVE_CHAT_EVENT, getChatThread, upsertChatThread } from "@/lib/chatHistory";
import { readSseStream } from "@/lib/sse";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  toolCalls: ToolTraceEntry[];
  streaming?: boolean;
}

interface PendingReplaceState {
  dishId: string;
  dishName: string;
  message: string;
}

const STARTER_PROMPTS = [
  "Find me a spicy veg dish under 300",
  "Get me a light Jain lunch",
  "No peanuts, something safe for dinner",
];

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function dietLabel(vegType: ToolDishCard["veg_type"]): string {
  if (vegType === "veg") return "Vegetarian";
  if (vegType === "egg") return "Contains egg";
  return "Non-vegetarian";
}

function spiceLabel(level: number): string | null {
  if (level <= 0) return null;
  if (level === 1) return "Mild";
  if (level === 2) return "Medium spice";
  if (level === 3) return "Spicy";
  return "Very spicy";
}

function ShoppingCartIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="17" cy="20" r="1.5" />
      <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 1.9-1.4L21 8H6" />
    </svg>
  );
}

function getWorkingMascotState(toolCalls: ToolTraceEntry[]): {
  mood: MascotMood;
  label: string;
} {
  const latest = toolCalls[toolCalls.length - 1];
  if (!latest) return { mood: "thinking", label: "Thinking..." };
  if (latest.name === "search_restaurants" || latest.name === "get_menu") {
    return { mood: "searching", label: "Checking safe dishes..." };
  }
  if (latest.name === "add_to_cart" || latest.name === "update_cart" || latest.name === "view_cart") {
    return { mood: "cart", label: "Updating your cart..." };
  }
  if (latest.name === "preview_order") {
    return { mood: "cart", label: "Preparing your receipt..." };
  }
  return { mood: "thinking", label: "Preparing your reply..." };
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
  const [cartOpen, setCartOpen] = useState(false);
  const [cartBusyDish, setCartBusyDish] = useState<string | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);
  const [pendingReplace, setPendingReplace] = useState<PendingReplaceState | null>(null);

  const [preview, setPreview] = useState<PendingPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [overBudgetChecked, setOverBudgetChecked] = useState(false);

  const [activeOrder, setActiveOrder] = useState<OrderDetail | null>(null);
  const [orderStreamError, setOrderStreamError] = useState<string | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const orderStreamAbortRef = useRef<AbortController | null>(null);
  const pendingCravingConsumedRef = useRef(false);
  const activeThreadIdRef = useRef<string>(makeId());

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

  // Persist completed messages into Recent chats for the left sidebar.
  useEffect(() => {
    const ready = messages.filter((m) => !m.streaming && m.text.trim().length > 0);
    if (ready.length === 0) return;
    upsertChatThread(
      activeThreadIdRef.current,
      ready.map((m) => ({ id: m.id, role: m.role, text: m.text })),
    );
  }, [messages]);

  // Load a saved thread when selected from the left sidebar.
  useEffect(() => {
    function openSaved(threadId: string) {
      const saved = getChatThread(threadId);
      if (!saved) return;
      activeThreadIdRef.current = saved.id;
      setMessages(
        saved.messages.map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          toolCalls: [],
        })),
      );
      setPreview(null);
      setChatError(null);
    }

    const params = new URLSearchParams(window.location.search);
    const threadParam = params.get("thread");
    if (threadParam) openSaved(threadParam);

    const onSelect = (e: Event) => {
      const id = (e as CustomEvent<{ threadId?: string }>).detail?.threadId;
      if (id) openSaved(id);
    };
    window.addEventListener(ACTIVE_CHAT_EVENT, onSelect);
    return () => window.removeEventListener(ACTIVE_CHAT_EVENT, onSelect);
  }, []);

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

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending || confirming) return;

      setChatError(null);
      setCartError(null);
      setPendingReplace(null);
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
    },
    [sending, confirming, consumeAgentResponse],
  );

  // Send a craving saved by clicking "Find food" on the home page exactly once.
  useEffect(() => {
    if (loading || unauthenticated || pendingCravingConsumedRef.current) return;
    pendingCravingConsumedRef.current = true;
    const pending = consumePendingCraving();
    if (pending) {
      void sendMessage(pending);
    }
  }, [loading, unauthenticated, sendMessage]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  async function handleAddDish(dishId: string, dishName: string, replaceCart = false) {
    setCartError(null);
    setPendingReplace(null);
    setAddingDishId(dishId);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dish_id: dishId,
          quantity: 1,
          ...(replaceCart ? { replace_cart: true } : {}),
        }),
      });
      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }
      const data = (await res.json()) as CartState & {
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        const friendly = formatCartAddError(data.error?.code, data.error?.message);
        if (friendly.requiresReplace) {
          setPendingReplace({ dishId, dishName, message: friendly.message });
        } else {
          setCartError(friendly.message);
        }
        return;
      }
      setCart(data);
      setCartOpen(true);
      // Adding an item invalidates any older order preview.
      setPreview(null);
      setHighValueChecked(false);
      setOverBudgetChecked(false);
    } catch {
      setCartError("Couldn't reach the server to add that dish. Please try again.");
    } finally {
      setAddingDishId(null);
    }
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
        setChatError({
          code: data?.error?.code,
          message: data?.error?.message ?? "Confirmation failed.",
        });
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
    setPendingReplace(null);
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
      const data = (await res.json()) as CartState & {
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        const friendly = formatCartAddError(data.error?.code, data.error?.message);
        setCartError(friendly.message);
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
    setPendingReplace(null);
    activeThreadIdRef.current = makeId();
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
        <h1 className="page-title">Sign in to order</h1>
        <p className="page-subtitle">
          Your diet, allergies, cart, and order receipts are saved to your account.
        </p>
        <div className="hero-actions" style={{ justifyContent: "center" }}>
          <Link href="/login" className="btn btn-primary">
            Log in
          </Link>
          <Link href="/signup" className="btn btn-secondary">
            Create account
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

  const cartItemCount = cart
    ? cart.items.reduce((sum, item) => sum + item.quantity, 0)
    : 0;
  const showSidePanel =
    cartOpen || Boolean(preview) || Boolean(activeOrder) || Boolean(cartError) || Boolean(pendingReplace);

  return (
    <section className={`chat-shell ${showSidePanel ? "" : "chat-solo"}`}>
      <div className="card chat-panel">
        <div className="chat-topbar">
          <div>
            <strong className="font-display" style={{ fontSize: "1.06rem", color: "var(--plum)" }}>
              Order chat
            </strong>
            <div className="muted" style={{ fontSize: "0.82rem" }}>
              Nothing is ordered until you confirm the receipt
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className={`cart-toggle-btn ${showSidePanel ? "active" : ""}`}
              aria-expanded={showSidePanel}
              aria-label={
                cartItemCount > 0
                  ? `Open cart, ${cartItemCount} items, ₹${cart?.total ?? 0}`
                  : "Open cart"
              }
              onClick={() => setCartOpen((prev) => !prev)}
            >
              <ShoppingCartIcon />
              {cartItemCount > 0 && <span className="cart-badge tabular">{cartItemCount}</span>}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleResetChat()}
              disabled={sending || confirming}
            >
              New chat
            </button>
          </div>
        </div>

        <div className="chat-messages">
          {messages.length === 0 ? (
            <div className="empty-state" style={{ margin: "auto 0" }}>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                <MushroomMascot mood="idle" size={76} />
              </div>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.2rem" }}>What would you like to eat?</h2>
              <p className="muted" style={{ margin: "0 0 12px", fontSize: "0.92rem" }}>
                Ask for a dish, spice level, allergy, or budget.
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
            messages.map((msg) => {
              const dishCards = msg.role === "assistant" ? extractDishCards(msg.toolCalls) : [];
              return (
                <div key={msg.id} className={`msg-row ${msg.role}`}>
                  {msg.toolCalls.length > 0 && (
                    <div className="tool-steps">
                      <ul className="tool-steps-list">
                        {msg.toolCalls.map((tc, idx) => {
                          const isActiveStep =
                            Boolean(msg.streaming) && idx === msg.toolCalls.length - 1 && tc.result === undefined;
                          return (
                            <li
                              key={`${tc.name}-${idx}`}
                              className={`tool-step ${tc.isError ? "tool-step-err" : ""} ${isActiveStep ? "tool-step-active" : ""}`}
                            >
                              <span className="tool-step-dot" aria-hidden="true" />
                              <span>{getFriendlyToolLabel(tc.name, tc.args, tc.isError)}</span>
                            </li>
                          );
                        })}
                      </ul>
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
                      (() => {
                        const state = getWorkingMascotState(msg.toolCalls);
                        return (
                          <span className="working-indicator" role="status" aria-live="polite">
                            <MushroomMascot mood={state.mood} size={44} />
                            <span className="working-text">{state.label}</span>
                          </span>
                        );
                      })()
                    ) : (
                      ""
                    )}
                  </div>

                  {dishCards.length > 0 && (
                    <div className="dish-grid" aria-label="Dishes from search results">
                      {dishCards.map((dish) => {
                        const spice = spiceLabel(dish.spice_level);
                        const isAdding = addingDishId === dish.id;
                        return (
                          <article key={dish.id} className="dish-card">
                            <div className="dish-card-head">
                              <span
                                className={`diet-mark ${dish.veg_type === "veg" ? "" : dish.veg_type}`}
                                title={dietLabel(dish.veg_type)}
                                aria-label={dietLabel(dish.veg_type)}
                              />
                              <div style={{ minWidth: 0 }}>
                                <div className="dish-card-title">{dish.name}</div>
                                {(dish.restaurant_name || dish.cuisine) && (
                                  <div className="dish-card-sub">
                                    {dish.restaurant_name}
                                    {dish.restaurant_name && dish.cuisine ? " · " : ""}
                                    {dish.cuisine}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="dish-card-tags">
                              {dish.jain_friendly && <span className="mini-tag">Jain</span>}
                              {spice && <span className="mini-tag">{spice}</span>}
                              <span className="mini-tag tabular">{dish.eta_minutes} mins</span>
                              {dish.rating > 0 && (
                                <span className="mini-tag tabular">{dish.rating.toFixed(1)} rating</span>
                              )}
                            </div>

                            <div className="dish-card-foot">
                              <span className="dish-price">₹{dish.price}</span>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isAdding || Boolean(addingDishId)}
                                onClick={() => void handleAddDish(dish.id, dish.name)}
                              >
                                {isAdding ? "Adding..." : "Add"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {chatError &&
          !messages.some((m) => m.role === "assistant" && m.text.trim() === chatError.message.trim()) && (
          <div
            className={`alert ${chatError.code === "RATE_LIMITED" ? "alert-warn" : "alert-error"}`}
            role="alert"
            style={{ margin: "0 14px 10px" }}
          >
            {chatError.code === "RATE_LIMITED" ? "Too many requests right now: " : ""}
            {chatError.message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="chat-composer">
          <input
            type="text"
            className="input"
            placeholder="Ask for a dish, edit your cart, or mention an allergy..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending || confirming}
            aria-label="Message"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={sending || confirming || !input.trim()}
          >
            {sending ? "..." : "Send"}
          </button>
        </form>
      </div>

      {showSidePanel && (
        <>
          <div
            className="cart-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setCartOpen(false)}
          />
          <aside className="side-stack cart-drawer" aria-label="Cart and order details">
            <div className="cart-drawer-head">
              <strong className="font-display" style={{ color: "var(--plum)" }}>
                Cart &amp; Order
              </strong>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close cart drawer"
                onClick={() => setCartOpen(false)}
              >
                ×
              </button>
            </div>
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
          <section className="receipt-card" aria-label="Order receipt preview">
            <div className="receipt-head">
              <div>
                <h2>Confirm your order</h2>
                <div className="receipt-sub">Review your receipt before placing</div>
              </div>
              <span className="badge-note">Pending</span>
            </div>

            <div className="receipt-total" style={{ borderTop: "none", marginTop: 0 }}>
              <span>Total</span>
              <span className="tabular">₹{preview.total}</span>
            </div>
            <div className="receipt-meta">
              <span>Estimated delivery</span>
              <span className="tabular">{preview.eta_minutes} mins</span>
            </div>
            <div className="receipt-meta">
              <span>Deliver to</span>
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
                  Yes, I want to place this order of <strong>₹{preview.total}</strong> (above ₹2,000).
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
                  Yes, I&apos;m okay going over my usual budget (<strong>₹{preview.total}</strong>).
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

        <section className="receipt-card" aria-label="Your cart receipt">
          <div className="receipt-head">
            <div>
              <h2>Your cart</h2>
              <div className="receipt-sub">
                {cart?.restaurant
                  ? `${cart.restaurant.name} · ${cart.restaurant.cuisine}`
                  : "Items you add appear here"}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void refreshCart()}
            >
              Refresh
            </button>
          </div>

          {cartError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 10 }}>
              {cartError}
            </div>
          )}

          {pendingReplace && (
            <div className="replace-confirm" role="alert">
              <div>{pendingReplace.message}</div>
              <div className="replace-confirm-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(addingDishId)}
                  onClick={() =>
                    void handleAddDish(pendingReplace.dishId, pendingReplace.dishName, true)
                  }
                >
                  Replace cart
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPendingReplace(null)}
                >
                  Keep current cart
                </button>
              </div>
            </div>
          )}

          {cart && (cart.extra_allergens.length > 0 || cart.max_total !== null) && (
            <div className="chip-group" style={{ marginTop: 10 }}>
              {cart.extra_allergens.map((a) => (
                <span key={a} className="badge-note">
                  No {a}
                </span>
              ))}
              {cart.max_total !== null && (
                <span className="badge-note tabular">Max ₹{cart.max_total}</span>
              )}
            </div>
          )}

          {!cart || cart.items.length === 0 ? (
            <p className="muted" style={{ margin: "14px 0 0", fontSize: "0.9rem" }}>
              Your cart is empty. Search for a dish and tap Add.
            </p>
          ) : (
            <>
              <div className="receipt-items">
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="receipt-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{item.name}</div>
                      <div className="muted tabular" style={{ fontSize: "0.82rem" }}>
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
                      <span className="tabular" style={{ minWidth: 18, textAlign: "center", fontSize: "0.9rem" }}>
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

              <div className="receipt-total">
                <span>Total</span>
                <span className="tabular">₹{cart.total}</span>
              </div>
              {cart.eta_minutes !== null && (
                <div className="receipt-meta">
                  <span>Estimated delivery</span>
                  <span className="tabular">{cart.eta_minutes} mins</span>
                </div>
              )}

              {cart.warnings.map((w, i) => (
                <div key={i} className="alert alert-warn" style={{ marginTop: 10, fontSize: "0.84rem" }}>
                  {w}
                </div>
              ))}

              {!preview && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: "100%", marginTop: 14 }}
                  disabled={sending || confirming}
                  onClick={() => {
                    setCartOpen(false);
                    void sendMessage("preview order");
                  }}
                >
                  Review &amp; confirm
                </button>
              )}
            </>
          )}
        </section>
          </aside>
        </>
      )}
    </section>
  );
}
