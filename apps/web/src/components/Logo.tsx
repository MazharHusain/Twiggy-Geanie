import Link from "next/link";

interface LogoProps {
  variant?: "light" | "dark";
  size?: "sm" | "md" | "lg";
}

/**
 * Single-line Twiggy Genie brand logo referencing the yellow map pin with cloche & steam
 * next to "Twiggy Genie" with a leaf above the "i". Transparent background, inline SVG.
 */
export function Logo({ variant = "light", size = "md" }: LogoProps) {
  const clocheColor = variant === "dark" ? "#FFFFFF" : "#3B1F4A";

  return (
    <Link
      href="/"
      className={`logo logo-${variant} logo-${size}`}
      aria-label="Twiggy Genie — Home"
    >
      <svg
        className="logo-pin"
        viewBox="0 0 56 60"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Outer yellow map pin with transparent inner cutout */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M28 4C15.85 4 6 13.85 6 26c0 13.3 15.1 25.8 20.45 29.85a2.55 2.55 0 0 0 3.1 0C34.9 51.8 50 39.3 50 26 50 13.85 40.15 4 28 4Zm0 35c-7.18 0-13-5.82-13-13s5.82-13 13-13 13 5.82 13 13-5.82 13-13 13Z"
          fill="#F2B705"
        />
        {/* Ground oval */}
        <ellipse cx="28" cy="57.6" rx="10.2" ry="1.9" fill="#F2B705" />
        {/* Steam wisps */}
        <path
          d="M25.2 25.2c-.9-1.7-.3-3.6.9-5 1-1.2 1.1-2.8.4-4.2 2.5 1.4 3.2 4 1.6 6.2-.7 1-1.5 1.9-1.2 3-.6.1-1.1.1-1.7 0Z"
          fill="#F2B705"
        />
        <path
          d="M29.4 25.2c-.5-1.2.2-2.5 1.1-3.4.8-.8 1-1.9.7-2.8 1.7 1 2 2.9.9 4.4-.5.6-1 1.2-.9 1.8h-1.8Z"
          fill="#F2B705"
        />
        {/* Cloche handle, dome & tray */}
        <circle cx="28" cy="27.3" r="1.55" fill={clocheColor} />
        <path d="M18.4 32.8a9.6 9.6 0 0 1 19.2 0H18.4Z" fill={clocheColor} />
        <rect x="16.7" y="33.7" width="22.6" height="2.1" rx="1.05" fill={clocheColor} />
      </svg>

      <span className="logo-wordmark" aria-hidden="true">
        <span className="logo-twiggy">
          Tw
          <span className="logo-i">
            <span className="logo-dotless-i">ı</span>
            <svg
              className="logo-leaf"
              viewBox="0 0 18 14"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M1.5 12.5C2.5 5.8 8.2 1.5 16.5 1.5 15.8 8.2 10.5 12.5 1.5 12.5Z"
                fill="#F2B705"
              />
              <path
                d="M2.2 12C5.8 9.2 9.5 6.4 13.8 3.6"
                stroke={variant === "dark" ? "#2A1436" : "#FBF6EC"}
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          ggy
        </span>{" "}
        <span className="logo-genie">Genie</span>
      </span>
    </Link>
  );
}
