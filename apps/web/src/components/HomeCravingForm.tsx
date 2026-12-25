"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { savePendingCraving } from "@/lib/pendingCraving";

const EXAMPLE_REQUESTS = [
  "Find me a spicy veg dish under 300",
  "Get me a light Jain lunch",
  "No peanuts, something safe for dinner",
];

interface HomeCravingFormProps {
  isLoggedIn: boolean;
}

export function HomeCravingForm({ isLoggedIn }: HomeCravingFormProps) {
  const router = useRouter();
  const [craving, setCraving] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = craving.trim();
    if (!trimmed) {
      setError("Tell us what you feel like eating first.");
      return;
    }
    setError(null);
    savePendingCraving(trimmed);
    router.push(isLoggedIn ? "/chat" : "/login");
  }

  return (
    <div>
      <form onSubmit={handleSubmit} className="craving-form" role="search">
        <input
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
        <button type="submit" className="btn btn-primary">
          Find food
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
            }}
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}
