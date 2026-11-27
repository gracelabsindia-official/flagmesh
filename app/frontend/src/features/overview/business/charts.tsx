"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { cx } from "@/lib/cx";
import type { BusinessReport } from "@/services/api";

// Chart pieces for the leadership view. Status colours carry their usual meaning (affected =
// unavailable, on a backup = healthy, no backup = degraded) and always come with a legend, so
// colour is never the only signal. Every chart has a table or text alternative.

export const money = (v: number | null | undefined) => v == null ? null
  : v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`;
export const dur = (m: number | null | undefined) => m == null ? "–"
  : m < 1 ? "<1 min" : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} d`;

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {items.map(([label, cls]) => <span key={label} className="inline-flex items-center gap-1.5"><span aria-hidden className={cx("size-2.5 rounded-sm", cls)} />{label}</span>)}
    </span>
  );
}

/** Change against the previous period. `goodWhenDown`: fewer incidents or minutes is better. */
export function Delta({ now, before, goodWhenDown = true, format = (d) => `${Math.abs(Math.round(d))}%`, mode = "pct" }: {
  now: number | null; before: number | null; goodWhenDown?: boolean; format?: (d: number) => string; mode?: "pct" | "abs";
}) {
  if (now == null || before == null) return null;
  if (mode === "pct" && before === 0) return <span className="text-xs text-subtle">{now === 0 ? "same as before" : "none in the period before"}</span>;
  const d = mode === "pct" ? ((now - before) / before) * 100 : now - before;
  if (Math.abs(d) < 0.05) return <span className="inline-flex items-center gap-0.5 text-xs text-subtle"><Minus size={12} aria-hidden />no change</span>;
  const better = goodWhenDown ? d < 0 : d > 0;
  const Icon = d > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx("inline-flex items-center gap-0.5 text-xs font-medium", better ? "text-healthy" : "text-unavailable")}>
      <Icon size={13} aria-hidden />{format(d)} <span className="font-normal text-subtle">vs previous period</span>
    </span>
  );
}

/** Small trend line for a KPI tile. Single series: no legend; the tile title names it. */
export function Spark({ values, label, tone = "var(--accent)" }: { values: number[]; label: string; tone?: string }) {
  const max = Math.max(1, ...values);
  const w = 100, h = 28;
  const pts = values.map((v, i) => `${(i / Math.max(values.length - 1, 1)) * w},${h - 2 - (v / max) * (h - 6)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-7 w-full" role="img" aria-label={label}>
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill={tone} opacity="0.1" />
      <polyline points={pts} fill="none" stroke={tone} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Weekly columns: time users were affected and time they spent on a backup instead. */
export function ImpactColumns({ weeks }: { weeks: BusinessReport["weekly"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...weeks.map((w) => w.minutes_affected + w.minutes_protected));
  const H = 180;
  const ticks = [max, max / 2, 0];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Legend items={[["Users affected", "bg-unavailable"], ["On a backup", "bg-healthy"]]} />
        <button type="button" className="ml-auto text-xs text-accent hover:underline" onClick={() => setTable((t) => !t)}>{table ? "Show chart" : "Show table"}</button>
      </div>
      {table ? (
        <div className="max-h-56 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs text-subtle"><th className="py-1 font-medium">Week of</th><th className="font-medium">Incidents</th><th className="font-medium">Affected</th><th className="font-medium">On backup</th></tr></thead>
            <tbody>{weeks.map((w) => <tr key={w.week_start} className="border-t border-border"><td className="py-1">{w.week_start}</td><td>{w.incidents}</td><td>{dur(w.minutes_affected)}</td><td>{dur(w.minutes_protected)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-2">
          <div className="flex flex-col justify-between text-right text-[10px] text-subtle tnum" style={{ height: H }}>
            {ticks.map((t, i) => <span key={i}>{dur(t)}</span>)}
          </div>
          <div className="relative" style={{ height: H }}>
            {ticks.map((_, i) => <div key={i} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ top: `${(i / 2) * 100}%` }} />)}
            <div className="absolute inset-0 flex items-end gap-[2px]" role="img" aria-label={`Minutes affected and on a backup per week, ${weeks.length} weeks`}>
              {weeks.map((w, i) => {
                const a = (w.minutes_affected / max) * H;
                const p = (w.minutes_protected / max) * H;
                return (
                  <div key={w.week_start} tabIndex={0} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none focus-visible:bg-surface-2"
                    onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                    aria-label={`Week of ${w.week_start}: ${w.incidents} incidents, ${dur(w.minutes_affected)} affected, ${dur(w.minutes_protected)} on a backup`}>
                    <div className={cx("flex w-full max-w-6 flex-col justify-end gap-[2px] transition-opacity", hover !== null && hover !== i && "opacity-50")}>
                      {p > 0 && <div className="rounded-t-[4px] bg-healthy" style={{ height: Math.max(p, 3) }} />}
                      {a > 0 && <div className={cx("bg-unavailable", p > 0 ? "" : "rounded-t-[4px]")} style={{ height: Math.max(a, 3) }} />}
                    </div>
                  </div>
                );
              })}
            </div>
            {hover !== null && weeks[hover] && (
              <div className="pointer-events-none absolute top-0 z-10 w-44 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-2"
                style={{ left: `clamp(0px, calc(${((hover + 0.5) / weeks.length) * 100}% - 5.5rem), calc(100% - 11rem))` }}>
                <div className="font-medium">Week of {weeks[hover].week_start}</div>
                <div className="text-muted">{weeks[hover].incidents} incident{weeks[hover].incidents === 1 ? "" : "s"}</div>
                <div className="mt-1 flex justify-between"><span>Affected</span><span className="tnum">{dur(weeks[hover].minutes_affected)}</span></div>
                <div className="flex justify-between"><span>On a backup</span><span className="tnum">{dur(weeks[hover].minutes_protected)}</span></div>
              </div>
            )}
          </div>
          <span />
          <div className="flex justify-between text-[11px] text-subtle"><span>{weeks[0]?.week_start}</span><span>this week</span></div>
        </div>
      )}
    </div>
  );
}

/** Median minutes for each step of a response, against what vendors take to fix things themselves. */
export function ResponseBars({ r, vendorMedian }: { r: BusinessReport["response"]; vendorMedian: number | null }) {
  const rows: [string, number | null, string, string][] = [
    ["Detected", r.detect, "Vendor's first post to FlagMesh opening the incident", "bg-accent"],
    ["Approved", r.approve, "Backup proposed to approved by an incident commander", "bg-accent"],
    ["On a backup", r.backup, "Detection to every flag verified in Flagsmith", "bg-healthy"],
    ["Resolved", r.resolve, "Detection to the incident closed", "bg-accent/60"],
    ["Vendors fixing it themselves", vendorMedian, "Median of real vendor incidents, read live from their status pages", "bg-degraded"],
  ];
  // Log scale so seconds and days both read.
  const max = Math.log10(Math.max(10, ...rows.map(([, v]) => v ?? 0)) + 1);
  return (
    <ul className="space-y-3">
      {rows.map(([label, v, hint, cls]) => (
        <li key={label}>
          <div className="flex items-baseline justify-between gap-3 text-sm"><span className="font-medium">{label}</span><span className="tnum">{v == null ? "No data yet" : dur(v)}</span></div>
          <div className="mt-1 h-2.5 rounded-full bg-surface-2" title={hint}>
            {v != null && <div className={cx("h-full rounded-full", cls)} style={{ width: `${Math.max(2, (Math.log10(v + 1) / max) * 100)}%` }} />}
          </div>
          <div className="mt-0.5 text-[11px] text-subtle">{hint}</div>
        </li>
      ))}
      <li className="text-[11px] text-subtle">Medians, log scale.</li>
    </ul>
  );
}

/** Features with and without a backup, per criticality. */
export function CriticalityBars({ rows }: { rows: BusinessReport["readiness"]["by_criticality"] }) {
  const max = Math.max(1, ...rows.map((r) => r.features));
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.criticality} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm">
          <span className="capitalize">{r.criticality}</span>
          <span className="flex h-3 gap-[2px]" title={`${r.with_backup} of ${r.features} ${r.criticality} features have a backup`}>
            {r.with_backup > 0 && <span className="h-full rounded-l-[4px] bg-healthy" style={{ width: `${(r.with_backup / max) * 100}%` }} />}
            {r.features - r.with_backup > 0 && <span className={cx("h-full bg-degraded", r.with_backup ? "" : "rounded-l-[4px]", "rounded-r-[4px]")} style={{ width: `${((r.features - r.with_backup) / max) * 100}%` }} />}
            {r.features === 0 && <span className="h-0.5 w-full self-center bg-surface-3" />}
          </span>
          <span className="tnum text-right text-xs text-muted">{r.features ? `${r.with_backup}/${r.features}` : "none"}</span>
        </div>
      ))}
      <Legend items={[["Has a backup", "bg-healthy"], ["No backup yet", "bg-degraded"]]} />
    </div>
  );
}

const SEV: [string, string][] = [["critical", "bg-unavailable"], ["high", "bg-unavailable/60"], ["medium", "bg-degraded"], ["low", "bg-unknown"], ["info", "bg-border-strong"]];

/** One 100% bar of incidents by severity, with counts in the legend. */
export function SeverityMix({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (!total) return <p className="text-sm text-muted">No incidents in this period.</p>;
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={SEV.map(([k]) => `${counts[k] ?? 0} ${k}`).join(", ")}>
        {SEV.filter(([k]) => counts[k]).map(([k, cls]) => <span key={k} className={cls} style={{ width: `${(counts[k]! / total) * 100}%` }} title={`${counts[k]} ${k}`} />)}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        {SEV.filter(([k]) => counts[k]).map(([k, cls]) => (
          <li key={k} className="flex items-center gap-1.5"><span aria-hidden className={cx("size-2.5 rounded-sm", cls)} /><span className="capitalize">{k}</span><span className="tnum ml-auto text-muted">{counts[k]}</span></li>
        ))}
      </ul>
    </div>
  );
}

const SOURCE_NAME: Record<string, string> = {
  status_page: "Vendor status pages", webhook: "Signed webhook", manual: "Raised by a person", alertmanager: "Prometheus",
  datadog: "Datadog", pagerduty: "PagerDuty", grafana: "Grafana", opsgenie: "Opsgenie", incident_io: "incident.io", airflow: "Airflow", datahub: "DataHub",
};

/** Where incidents were detected: single series, so one hue and no legend. */
export function SourceBars({ counts }: { counts: Record<string, number> }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (!rows.length) return <p className="text-sm text-muted">No incidents in this period.</p>;
  return (
    <ul className="space-y-2">
      {rows.map(([k, n]) => (
        <li key={k} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_2rem] items-center gap-2 text-sm">
          <span className="truncate">{SOURCE_NAME[k] ?? k}</span>
          <span className="h-3"><span className="block h-full rounded-r-[4px] bg-accent" style={{ width: `${(n / max) * 100}%` }} /></span>
          <span className="tnum text-right text-xs text-muted">{n}</span>
        </li>
      ))}
    </ul>
  );
}
