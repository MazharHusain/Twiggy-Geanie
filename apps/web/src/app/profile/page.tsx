"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ALLERGENS, CITIES, DIETS, type UserProfile } from "@/lib/constants";

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [defaultBudget, setDefaultBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/profile", { cache: "no-store" });
        if (res.status === 401) {
          if (active) setUnauthenticated(true);
          return;
        }
        const data = (await res.json()) as { profile?: UserProfile; error?: { message?: string } };
        if (!res.ok || !data.profile) {
          if (active) setError(data.error?.message ?? "Failed to load profile.");
          return;
        }
        if (!active) return;
        setDiet(data.profile.diet);
        setCity(data.profile.city);
        setAddress(data.profile.address);
        setDefaultBudget(String(data.profile.default_budget));
        setAllergens(data.profile.allergens);
      } catch {
        if (active) setError("Could not load profile. Please refresh.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  function toggleAllergen(value: string) {
    setSuccess(null);
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const budgetNum = Number(defaultBudget);
    if (!Number.isInteger(budgetNum) || budgetNum < 0) {
      setError("Default budget must be a non-negative whole number.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet,
          city,
          address,
          allergens,
          default_budget: budgetNum,
        }),
      });
      const data = (await res.json()) as { profile?: UserProfile; error?: { message?: string } };
      if (!res.ok || !data.profile) {
        setError(data.error?.message ?? "Failed to save profile.");
        return;
      }
      setDiet(data.profile.diet);
      setCity(data.profile.city);
      setAddress(data.profile.address);
      setDefaultBudget(String(data.profile.default_budget));
      setAllergens(data.profile.allergens);
      setSuccess("Profile saved.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="card" style={{ maxWidth: 640, margin: "0 auto" }}>
        <div className="skeleton" style={{ width: "40%", height: 28, marginBottom: 12 }} />
        <div className="skeleton" style={{ width: "70%", marginBottom: 24 }} />
        <div className="skeleton" style={{ height: 42, marginBottom: 14 }} />
        <div className="skeleton" style={{ height: 42, marginBottom: 14 }} />
        <div className="skeleton" style={{ height: 42 }} />
      </section>
    );
  }

  if (unauthenticated) {
    return (
      <section className="card empty-state">
        <h1 className="page-title">Sign in required</h1>
        <p className="page-subtitle">Please log in to view and edit your profile.</p>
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
    <section className="card" style={{ maxWidth: 640, margin: "0 auto" }}>
      <h1 className="page-title">Your profile</h1>
      <p className="page-subtitle">
        These rules are enforced in server code on every search, cart update, and order.
      </p>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}
      {success && (
        <div className="alert alert-success" role="status" style={{ marginBottom: 16 }}>
          {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="form-grid">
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

        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </button>
      </form>
    </section>
  );
}
