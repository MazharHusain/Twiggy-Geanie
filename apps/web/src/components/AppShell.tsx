"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { HeroFoodArt } from "@/components/HeroFoodArt";
import {
  ACTIVE_CHAT_EVENT,
  CHAT_HISTORY_EVENT,
  deleteChatThread,
  loadChatThreads,
  type ChatThreadSummary,
} from "@/lib/chatHistory";
import { savePendingCraving } from "@/lib/pendingCraving";

interface AppShellProps {
  isLoggedIn: boolean;
  children: ReactNode;
}

const SIDEBAR_CRAVINGS = [
  { label: "Quick Veg", tone: "veg", prompt: "Find me a quick veg dish" },
  { label: "Jain-friendly", tone: "jain", prompt: "Get me a light Jain lunch" },
  { label: "Spicy & bold", tone: "spicy", prompt: "Find me a spicy dish" },
  { label: "Under ₹300", tone: "budget", prompt: "Suggest something safe under 300" },
  { label: "Light dinner", tone: "light", prompt: "Something light for dinner" },
  { label: "No peanuts", tone: "safe", prompt: "No peanuts, something safe for dinner" },
] as const;

function SidebarToggleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function BagIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8h12l1 12H5L6 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.8 4.8-5.5 8-5.5s6.5 1.7 8 5.5" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function AppShell({ isLoggedIn, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [startingNew, setStartingNew] = useState(false);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);

  // Close mobile drawer on route change or Escape key.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Load recent chats and subscribe to updates (ChatGPT/Gemini style).
  useEffect(() => {
    const sync = () => setThreads(loadChatThreads());
    sync();
    window.addEventListener(CHAT_HISTORY_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHAT_HISTORY_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  async function handleNewChat() {
    if (startingNew) return;
    setStartingNew(true);
    try {
      if (isLoggedIn) {
        await fetch("/api/chat/reset", { method: "POST" }).catch(() => null);
      }
      setMobileOpen(false);
      router.push("/");
      router.refresh();
    } finally {
      setStartingNew(false);
    }
  }

  function handleSelectCraving(prompt: string) {
    savePendingCraving(prompt);
    setMobileOpen(false);
    router.push(isLoggedIn ? "/chat" : "/login");
  }

  function handleOpenThread(threadId: string) {
    setMobileOpen(false);
    if (pathname === "/chat") {
      window.dispatchEvent(new CustomEvent(ACTIVE_CHAT_EVENT, { detail: { threadId } }));
    } else {
      router.push(`/chat?thread=${encodeURIComponent(threadId)}`);
    }
  }

  function handleDeleteThread(threadId: string) {
    deleteChatThread(threadId);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setMobileOpen(false);
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const isAuthPage = pathname === "/login" || pathname === "/signup";

  if (isAuthPage) {
    return (
      <div className="auth-shell">
        <HeroFoodArt />
        <main className="auth-main">{children}</main>
      </div>
    );
  }

  return (
    <div className={`app-shell ${sidebarOpen ? "sidebar-expanded" : "sidebar-collapsed"}`}>
      {/* Compact mobile top bar */}
      <header className="mobile-topbar">
        <button
          type="button"
          className="icon-btn"
          aria-label="Open menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
        >
          <SidebarToggleIcon />
        </button>
        <Logo variant="light" size="sm" />
        <button
          type="button"
          className="icon-btn"
          aria-label="New chat"
          disabled={startingNew}
          onClick={() => void handleNewChat()}
        >
          <PlusIcon />
        </button>
      </header>

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Persistent left sidebar (ChatGPT / Gemini / Claude style) */}
      <aside
        className={`app-sidebar ${mobileOpen ? "is-mobile-open" : ""}`}
        aria-label="Sidebar navigation"
      >
        <div className="sidebar-top">
          <Logo variant="light" size="sm" />
          <button
            type="button"
            className="icon-btn sidebar-collapse-btn"
            aria-label="Hide sidebar"
            onClick={() => {
              setSidebarOpen(false);
              setMobileOpen(false);
            }}
          >
            <SidebarToggleIcon />
          </button>
        </div>

        <button
          type="button"
          className="sidebar-new-btn"
          disabled={startingNew}
          onClick={() => void handleNewChat()}
        >
          <PlusIcon />
          <span>{startingNew ? "Starting..." : "New chat"}</span>
        </button>

        {isLoggedIn && (
          <nav className="sidebar-nav" aria-label="Primary navigation">
            <Link
              href="/orders"
              className={`sidebar-link ${pathname === "/orders" ? "active" : ""}`}
            >
              <BagIcon />
              <span>Orders</span>
            </Link>
            <Link
              href="/profile"
              className={`sidebar-link ${pathname === "/profile" ? "active" : ""}`}
            >
              <UserIcon />
              <span>Profile</span>
            </Link>
          </nav>
        )}

        {/* Quick cravings moved from Home into Sidebar with soft Option 1 tints */}
        <div className="sidebar-section">
          <div className="sidebar-section-label">Quick cravings</div>
          <div className="sidebar-cravings">
            {SIDEBAR_CRAVINGS.map((item) => (
              <button
                key={item.label}
                type="button"
                className={`sidebar-craving-pill tone-${item.tone}`}
                onClick={() => handleSelectCraving(item.prompt)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Recent chats (ChatGPT / Gemini / Claude style) */}
        <div className="sidebar-history">
          <div className="sidebar-section-label">Recent chats</div>
          {threads.length === 0 ? (
            <p className="sidebar-empty">Your recent chats will appear here.</p>
          ) : (
            <ul className="sidebar-history-list">
              {threads.map((thread) => (
                <li key={thread.id} className="sidebar-history-row">
                  <button
                    type="button"
                    className="sidebar-history-item"
                    onClick={() => handleOpenThread(thread.id)}
                    title={thread.title}
                  >
                    <span className="sidebar-history-title">{thread.title}</span>
                  </button>
                  <button
                    type="button"
                    className="sidebar-history-del"
                    aria-label={`Delete chat ${thread.title}`}
                    onClick={() => handleDeleteThread(thread.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="sidebar-footer">
          {isLoggedIn ? (
            <button
              type="button"
              className="sidebar-link sidebar-logout-btn"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
            >
              <LogoutIcon />
              <span>{loggingOut ? "Signing out..." : "Log out"}</span>
            </button>
          ) : (
            <div className="sidebar-auth-actions">
              <Link href="/login" className="btn btn-primary btn-sm" style={{ width: "100%" }}>
                Log in
              </Link>
              <Link href="/signup" className="btn btn-secondary btn-sm" style={{ width: "100%" }}>
                Create account
              </Link>
            </div>
          )}
        </div>
      </aside>

      {/* Main content area */}
      <div className="app-main-wrap">
        {!sidebarOpen && (
          <button
            type="button"
            className="sidebar-expand-fab"
            aria-label="Show sidebar"
            onClick={() => setSidebarOpen(true)}
          >
            <SidebarToggleIcon />
          </button>
        )}
        <main className="app-main">
          <HeroFoodArt />
          <div className="container">{children}</div>
        </main>
      </div>
    </div>
  );
}
