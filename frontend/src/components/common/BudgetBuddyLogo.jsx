import React from "react";

/**
 * Budget Buddy geometric FinTech logo:
 * Minimal wallet frame integrated with an upward balance growth trend.
 */
export default function BudgetBuddyLogo({
  variant = "full", // "full" | "icon"
  size = 36,
  theme = "light", // "light" | "dark"
  subtitle = "",
}) {
  const isDarkSurface = theme === "dark";

  return (
    <div
      className="bb-logo-lockup"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: Math.max(8, Math.round(size * 0.28)),
        userSelect: "none",
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <rect
          width="48"
          height="48"
          rx="13"
          fill={isDarkSurface ? "#4F46E5" : "#172554"}
        />
        <rect
          x="10"
          y="14"
          width="28"
          height="20"
          rx="4.5"
          stroke="#FFFFFF"
          strokeWidth="2.2"
        />
        <path
          d="M10 20H38"
          stroke={isDarkSurface ? "#A5B4FC" : "#4F46E5"}
          strokeWidth="2.2"
        />
        <path
          d="M28.5 27C28.5 25.3431 29.8431 24 31.5 24H38V30H31.5C29.8431 30 28.5 28.6569 28.5 27Z"
          fill="#0D9488"
        />
        <circle cx="32" cy="27" r="1.4" fill="#FFFFFF" />
        <path
          d="M14.5 29L18.8 24.7L21.8 27.2L26 22.8"
          stroke="#2DD4BF"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {variant === "full" && (
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.15 }}>
          <span
            style={{
              fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif",
              fontWeight: 800,
              fontSize: Math.max(15, Math.round(size * 0.45)),
              letterSpacing: "-0.025em",
              color: isDarkSurface ? "#FFFFFF" : "#0F172A",
            }}
          >
            Budget Buddy
          </span>
          {subtitle && (
            <span
              style={{
                fontSize: "11px",
                fontWeight: 500,
                color: isDarkSurface ? "#94A3B8" : "#64748B",
                marginTop: "2px",
              }}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
