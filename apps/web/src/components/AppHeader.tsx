"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const isAuthPage = pathname === "/login" || pathname === "/signup";

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand">
          <span className="brand-dot" aria-hidden="true">
            T
          </span>
          <span>Twiggy Genie</span>
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          {isAuthPage ? (
            <>
              <Link href="/login" className={`nav-link ${pathname === "/login" ? "active" : ""}`}>
                Log in
              </Link>
              <Link href="/signup" className={`nav-link ${pathname === "/signup" ? "active" : ""}`}>
                Sign up
              </Link>
            </>
          ) : (
            <>
              <Link href="/chat" className={`nav-link ${pathname === "/chat" ? "active" : ""}`}>
                Chat
              </Link>
              <Link href="/orders" className={`nav-link ${pathname === "/orders" ? "active" : ""}`}>
                Orders
              </Link>
              <Link href="/profile" className={`nav-link ${pathname === "/profile" ? "active" : ""}`}>
                Profile
              </Link>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? "Signing out..." : "Log out"}
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
