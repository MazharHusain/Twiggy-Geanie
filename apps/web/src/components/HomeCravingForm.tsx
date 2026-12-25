"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { savePendingCraving } from "@/lib/pendingCraving";

export type UserDietTheme = "veg" | "nonveg" | "jain" | "eggetarian";

const EXAMPLE_REQUESTS = [
  "Find me a spicy veg dish under 300",
  "Get me a light Jain lunch",
  "No peanuts, something safe for dinner",
];

interface HomeCravingFormProps {
  isLoggedIn: boolean;
  diet?: UserDietTheme | null;
}

export function HomeCravingForm({ isLoggedIn, diet = null }: HomeCravingFormProps) {
  const router = useRouter();
  const [craving, setCraving] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = craving.trim();
    if (!trimmed) {
      setError("Tell us what you feel like eating first.");
      inputRef.current?.focus();
      return;
    }
    setError(null);
    savePendingCraving(trimmed);
    router.push(isLoggedIn ? "/chat" : "/login");
  }

  const dietAttr = diet ?? "default";

  return (
    <div data-diet-theme={dietAttr}>
      <form onSubmit={handleSubmit} className="craving-form" role="search">
        <input
          ref={inputRef}
          type="text"
          className="craving-input"
          value={craving}
          onChange={(e) => {
            setCraving(e.target.value);
            if (error) setError(null);
          }}
          placeholder="What are you craving?"
          aria-label="What are you craving?"
        />
        <button
          type="submit"
          className="craving-search-btn"
          aria-label="Find food"
          title="Find food"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>
      </form>

      {error && (
        <p className="hero-form-error" role="alert">
          {error}
        </p>
      )}

      <div className="example-row" aria-label="Example requests">
        {EXAMPLE_REQUESTS.map((example) => (
          <button
            key={example}
            type="button"
            className="example-chip"
            onClick={() => {
              setCraving(example);
              if (error) setError(null);
              inputRef.current?.focus();
            }}
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}
