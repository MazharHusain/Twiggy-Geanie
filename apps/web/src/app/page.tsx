import { cookies } from "next/headers";
import { HeroFoodArt } from "@/components/HeroFoodArt";
import { HomeCravingForm } from "@/components/HomeCravingForm";
import { SESSION_COOKIE_NAME, decodeSessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const isLoggedIn = decodeSessionCookie(cookieStore.get(SESSION_COOKIE_NAME)?.value) !== null;

  return (
    <>
      <section className="hero-band">
        <HeroFoodArt />
        <div className="hero-inner">
          <h1 className="hero-title">Good food that fits how&nbsp;you&nbsp;eat</h1>
          <p className="hero-subtitle">
            Tell us what you want for dinner, your budget, and anything you avoid. We only show dishes that fit, and nothing is ordered until you say yes.
          </p>
          <HomeCravingForm isLoggedIn={isLoggedIn} />
        </div>
      </section>

      <div className="trust-strip">
        <div className="trust-card">
          <h2>Allergy-first filtering</h2>
          <p>Dishes with your saved allergens stay out of search results and your cart.</p>
        </div>
        <div className="trust-card">
          <h2>Budget stays clear</h2>
          <p>See totals upfront, and get asked separately before going over budget or ₹2,000.</p>
        </div>
        <div className="trust-card">
          <h2>You always confirm</h2>
          <p>Review the receipt first. An order is placed only when you click confirm.</p>
        </div>
      </div>
    </>
  );
}
