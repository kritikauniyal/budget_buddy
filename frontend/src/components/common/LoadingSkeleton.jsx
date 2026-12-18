import React from "react";

/**
 * Clean FinTech pulsing skeleton loader for page transitions and async data states.
 */
export function PageSkeleton({ cards = 4 }) {
  return (
    <div className="module-page" aria-busy="true" aria-label="Loading content">
      <div className="skeleton-header-row">
        <div className="skeleton-line title" />
        <div className="skeleton-line subtitle" />
      </div>

      <div className="skeleton-cards-grid">
        {Array.from({ length: cards }).map((_, i) => (
          <div className="skeleton-card" key={i}>
            <div className="skeleton-line short" />
            <div className="skeleton-line amount" />
            <div className="skeleton-line medium" />
          </div>
        ))}
      </div>

      <div className="skeleton-panel">
        <div className="skeleton-line medium" />
        <div className="skeleton-row" />
        <div className="skeleton-row" />
        <div className="skeleton-row" />
      </div>
    </div>
  );
}

export default PageSkeleton;
