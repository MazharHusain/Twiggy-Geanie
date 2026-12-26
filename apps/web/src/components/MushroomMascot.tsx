export type MascotMood = "idle" | "thinking" | "searching" | "cart" | "happy";

interface MushroomMascotProps {
  mood?: MascotMood;
  size?: number;
}

/**
 * Cute purple-capped mushroom mascot matched to Twiggy Genie's plum/turmeric/cream theme.
 * Reacts visually to chat states: idle, thinking, searching, cart, and happy.
 */
export function MushroomMascot({ mood = "thinking", size = 40 }: MushroomMascotProps) {
  return (
    <svg
      className={`mascot mascot-${mood}`}
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="40" cy="70" rx="20" ry="4.5" fill="rgba(59, 31, 74, 0.16)" />

      <g className="mascot-body">
        {/* Left arm */}
        <path
          className="mascot-arm-left"
          d="M25 51c-5 2-8.5 5.5-9.5 8.5-.4 1.2.8 2 1.8 1.2 2.4-1.8 5.2-4.2 8.4-5.5"
          fill="#FBF6EC"
          stroke="#2A1436"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Right arm (waves happily when active) */}
        <path
          className="mascot-arm-right"
          d="M55 51c5-1.5 9-5 11-8.5.7-1.2-.5-2.3-1.7-1.5-2.6 1.8-5.8 4-9.5 5"
          fill="#FBF6EC"
          stroke="#2A1436"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Cream stem / body */}
        <path
          d="M24 44h32l1.8 18.2c.3 3.2-2.2 5.8-5.4 5.8H27.6c-3.2 0-5.7-2.6-5.4-5.8L24 44Z"
          fill="#FBF6EC"
          stroke="#2A1436"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />

        {/* Feet */}
        <ellipse cx="32.5" cy="66.5" rx="4.6" ry="3.2" fill="#F5E9D3" stroke="#2A1436" strokeWidth="2.2" />
        <ellipse cx="47.5" cy="66.5" rx="4.6" ry="3.2" fill="#F5E9D3" stroke="#2A1436" strokeWidth="2.2" />

        {/* Cute eyes (blink gently when thinking) */}
        <g className="mascot-eyes">
          <ellipse cx="33.5" cy="54" rx="2.4" ry="3.2" fill="#2A1436" />
          <circle cx="32.8" cy="52.9" r="0.95" fill="#FFFFFF" />
          <ellipse cx="46.5" cy="54" rx="2.4" ry="3.2" fill="#2A1436" />
          <circle cx="45.8" cy="52.9" r="0.95" fill="#FFFFFF" />
        </g>

        {/* Soft rosy turmeric cheeks */}
        <ellipse cx="28.5" cy="57.2" rx="2.6" ry="1.4" fill="#F2B705" opacity="0.4" />
        <ellipse cx="51.5" cy="57.2" rx="2.6" ry="1.4" fill="#F2B705" opacity="0.4" />

        {/* Happy mouth */}
        <path
          d="M37 58.2c.9 1.3 2 1.8 3 1.8s2.1-.5 3-1.8"
          stroke="#2A1436"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {mood === "happy" && (
          <path d="M38.2 59.5c.6 1.5 3 1.5 3.6 0Z" fill="#F2B705" />
        )}

        {/* Cap underside gills */}
        <path
          d="M15 41.5c8 5.5 42 5.5 50 0-6 6-44 6-50 0Z"
          fill="#EDE4D3"
          stroke="#2A1436"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* Purple mushroom cap (matched to Twiggy Genie plum theme) */}
        <g className="mascot-cap">
          <path
            d="M12 40.5C12 21.5 24 10 40 10s28 11.5 28 30.5c-11 6.2-45 6.2-56 0Z"
            fill="#3B1F4A"
            stroke="#2A1436"
            strokeWidth="2.7"
            strokeLinejoin="round"
          />
          {/* Subtle plum highlight crescent */}
          <path
            d="M19 32c2.5-10 9.5-16.5 19-17.8"
            stroke="#6C3B87"
            strokeWidth="3.2"
            strokeLinecap="round"
            opacity="0.7"
          />
          {/* Cream & turmeric spots on the cap */}
          <ellipse cx="40" cy="27" rx="7.2" ry="6.2" fill="#FBF6EC" />
          <ellipse cx="22.5" cy="29.5" rx="4.6" ry="5.5" transform="rotate(-14 22.5 29.5)" fill="#FBF6EC" />
          <ellipse cx="58.5" cy="29" rx="4.8" ry="6" transform="rotate(14 58.5 29)" fill="#FBF6EC" />
          <circle cx="32" cy="16.5" r="2.6" fill="#F2B705" />
          <circle cx="51" cy="18.2" r="2.8" fill="#FBF6EC" />
          <circle cx="24" cy="38.5" r="2.3" fill="#F2B705" />
        </g>
      </g>

      {/* Tiny sparkle above cap when actively thinking or searching */}
      {(mood === "thinking" || mood === "searching" || mood === "happy") && (
        <path
          className="mascot-sparkle"
          d="M66 11l1.5 3.5L71 16l-3.5 1.5L66 21l-1.5-3.5L61 16l3.5-1.5L66 11Z"
          fill="#F2B705"
        />
      )}
    </svg>
  );
}
