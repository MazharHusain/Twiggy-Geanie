import { cookies } from "next/headers";
import { HomeCravingForm, type UserDietTheme } from "@/components/HomeCravingForm";
import { SESSION_COOKIE_NAME, decodeSessionCookie, getApiUrl } from "@/lib/server/session";

export const dynamic = "force-dynamic";

function isUserDietTheme(value: unknown): value is UserDietTheme {
  return value === "veg" || value === "nonveg" || value === "jain" || value === "eggetarian";
}

async function getServerDiet(token: string): Promise<UserDietTheme | null> {
  try {
    const res = await fetch(`${getApiUrl()}/api/profile`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { diet?: unknown };
    return isUserDietTheme(data.diet) ? data.diet : null;
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const cookieStore = await cookies();
  const session = decodeSessionCookie(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  const isLoggedIn = session !== null;
  const diet = session ? await getServerDiet(session.token) : null;

  return (
    <section className="hero-band">
      <div className="hero-inner">
        <h1 className="hero-title">Hungry? Just say it.</h1>
        <p className="hero-subtitle">
          We match your diet, avoid your allergens and ask before ordering.
        </p>
        <HomeCravingForm isLoggedIn={isLoggedIn} diet={diet} />
      </div>
      <p className="hero-trust-footer">
        Allergens filtered · Budgets respected · Confirmed before ordering
      </p>
    </section>
  );
}
