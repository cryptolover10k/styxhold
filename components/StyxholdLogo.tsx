"use client";

import { useId } from "react";

/**
 * Styxhold logo — Logo 1 "Riverbend S" (chosen by Francis, Dec 26).
 * The S is the River Styx bending in one unbroken stroke: the oath that
 * cannot be rerouted. Ocean Solitude gradient inside the mark only;
 * the deep end is lifted (#5B8DB8 instead of #07111F) so the lower bend
 * stays legible on the dark glass topbar and at favicon size.
 */
export function StyxholdMark({ size = 30 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const gradId = `styxhold-river-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="9 1 48 60"
      role="img"
      aria-label="Styxhold logo"
      style={{ display: "block", flex: "none" }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#EAF3F5" />
          <stop offset="0.45" stopColor="#78B0BE" />
          <stop offset="1" stopColor="#5B8DB8" />
        </linearGradient>
      </defs>
      <path
        d="M45 15 C38 8, 24 9, 20 17 C16 25, 24 29, 33 31 C42 33, 48 37, 44 45 C40 53, 25 54, 18 46"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="9"
        strokeLinecap="round"
      />
      <circle cx="50" cy="12" r="4" fill={`url(#${gradId})`} />
    </svg>
  );
}
