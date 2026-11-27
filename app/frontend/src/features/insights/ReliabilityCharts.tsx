"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Ring } from "@/components/ui/charts";
import { cx } from "@/lib/cx";
import { logoForResource, vendorLogo } from "@/lib/logos";
import type { Benchmarks, BusinessReport, UptimeReport } from "@/services/api";

import { fmtMinutes, pct, Source } from "./shared";

// Charts for the Reliability page. Numbers are measured (your incidents, live vendor status
// pages) or published (named source on hover and as a link). Grey always means no evidence.

const SLOT: Record<string, string> = { healthy: "bg-healthy", degraded: "bg-degraded", unavailable: "bg-unavailable", compromised: "bg-compromised" };
const short = (m: number | null | undefined) => m == null ? "–" : m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${(m / 60).toFixed(m < 600 ? 1 : 0)}h` : `${(m / 1440).toFixed(1)}d`;

export function Card({ title, right, children, className }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-3.5 shadow-1", className)}>
      <header className="mb-2.5 flex min-h-6 items-center gap-2"><h2 className="truncate text-sm font-semibold">{title}</h2><span className="ml-auto shrink-0">{right}</span></header>
      {children}
    </section>
  );
}

/** KPI with a ring (share) or a big number, and a tiny n. */
export function Kpi({ label, value, ring, n, sub, tone }: { label: string; value: string; ring?: number | null; n?: number; sub?: string; tone?: "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-healthy" : tone === "warn" ? "text-degraded" : tone === "bad" ? "text-unavailable" : "text-fg";
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface px-3.5 py-3 shadow-1">
      {ring !== undefined && <Ring value={ring} label={label} size={46} color={tone === "good" ? "var(--healthy)" : tone === "bad" ? "var(--unavailable)" : "var(--accent)"} />}
      <div className="min-w-0">
        <div className="truncate text-xs text-subtle">{label}</div>
        <div className={cx("tnum text-xl font-semibold tracking-tight", color)}>{value}</div>
        {(sub ?? (n !== undefined ? `n=${n}` : null)) && <div className="text-[11px] text-subtle">{sub ?? `n=${n}`}</div>}
      </div>
    </div>
  );
}

/** Race: minutes until users are fine again, yours vs the industry vs vendors. */
export function Race({ rows }: { rows: { label: string; minutes: number | null; tone: string; note: string; logo?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.minutes ?? 0), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} title={r.note} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
          <span className="flex min-w-0 items-center gap-2">{r.logo !== undefined && <BrandTile size="xs" logo={r.logo || undefined} name={r.label} flagmesh={r.logo === ""} />}<span className="truncate">{r.label}</span></span>
          <span className="h-3.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            {r.minutes !== null && <span className={cx("fm-grow block h-full rounded-full", r.tone)} style={{ width: `${Math.max((r.minutes / max) * 100, 2)}%` }} />}
          </span>
          <span className="tnum text-right font-semibold">{short(r.minutes)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Every service, last 24 h, one cell per slot. Grey = no evidence. */
export function UptimeGrid({ u, limit = 12 }: { u: UptimeReport; limit?: number }) {
  const rows = [...u.services].sort((a, b) => (a.healthy_share ?? 2) - (b.healthy_share ?? 2)).slice(0, limit);
  if (!rows.length) return <p className="text-sm text-unknown">No services yet.</p>;
  return (
    <div>
      <ul className="space-y-1.5">
        {rows.map((s) => (
          <li key={s.key} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_2.75rem] items-center gap-2.5 text-xs">
            <span className="flex min-w-0 items-center gap-1.5"><BrandTile size="xs" logo={logoForResource(s.key, s.name)} name={s.name} /><span className="truncate">{s.name}</span></span>
            <span className="flex h-4 gap-px" role="img" aria-label={`${s.name}: ${s.healthy_share == null ? "no evidence" : `${Math.round(s.healthy_share * 100)}% healthy`} over ${u.hours} hours`}>
              {s.slots.map((h, i) => <span key={i} className={cx("min-w-0 flex-1 rounded-[2px]", SLOT[h] ?? "bg-unknown/25")} />)}
            </span>
            <span className="tnum text-right text-muted">{s.healthy_share == null ? "–" : `${Math.round(s.healthy_share * 100)}%`}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-between pl-[8.6rem] pr-12 text-[10px] text-subtle"><span>{u.hours}h ago</span><span>now</span></div>
    </div>
  );
}

/** Weekly incidents as columns: affected (red) and on a backup (green). */
export function WeekColumns({ weeks }: { weeks: BusinessReport["weekly"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...weeks.map((w) => w.minutes_affected + w.minutes_protected));
  const w = weeks[hover ?? weeks.length - 1];
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-unavailable" />affected</span>
        <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-healthy" />on backup</span>
        {w && <span className="tnum ml-auto truncate">{w.week_start} · {w.incidents} inc</span>}
      </div>
      <div className="flex h-32 items-end gap-[3px]" role="img" aria-label={`Minutes affected and on a backup per week, ${weeks.length} weeks`}>
        {weeks.map((x, i) => (
          <div key={x.week_start} className={cx("flex h-full min-w-0 flex-1 flex-col justify-end gap-px", hover !== null && hover !== i && "opacity-50")}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            {x.minutes_protected > 0 && <span className="rounded-t-[3px] bg-healthy" style={{ height: `${Math.max((x.minutes_protected / max) * 100, 3)}%` }} />}
            {x.minutes_affected > 0 && <span className={cx("bg-unavailable", !x.minutes_protected && "rounded-t-[3px]")} style={{ height: `${Math.max((x.minutes_affected / max) * 100, 3)}%` }} />}
            {!x.minutes_affected && !x.minutes_protected && <span className="h-[2px] rounded bg-surface-3" />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Vendor median time to resolve, live from their status pages, with logos. */
export function VendorBars({ b, limit = 8 }: { b: Benchmarks; limit?: number }) {
  const rows = [...b.vendors_live.vendors].sort((x, y) => (y.median_minutes ?? -1) - (x.median_minutes ?? -1)).slice(0, limit);
  const max = Math.max(...rows.map((r) => r.median_minutes ?? 0), 1);
  return (
    <ul className="space-y-1.5">
      {rows.map((v) => (
        <li key={v.id} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-xs" title={v.within_hour == null ? undefined : `${pct(v.within_hour)} fixed within an hour · n=${v.n}`}>
          <span className="flex min-w-0 items-center gap-1.5"><BrandTile size="xs" logo={vendorLogo(v.id)} name={v.name} /><span className="truncate">{v.name}</span></span>
          <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>{v.median_minutes != null && <span className="fm-grow block h-full rounded-full bg-degraded" style={{ width: `${(v.median_minutes / max) * 100}%` }} />}</span>
          <span className="tnum text-right">{v.error ? <Badge tone="unknown">?</Badge> : short(v.median_minutes)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Real post-mortems, provider-timed. */
export function PostmortemBars({ b, limit = 10 }: { b: Benchmarks; limit?: number }) {
  const max = Math.max(...b.postmortems.map((p) => p.minutes), 1);
  return (
    <ul className="space-y-1.5">
      {b.postmortems.slice(0, limit).map((p) => (
        <li key={p.id} title={`${p.what} (${p.date})`}>
          <a href={p.url} target="_blank" rel="noreferrer" className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-xs hover:text-accent">
            <span className="flex min-w-0 items-center gap-1.5"><BrandTile size="xs" logo={logoForResource(p.vendor.toLowerCase(), p.vendor)} name={p.vendor} /><span className="truncate">{p.vendor}</span></span>
            <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className="fm-grow block h-full rounded-full bg-unavailable" style={{ width: `${(p.minutes / max) * 100}%` }} /></span>
            <span className="tnum text-right">{short(p.minutes)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A published distribution (DORA) as columns, with "You" on your band. */
export function Distribution({ rows, mine, label }: { rows: { label: string; value: string }[]; mine: number; label: string }) {
  const vals = rows.map((r) => parseFloat(r.value) || 0);
  const max = Math.max(...vals, 1);
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`${label}: ${rows.map((r, i) => `${r.label} ${vals[i]}%`).join(", ")}`}>
        {rows.map((r, i) => (
          <div key={r.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${r.label}: ${r.value}`}>
            {i === mine && <span className="rounded bg-healthy px-1 text-[9px] font-semibold text-accent-fg">You</span>}
            <span className="tnum text-[10px] text-muted">{vals[i]}%</span>
            <span className={cx("fm-grow w-full rounded-t-[4px]", i === mine ? "bg-healthy" : "bg-accent/35")} style={{ height: `${(vals[i]! / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">{rows.map((r) => <span key={r.label} className="min-w-0 flex-1 truncate text-center text-[9px] text-subtle" title={r.label}>{r.label.replace(/ of teams/, "")}</span>)}</div>
    </div>
  );
}

/** Published cost-of-downtime numbers as big tiles, source as a link. */
export function CostTiles({ b }: { b: Benchmarks }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {b.published.filter((p) => p.value).map((p) => (
        <li key={p.id} className="min-w-0 rounded-2xl border border-border bg-surface p-3.5 shadow-1" title={p.explain}>
          <div className="tnum text-xl font-semibold tracking-tight">{p.value}</div>
          <div className="line-clamp-2 text-xs text-muted">{p.metric}</div>
          <div className="mt-1.5"><Source source={p.source} url={p.url} /></div>
        </li>
      ))}
    </ul>
  );
}

export { fmtMinutes };

/** A card that flips between two or three views of the same space: no extra scroll. */
export function Flip<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <span role="tablist" className="inline-flex rounded-lg bg-surface-2 p-0.5">
      {options.map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={cx("rounded-md px-2 py-0.5 text-[11px] font-medium", value === id ? "bg-surface text-fg shadow-1" : "text-subtle hover:text-fg")}>{label}</button>
      ))}
    </span>
  );
}

/** Published cost-of-downtime numbers, dense: number, what it is, source link. */
export function CostList({ b }: { b: Benchmarks }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5">
      {b.published.filter((p) => p.value).slice(0, 6).map((p) => (
        <li key={p.id} className="min-w-0" title={`${p.metric}. ${p.explain}`}>
          <a href={p.url} target="_blank" rel="noreferrer" className="group block">
            <div className="tnum truncate text-base font-semibold tracking-tight group-hover:text-accent">{p.value!.replace(" per hour", "/h")}</div>
            <div className="line-clamp-2 text-[11px] leading-snug text-muted">{p.metric}</div>
            <div className="truncate text-[10px] text-subtle">{p.source.split(/[,(]/)[0]}</div>
          </a>
        </li>
      ))}
    </ul>
  );
}
