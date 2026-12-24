import { cookies } from "next/headers";
import Link from "next/link";
import { SESSION_COOKIE_NAME, decodeSessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const isLoggedIn = decodeSessionCookie(cookieStore.get(SESSION_COOKIE_NAME)?.value) !== null;

  return (
    <section className="card">
      <h1 className="page-title">Twiggy Genie</h1>
      <p className="page-subtitle">
        Order food tailored to your diet, allergies, and budget—always with your confirmation before anything is placed.
      </p>
      <div className="hero-actions">
        {isLoggedIn ? (
          <>
            <Link href="/chat" className="btn btn-primary">
              Open Genie Chat
            </Link>
            <Link href="/orders" className="btn btn-secondary">
              Orders
            </Link>
            <Link href="/profile" className="btn btn-secondary">
              Profile
            </Link>
          </>
        ) : (
          <>
            <Link href="/login" className="btn btn-primary">
              Log in
            </Link>
            <Link href="/signup" className="btn btn-secondary">
              Create account
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
