"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ALLERGENS, CITIES, DIETS } from "@/lib/constants";
import { hasPendingCraving } from "@/lib/pendingCraving";
import { Logo } from "@/components/Logo";

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [defaultBudget, setDefaultBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(value: string) {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const budgetNum = Number(defaultBudget);
    if (!Number.isInteger(budgetNum) || budgetNum < 0) {
      setError("Default budget must be a non-negative whole number.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          diet,
          city,
          address,
          allergens,
          default_budget: budgetNum,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not create account.");
        return;
      }
      router.push(hasPendingCraving() ? "/chat" : "/profile");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card auth-card" style={{ maxWidth: 560 }}>
      <div className="auth-logo">
        <Logo variant="dark" size="lg" />
      </div>
      <h1 className="page-title">Create your account</h1>
      <p className="page-subtitle">Set your diet, allergies, and default budget upfront for safe ordering.</p>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="form-grid">
        <div className="row-2">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="input"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              className="input"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 characters"
            />
          </div>
        </div>

        <div className="row-2">
          <div className="field">
            <label htmlFor="diet">Diet</label>
            <select id="diet" className="select" value={diet} onChange={(e) => setDiet(e.target.value)}>
              {DIETS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="city">City</label>
            <select id="city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="row-2">
          <div className="field">
            <label htmlFor="address">Delivery address</label>
            <input
              id="address"
              type="text"
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Flat, street, landmark"
            />
          </div>

          <div className="field">
            <label htmlFor="budget">Default budget (₹)</label>
            <input
              id="budget"
              type="number"
              className="input"
              min={0}
              max={100000}
              step={1}
              required
              value={defaultBudget}
              onChange={(e) => setDefaultBudget(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <span className="field-label">Allergens to block</span>
          <div className="chip-group">
            {ALLERGENS.map((a) => {
              const selected = allergens.includes(a.value);
              return (
                <button
                  key={a.value}
                  type="button"
                  className={`chip ${selected ? "selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => toggleAllergen(a.value)}
                >
                  {selected ? "✓ " : ""}
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p className="footer-note">
        Already have an account?{" "}
        <Link href="/login" className="text-link">
          Log in
        </Link>
      </p>
    </section>
  );
}
