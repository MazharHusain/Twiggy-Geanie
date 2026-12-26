"use client";

import { useRouter } from "next/navigation";
import { savePendingCraving } from "@/lib/pendingCraving";

interface MoodTile {
  title: string;
  subtitle: string;
  prompt: string;
  kind: "veg" | "leaf" | "flame" | "rupee" | "bowl" | "shield";
}

const MOOD_TILES: MoodTile[] = [
  {
    title: "Quick Veg",
    subtitle: "Fresh vegetarian picks",
    prompt: "Find me a quick veg dish",
    kind: "veg",
  },
  {
    title: "Jain-friendly",
    subtitle: "No onion or garlic",
    prompt: "Get me a light Jain lunch",
    kind: "leaf",
  },
  {
    title: "Spicy & bold",
    subtitle: "Kick up the heat",
    prompt: "Find me a spicy dish",
    kind: "flame",
  },
  {
    title: "Under ₹300",
    subtitle: "Easy on the wallet",
    prompt: "Suggest something safe under 300",
    kind: "rupee",
  },
  {
    title: "Light dinner",
    subtitle: "Simple & comforting",
    prompt: "Something light for dinner",
    kind: "bowl",
  },
  {
    title: "No peanuts",
    subtitle: "Nut-free dinner ideas",
    prompt: "No peanuts, something safe for dinner",
    kind: "shield",
  },
];

function TileIcon({ kind }: { kind: MoodTile["kind"] }) {
  if (kind === "veg") {
    return <span className="diet-mark" aria-hidden="true" />;
  }

  return (
    <svg
      className="mood-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "leaf" && (
        <>
          <path d="M5 19c2-7 7-12 14-14-2 7-7 12-14 14Z" />
          <path d="M5 19l8-8" />
        </>
      )}
      {kind === "flame" && (
        <path d="M12 3c1.5 3.2 4.8 4.8 5 9a5 5 0 1 1-10 0c0-2.4 1.2-4.4 2.6-5.7-.1 1.6.7 2.8 1.9 3.2-.3-2.3.1-4.5.5-6.5Z" />
      )}
      {kind === "rupee" && (
        <>
          <path d="M7 5h10M7 9.5h10M7 13h4.5c2.2 0 3.5-1.4 3.5-3.5S13.7 5 11.5 5M7 13l7 6.5" />
        </>
      )}
      {kind === "bowl" && (
        <>
          <path d="M4 12h16c-.5 4.2-3.8 7-8 7s-7.5-2.8-8-7Z" />
          <path d="M8.5 8.5c-.5-1 .3-2-.2-3M12.5 8c-.5-1 .3-2-.2-3M16.5 8.5c-.5-1 .3-2-.2-3" />
        </>
      )}
      {kind === "shield" && (
        <>
          <path d="M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3Z" />
          <path d="M9.5 12l1.8 1.8L15 10" />
        </>
      )}
    </svg>
  );
}

export function MoodTiles({ isLoggedIn }: { isLoggedIn: boolean }) {
  const router = useRouter();

  function handleSelect(prompt: string) {
    savePendingCraving(prompt);
    router.push(isLoggedIn ? "/chat" : "/login");
  }

  return (
    <section className="mood-section" aria-label="Browse by mood or diet">
      <div className="mood-header">
        <h2 className="mood-heading">Or pick a craving</h2>
      </div>

      <div className="mood-grid">
        {MOOD_TILES.map((tile) => (
          <button
            key={tile.title}
            type="button"
            className="mood-tile"
            onClick={() => handleSelect(tile.prompt)}
          >
            <span className="mood-icon-wrap">
              <TileIcon kind={tile.kind} />
            </span>
            <span className="mood-text">
              <span className="mood-title">{tile.title}</span>
              <span className="mood-sub">{tile.subtitle}</span>
            </span>
            <span className="mood-arrow" aria-hidden="true">
              →
            </span>
          </button>
        ))}
      </div>

      <p className="home-trust-line">
        Allergens filtered · Budgets respected · Confirmed before ordering
      </p>
    </section>
  );
}
