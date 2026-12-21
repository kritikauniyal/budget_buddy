import React from "react";

const F_TOP_SPINE_PATH =
  "M12 13.5C12 11.0147 14.0147 9 16.5 9H34.5C36.433 9 38 10.567 38 12.5" +
  "C38 14.433 36.433 16 34.5 16H19.5V35.5C19.5 37.433 17.933 39 16 39" +
  "C13.7909 39 12 37.2091 12 35V13.5Z";

const F_CLASP_BAR_PATH =
  "M19.5 21.5H31.5C33.433 21.5 35 23.067 35 25C35 26.933 33.433 28.5 31.5 28.5H19.5V21.5Z";

/**
 * FinMate Brand Identity — Minimal geometric F monogram with wallet-fold & balance clasp.
 * Palette: Deep Navy (#172554), Teal (#0D9488), White (#FFFFFF)
 */
export default function FinMateLogo({
  variant = "full", // "full" | "stacked" | "icon" | "mark"
  size = 36,
  theme = "light", // "light" | "dark"
  subtitle = "",
  className = "",
}) {
  const isDarkSurface = theme === "dark";
  const isStacked = variant === "stacked";
  const showWordmark = variant === "full" || isStacked;
  const isBareMark = variant === "mark";

  const wordmarkSize = isStacked
    ? Math.max(24, Math.round(size * 0.48))
    : Math.max(16, Math.round(size * 0.5));

  return (
    <div
      className={`bb-logo-lockup ${isDarkSurface ? "is-dark" : "is-light"} ${
        isStacked ? "is-stacked" : ""
      } ${className}`.trim()}
      style={{
        display: "inline-flex",
        flexDirection: isStacked ? "column" : "row",
        alignItems: "center",
        justifyContent: "center",
        gap: isStacked
          ? Math.max(10, Math.round(size * 0.22))
          : Math.max(10, Math.round(size * 0.28)),
        textAlign: isStacked ? "center" : "left",
        userSelect: "none",
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="FinMate monogram"
        role="img"
        className="bb-logo-svg"
        style={{ flexShrink: 0, display: "block" }}
      >
        {!isBareMark && (
          <rect
            x={isDarkSurface ? "0.75" : "0"}
            y={isDarkSurface ? "0.75" : "0"}
            width={isDarkSurface ? "46.5" : "48"}
            height={isDarkSurface ? "46.5" : "48"}
            rx={isDarkSurface ? "11.25" : "12"}
            fill="#172554"
            stroke={isDarkSurface ? "#0D9488" : "none"}
            strokeWidth={isDarkSurface ? "1.5" : "0"}
            className="bb-logo-container"
          />
        )}
        <path
          d={F_TOP_SPINE_PATH}
          fill={isBareMark && !isDarkSurface ? "#172554" : "#FFFFFF"}
        />
        <path d={F_CLASP_BAR_PATH} fill="#0D9488" />
      </svg>

      {showWordmark && (
        <div
          className="bb-logo-text-group"
          style={{
            display: "flex",
            flexDirection: "column",
            lineHeight: 1.15,
            alignItems: isStacked ? "center" : "flex-start",
          }}
        >
          <span
            className="bb-logo-wordmark"
            style={{
              fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif",
              fontWeight: 800,
              fontSize: wordmarkSize,
              letterSpacing: "-0.025em",
              color: isDarkSurface ? "#FFFFFF" : "#172554",
            }}
          >
            FinMate
          </span>
          {subtitle && (
            <span
              className="bb-logo-subtitle"
              style={{
                fontSize: isStacked ? "12.5px" : "10.5px",
                fontWeight: 500,
                color: isDarkSurface ? "#94A3B8" : "#64748B",
                marginTop: "3px",
                letterSpacing: "0.01em",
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
