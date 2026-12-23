"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { STATUS_LABELS, type OrderDetail, type OrderSummary } from "@/lib/constants";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, OrderDetail>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }
      const data = (await res.json()) as { orders?: OrderSummary[]; error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to load orders.");
        return;
      }
      setOrders(data.orders ?? []);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  async function toggleDetail(orderId: string) {
    if (expandedId === orderId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(orderId);
    setLoadingDetailId(orderId);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
      const data = (await res.json()) as OrderDetail & { error?: { message?: string } };
      if (res.ok) {
        setDetails((prev) => ({ ...prev, [orderId]: data }));
      } else {
        setError(data.error?.message ?? "Failed to load order details.");
      }
    } catch {
      setError("Could not load order details.");
    } finally {
      setLoadingDetailId(null);
    }
  }

  async function handleCancel(orderId: string) {
    setError(null);
    setCancellingId(orderId);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
      });
      const data = (await res.json()) as { status?: string; timeline?: { status: string; at: string }[]; error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not cancel order.");
        return;
      }
      setOrders((prev) =>
        prev.map((o) => (o.order_id === orderId ? { ...o, status: "CANCELLED" } : o)),
      );
      if (details[orderId] && data.timeline) {
        setDetails((prev) => ({
          ...prev,
          [orderId]: { ...prev[orderId]!, status: "CANCELLED", timeline: data.timeline! },
        }));
      }
    } catch {
      setError("Network error while cancelling order.");
    } finally {
      setCancellingId(null);
    }
  }

  if (loading) {
    return (
      <section>
        <h1 className="page-title">Orders</h1>
        <div className="orders-list" style={{ marginTop: 16 }}>
          {[1, 2].map((n) => (
            <div key={n} className="card">
              <div className="skeleton" style={{ width: "45%", height: 22, marginBottom: 10 }} />
              <div className="skeleton" style={{ width: "65%" }} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (unauthenticated) {
    return (
      <section className="card empty-state">
        <h1 className="page-title">Sign in required</h1>
        <p className="page-subtitle">Please log in to view your order history.</p>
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

  return (
    <section>
      <div className="order-header" style={{ marginBottom: 18 }}>
        <div>
          <h1 className="page-title">Orders</h1>
          <p className="page-subtitle" style={{ marginBottom: 0 }}>
            Track live progress or cancel orders while placed or accepted.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadOrders()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="card empty-state">
          <h2 style={{ margin: "0 0 8px", fontSize: "1.15rem" }}>No orders yet</h2>
          <p className="muted" style={{ margin: "0 0 16px" }}>
            Once you place an order through Genie or MCP, it will appear here.
          </p>
          <Link href="/profile" className="btn btn-secondary">
            Check your profile
          </Link>
        </div>
      ) : (
        <div className="orders-list">
          {orders.map((order) => {
            const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
            const isExpanded = expandedId === order.order_id;
            const detail = details[order.order_id];

            return (
              <article key={order.order_id} className="card">
                <div className="order-header">
                  <div>
                    <strong style={{ fontSize: "1.05rem" }}>{order.restaurant_name}</strong>
                    <div className="order-meta">
                      ₹{order.total} · ETA {order.eta_minutes} mins · {formatDate(order.created_at)}
                    </div>
                    <div className="order-meta">{order.address || "Default city centre"}</div>
                  </div>
                  <span className={`status-pill status-${order.status}`}>
                    {STATUS_LABELS[order.status] ?? order.status}
                  </span>
                </div>

                <div className="order-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void toggleDetail(order.order_id)}
                  >
                    {isExpanded ? "Hide details" : "View timeline"}
                  </button>
                  {canCancel && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={cancellingId === order.order_id}
                      onClick={() => void handleCancel(order.order_id)}
                    >
                      {cancellingId === order.order_id ? "Cancelling..." : "Cancel order"}
                    </button>
                  )}
                </div>

                {isExpanded && (
                  <div>
                    {loadingDetailId === order.order_id && !detail ? (
                      <div className="skeleton" style={{ marginTop: 14, width: "60%" }} />
                    ) : detail ? (
                      <>
                        <ul className="timeline">
                          {detail.items.map((item) => (
                            <li key={item.dish_id} className="timeline-item">
                              <span>
                                {item.name} × {item.quantity}
                              </span>
                              <span>₹{item.price * item.quantity}</span>
                            </li>
                          ))}
                        </ul>
                        <ul className="timeline">
                          {detail.timeline.map((step) => (
                            <li key={step.status} className="timeline-item">
                              <strong>{STATUS_LABELS[step.status] ?? step.status}</strong>
                              <span className="muted">{formatDate(step.at)}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
