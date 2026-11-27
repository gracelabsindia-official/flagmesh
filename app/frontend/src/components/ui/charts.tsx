"use client";

/*
 * Small, dependency-free SVG charts for the dashboard (docs/design/design-system.md): thin
 * marks, text in text tokens, and "-" rather than 0% when there is nothing to measure.
 */

/** One proportion, e.g. coverage. Shows "-" rather than 0% when there is nothing to measure. */
export function Ring({ value, label, color = "var(--accent)", size = 56 }: {
  value: number | null; label: string; color?: string; size?: number;
}) {
  const r = 15, c = 2 * Math.PI * r;
  const pct = value === null ? null : Math.round(value * 100);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img"
      aria-label={pct === null ? `${label}: no data` : `${label}: ${pct}%`}>
      <svg viewBox="0 0 36 36" className="size-full -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="3.5" />
        {pct !== null && pct > 0 && (
          <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`} className="transition-[stroke-dasharray] duration-700 ease-out" />
        )}
      </svg>
      <span className="tnum absolute inset-0 flex items-center justify-center text-xs font-semibold">{pct === null ? "-" : `${pct}%`}</span>
    </div>
  );
}
