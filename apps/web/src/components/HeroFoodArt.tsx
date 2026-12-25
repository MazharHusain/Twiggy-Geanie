/**
 * Original decorative inline SVG art for the home hero.
 * Kept strictly at low opacity along edges (never behind text), < 5 KB total.
 */
export function HeroFoodArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      {/* Left / edge scattered Indian food motifs */}
      <svg
        className="hero-motif hero-motif-left"
        viewBox="0 0 260 440"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Star anise (top left) */}
        <g transform="translate(52 62)" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0-24 L6-8 L22-14 L10-2 L22 10 L6 8 L0 24 L-6 8 L-22 10 L-10-2 L-22-14 L-6-8 Z" />
          <circle cx="0" cy="0" r="3" fill="currentColor" />
        </g>

        {/* Coriander leaf (upper mid left) */}
        <g transform="translate(118 148) rotate(-22)" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 24 C-14 14 -20 -4 -10 -16 C-5 -22 0 -18 0 -12 C0 -18 5 -22 10 -16 C20 -4 14 14 0 24 Z" />
          <path d="M0 24 L0 -6" />
          <path d="M0 10 L-8 2" />
          <path d="M0 6 L8 -2" />
        </g>

        {/* Chilli (mid left) */}
        <g transform="translate(36 226) rotate(24)" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-4 -20 C8 -16 14 0 10 18 C7 28 -2 34 -10 38 C-4 28 -2 14 -4 2 C-6 -8 -10 -16 -4 -20 Z" />
          <path d="M-4 -20 C-8 -28 -6 -34 -2 -36" />
        </g>

        {/* Lemon slice (lower left) */}
        <g transform="translate(112 316)" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <circle cx="0" cy="0" r="22" />
          <circle cx="0" cy="0" r="17" strokeOpacity="0.6" />
          <path d="M0 -17 L0 17 M-17 0 L17 0 M-12 -12 L12 12 M12 -12 L-12 12" strokeOpacity="0.7" />
        </g>

        {/* Small bowl / katori with gentle steam (bottom left) */}
        <g transform="translate(48 394)" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-24 0 H24 C22 16 12 24 0 24 C-12 24 -22 16 -24 0 Z" />
          <path d="M-14 27 H14" />
          <path d="M-9 -8 C-11 -14 -7 -18 -9 -24" strokeOpacity="0.65" />
          <path d="M1 -10 C-1 -16 3 -20 1 -26" strokeOpacity="0.65" />
          <path d="M11 -8 C9 -14 13 -18 11 -24" strokeOpacity="0.65" />
        </g>
      </svg>

      {/* Subtle top-right edge accent motifs (shown on tablet+) */}
      <svg
        className="hero-motif hero-motif-top"
        viewBox="0 0 180 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <g transform="translate(42 50) rotate(18)" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 20 C-12 12 -16 -2 -8 -14 C-4 -18 0 -14 0 -10 C0 -14 4 -18 8 -14 C16 -2 12 12 0 20 Z" />
          <path d="M0 20 L0 -4" />
        </g>
        <g transform="translate(122 44)" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <circle cx="0" cy="0" r="18" />
          <path d="M0 -14 L0 14 M-14 0 L14 0 M-10 -10 L10 10 M10 -10 L-10 10" strokeOpacity="0.65" />
        </g>
      </svg>

      {/* Large simple thali illustration, partly visible on the right edge on desktop only */}
      <svg
        className="hero-thali"
        viewBox="0 0 360 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Outer plate rim */}
        <circle cx="180" cy="180" r="168" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="180" cy="180" r="154" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.55" />

        {/* Katori bowls arranged around the rim */}
        <g stroke="currentColor" strokeWidth="2">
          {/* Top bowl */}
          <circle cx="180" cy="76" r="34" />
          <circle cx="180" cy="76" r="24" strokeOpacity="0.5" strokeDasharray="3 4" />
          {/* Upper-left bowl */}
          <circle cx="96" cy="122" r="30" />
          <circle cx="96" cy="122" r="21" strokeOpacity="0.5" />
          {/* Lower-left bowl */}
          <circle cx="96" cy="238" r="30" />
          <circle cx="96" cy="238" r="20" strokeOpacity="0.5" />
          {/* Bottom bowl */}
          <circle cx="180" cy="284" r="32" />
          <circle cx="180" cy="284" r="22" strokeOpacity="0.5" />
        </g>

        {/* Simple flatbread / roti + garnish in the center */}
        <circle cx="212" cy="180" r="56" stroke="currentColor" strokeWidth="2" />
        <circle cx="212" cy="180" r="44" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.45" strokeDasharray="5 5" />
        <path
          d="M196 172 C202 164 214 166 218 176 C222 186 212 194 202 190"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />

        {/* Lemon wedge beside center */}
        <path
          d="M142 168 A18 18 0 0 1 168 194 Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeOpacity="0.7"
        />
      </svg>
    </div>
  );
}
