import { cx } from "@/lib/cx";

/** Tiny bar chart for a KPI card. Accessible as one sentence. */
export function Sparkbars({ values, label, color = "var(--accent)", height = 40 }: {
  values: number[]; label: string; color?: string; height?: number;
}) {
  const max = Math.max(...values, 1);
  const w = 100 / Math.max(values.length, 1);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img"
      aria-label={`${label}: ${total} in total, peak ${max === 1 && total === 0 ? 0 : max} in a day`}>
      {values.map((v, i) => {
        const h = v === 0 ? 1.5 : Math.max((v / max) * (height - 2), 3);
        return <rect key={i} x={i * w + w * 0.15} y={height - h} width={w * 0.7} height={h} rx={0.8}
          fill={v === 0 ? "var(--surface-3)" : color} />;
      })}
    </svg>
  );
}

const TIERS = [
  { label: "Under 1 hour", until: 60, cls: "bg-healthy" },
  { label: "Under 1 day", until: 1440, cls: "bg-healthy/60" },
  { label: "1 day to 1 week", until: 10080, cls: "bg-degraded/70" },
  { label: "1 week to 1 month", until: 43200, cls: "bg-unavailable/70" },
];

/** Where a recovery time sits on DORA 2025's recovery bands (log scale so minutes and weeks both fit). */
export function TierGauge({ minutes }: { minutes: number | null }) {
  const pos = (m: number) => Math.min(Math.max(Math.log10(Math.max(m, 1)) / Math.log10(43200), 0), 1) * 100;
  const ends = TIERS.map((t) => pos(t.until));
  return (
    <div>
      <div className="relative flex h-2.5 overflow-hidden rounded-full" aria-hidden>
        {TIERS.map((t, i) => <span key={t.label} className={t.cls} style={{ width: `${ends[i]! - (i ? ends[i - 1]! : 0)}%` }} />)}
      </div>
      <div className="relative h-3" aria-hidden>
        {minutes !== null && <span className="absolute -top-0.5 size-0 -translate-x-1/2 border-x-[5px] border-b-[6px] border-x-transparent border-b-fg" style={{ left: `${pos(minutes)}%` }} />}
      </div>
      <div className="relative h-4 text-[11px] text-subtle" aria-hidden>
        {([[1, "1 min"], [60, "1 h"], [1440, "1 day"], [43200, "1 month"]] as const).map(([m, l], i) => (
          <span key={l} className={cx("absolute whitespace-nowrap", i === 0 ? "" : i === 3 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${pos(m)}%` }}>{l}</span>
        ))}
      </div>
    </div>
  );
}
