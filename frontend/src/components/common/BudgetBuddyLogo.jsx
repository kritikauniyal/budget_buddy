import React from "react";

const B1_PATH =
  "M9.5 7H15.8C19.8 7 22.8 9.9 22.8 13.7C22.8 16.3 21.4 18.4 19.3 19.6" +
  "C21.8 20.8 23.4 23.4 23.4 26.8C23.4 31.3 20.1 34.8 15.6 34.8H9.5" +
  "C7.6 34.8 6 33.2 6 31.3V10.5C6 8.6 7.6 7 9.5 7Z" +
  "M11.6 11.6V17.9H15.1C16.8 17.9 18.1 16.6 18.1 14.8C18.1 13 16.8 11.6 15.1 11.6H11.6Z" +
  "M11.6 22.4V30.1H15.3C17.4 30.1 18.8 28.5 18.8 26.2C18.8 24 17.4 22.4 15.3 22.4H11.6Z";

const B2_PATH =
  "M26.5 13.2H34.4C38.4 13.2 41.4 16.1 41.4 19.9C41.4 22.5 40 24.6 37.9 25.8" +
  "C40.4 27 42 29.6 42 33C42 37.5 38.7 41 34.2 41H26.5" +
  "C25.4 41 24.6 40.2 24.6 39.1V15.1C24.6 14 25.4 13.2 26.5 13.2Z" +
  "M30.2 17.8V24.1H33.7C35.4 24.1 36.7 22.8 36.7 21C36.7 19.2 35.4 17.8 33.7 17.8H30.2Z" +
  "M30.2 28.6V36.3H33.9C36 36.3 37.4 34.7 37.4 32.4C37.4 30.2 36 28.6 33.9 28.6H30.2Z";

/**
 * Budget Buddy Brand Identity (Selected Equilibrium Stepped-Wallet BB Monogram)
 * Palette: Deep Navy (#172554), Teal (#0D9488), White (#FFFFFF)
 */
export default function BudgetBuddyLogo({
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
    ? Math.max(22, Math.round(size * 0.44))
    : Math.max(15, Math.round(size * 0.48));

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
          : Math.max(9, Math.round(size * 0.26)),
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
        aria-label="Budget Buddy monogram"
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
          fillRule="evenodd"
          clipRule="evenodd"
          d={B1_PATH}
          fill={isBareMark && !isDarkSurface ? "#172554" : "#FFFFFF"}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d={B2_PATH}
          fill="#0D9488"
        />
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
            Budget Buddy
          </span>
          {subtitle && (
            <span
              className="bb-logo-subtitle"
              style={{
                fontSize: isStacked ? "12px" : "10.5px",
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
