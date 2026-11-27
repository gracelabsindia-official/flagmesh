"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, ArrowRight, Banknote, Gauge, Globe2, MessageSquarePlus, ShieldCheck, Siren, Timer } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Ring } from "@/components/ui/charts";
import { Button, Panel } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import { logoForResource, vendorLogo } from "@/lib/logos";
import { api, type Benchmarks, type BusinessReport, type VendorStatus } from "@/services/api";
import type { Me } from "@/types/api";

import { LivePulse } from "./business/LivePulse";
import { CriticalityBars, Delta, dur, ImpactColumns, money, ResponseBars, SeverityMix, SourceBars, Spark } from "./business/charts";

function Kpi({ icon: Icon, label, value, delta, foot, spark, tone }: {
  icon: typeof Gauge; label: string; value: React.ReactNode; delta?: React.ReactNode; foot: React.ReactNode; spark?: React.ReactNode; tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface px-5 pb-3 pt-4 shadow-1">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle"><Icon size={14} aria-hidden />{label}</div>
      <div className={cx("tnum mt-1.5 text-[1.9rem] font-semibold leading-tight tracking-tight", tone)}>{value}</div>
      <div className="min-h-4">{delta}</div>
      {spark && <div className="mt-2">{spark}</div>}
      <div className="mt-1.5 text-xs text-muted">{foot}</div>
    </div>
  );
}

function HourCost({ ws, onSaved }: { ws: string; onSaved: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={async (e) => {
      e.preventDefault(); if (!v.trim()) return; setBusy(true);
      try { await api.setHourCost(ws, Math.round(Number(v))); onSaved(); } finally { setBusy(false); }
    }}>
      <label htmlFor="hour-cost" className="text-muted">One hour of user-facing outage costs us $</label>
      <input id="hour-cost" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/[^0-9]/g, ""))}
        className="h-8 w-32 rounded-md border border-border bg-surface px-2 tnum" placeholder="e.g. 50000" />
      <Button size="sm" variant="primary" disabled={busy || !v}>Save</Button>
    </form>
  );
}

/** Vendors many features lean on: features, critical ones, unprotected ones, live status and the vendor's own fix time. */
function VendorRisk({ rows, vendors, bench }: { rows: BusinessReport["concentration"]; vendors: VendorStatus[] | null; bench: Benchmarks | null }) {
  if (!rows.length) return <p className="text-sm text-muted">No vendor dependencies declared yet. Engineers map them on the Features page.</p>;
  const max = Math.max(1, ...rows.map((r) => r.features));
  const vendorFor = (key: string, name: string) => (vendors ?? []).find((v) => `${key} ${name}`.toLowerCase().replace(/[\s-]/g, "").includes(v.id.replace(/-/g, "")));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead><tr className="text-xs text-subtle">
          <th className="pb-2 font-medium">Vendor</th><th className="pb-2 font-medium">Features that depend on it</th>
          <th className="pb-2 font-medium">Status now</th><th className="pb-2 text-right font-medium">Their median fix</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const v = vendorFor(r.key, r.name);
            const fix = v ? bench?.vendors_live.vendors.find((b) => b.id === v.id)?.median_minutes : undefined;
            const status = v ? (v.indicator === "none" ? ["Operational", "text-healthy"] : v.indicator === "unknown" ? ["Unknown", "text-unknown"] : [v.description || v.indicator, "text-degraded"]) : ["Not watched", "text-subtle"];
            return (
              <tr key={r.key} className="border-t border-border">
                <td className="py-2.5 pr-3"><span className="flex min-w-0 items-center gap-2"><BrandTile size="sm" logo={logoForResource(r.key, r.name) ?? (v ? vendorLogo(v.id) : undefined)} icon={Globe2} /><span className="truncate">{r.name}</span></span></td>
                <td className="py-2.5 pr-3">
                  <span className="flex items-center gap-2">
                    <span className="flex h-3 w-40 gap-[2px]" title={`${r.features} features, ${r.unprotected} without a backup`}>
                      <span className="h-full rounded-l-[4px] bg-accent" style={{ width: `${((r.features - r.unprotected) / max) * 100}%` }} />
                      {r.unprotected > 0 && <span className="h-full rounded-r-[4px] bg-degraded" style={{ width: `${(r.unprotected / max) * 100}%` }} />}
                    </span>
                    <span className="tnum text-xs text-muted">{r.features}{r.critical ? ` · ${r.critical} critical` : ""}{r.unprotected ? ` · ${r.unprotected} exposed` : ""}</span>
                  </span>
                </td>
                <td className={cx("py-2.5 pr-3 text-xs", status[1])}>{status[0]}</td>
                <td className="tnum py-2.5 text-right text-xs">{fix != null ? dur(fix) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-subtle">Bar: features with a backup (accent) and without (amber). Status and fix times are read live from each vendor&apos;s public status page.</p>
    </div>
  );
}

/** The leadership home: what outages cost, how fast the team responds, how ready it is, where the risk is. */
export function BusinessView({ ws, me, bench, vendors }: { ws: string; me: Me | null; bench: Benchmarks | null; vendors: VendorStatus[] | null }) {
  const [days, setDays] = useState(90);
  const r = useApi(() => api.business(ws, days), [ws, days], { pollMs: 30000 });
  const d = r.data;
  const admin = me?.permissions.includes("workspace.admin") ?? false;
  const ready = d && d.readiness.features ? d.readiness.with_backup / d.readiness.features : null;
  const weeklyAffected = d?.weekly.map((w) => w.minutes_affected) ?? [];
  const avail = d?.totals.availability;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-lg font-semibold">Business view</h2>
        {[30, 90, 365].map((n) => (
          <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n}
            className={cx("rounded-full border px-3 py-1 text-xs", days === n ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:bg-surface-2")}>
            {n === 365 ? "12 months" : `${n} days`}
          </button>
        ))}
        {r.fetchedAt && <span className="text-xs text-subtle">updated {relTime(r.fetchedAt.toISOString())}</span>}
        <Link href={`/w/${ws}/requests`} className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-accent hover:bg-accent-soft"><MessageSquarePlus size={14} aria-hidden />Ask the team</Link>
      </div>

      <LivePulse ws={ws} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Activity} label="Availability" tone={avail != null && avail < 0.999 ? "text-degraded" : "text-healthy"}
          value={avail == null ? "…" : `${(avail * 100).toFixed(avail >= 0.9995 ? 3 : 2)}%`}
          delta={d && <Delta now={(d.totals.availability ?? 0) * 100} before={(d.previous.availability ?? 0) * 100} goodWhenDown={false} mode="abs" format={(x) => `${Math.abs(x).toFixed(2)} pts`} />}
          spark={<Spark values={weeklyAffected.map((m) => -m).map((m, _, a) => m - Math.min(...a))} label="Weekly time without user impact" tone="var(--healthy)" />}
          foot="Share of the period with no incident affecting users" />
        <Kpi icon={Banknote} label="Outage cost, estimated" tone="text-unavailable"
          value={!d ? "…" : money(d.totals.cost_affected) ?? dur(d.totals.minutes_affected)}
          delta={d && <Delta now={d.totals.minutes_affected} before={d.previous.minutes_affected} />}
          spark={<Spark values={weeklyAffected} label="Weekly time users were affected" tone="var(--unavailable)" />}
          foot={!d ? "Loading" : d.hour_cost ? `${dur(d.totals.minutes_affected)} affected × ${money(d.hour_cost)}/hour` : "Time users were affected. Money once an admin sets the hour cost."} />
        <Kpi icon={Timer} label="Time to safety" tone="text-healthy"
          value={!d ? "…" : dur(d.response.backup)}
          delta={d?.response.dora_tier && <span className="text-xs font-medium text-healthy">{d.response.dora_tier}: faster than {100 - (d.response.dora_top_share ?? 100)}% of teams (DORA 2025)</span>}
          spark={<Spark values={d?.weekly.map((w) => w.minutes_protected) ?? []} label="Weekly time users spent on a backup" tone="var(--healthy)" />}
          foot={d ? `Median, detection to verified backup · ${money(d.totals.cost_protected) ?? dur(d.totals.minutes_protected)} on backups` : "Loading"} />
        <Kpi icon={Siren} label="Incidents"
          value={d ? d.totals.incidents : "…"}
          delta={d && <Delta now={d.totals.incidents} before={d.previous.incidents} />}
          spark={<Spark values={d?.weekly.map((w) => w.incidents) ?? []} label="Incidents per week" />}
          foot={d ? `${d.totals.open} open now · ${d.totals.backed_up} switched to a backup` : "Loading"} />
      </div>

      {d && !d.hour_cost && admin && (
        <Panel title="Turn minutes into money">
          <HourCost ws={ws} onSaved={r.reload} />
          <p className="mt-2 text-xs text-subtle">Used only for the estimates on this page. For scale: New Relic&apos;s 2026 Observability Forecast puts a high-impact outage at $1.85M an hour for large companies; Uptime Institute (2026) finds 57% of major outages cost over $100,000.</p>
        </Panel>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Panel title="User impact, week by week">{d ? <ImpactColumns weeks={d.weekly} /> : <p className="text-sm text-muted">Loading…</p>}</Panel>
        <Panel title="How fast we respond">{d ? <ResponseBars r={d.response} vendorMedian={bench?.vendors_live.pooled_median_minutes ?? null} /> : <p className="text-sm text-muted">Loading…</p>}</Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Recovery readiness">
          {d ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <Ring value={ready} label="Features with a backup" size={64} color={ready !== null && ready < 0.8 ? "var(--degraded)" : "var(--healthy)"} />
                <div className="text-sm">
                  <div className="font-medium">{d.readiness.with_backup} of {d.readiness.features} features can fail over</div>
                  <div className="text-xs text-muted">{d.readiness.backups_tested} of {d.readiness.backups} backups tested in the last {d.readiness.tested_days} days</div>
                </div>
              </div>
              <CriticalityBars rows={d.readiness.by_criticality} />
            </div>
          ) : <p className="text-sm text-muted">Loading…</p>}
        </Panel>
        <Panel title="Incidents by severity">{d ? <SeverityMix counts={d.by_severity} /> : <p className="text-sm text-muted">Loading…</p>}</Panel>
        <Panel title="How incidents were detected">{d ? <SourceBars counts={d.by_source} /> : <p className="text-sm text-muted">Loading…</p>}</Panel>
      </div>

      <Panel title="Vendor risk">{d ? <VendorRisk rows={d.concentration} vendors={vendors} bench={bench} /> : <p className="text-sm text-muted">Loading…</p>}</Panel>

      <Panel title="Costliest incidents" actions={<Link href={`/w/${ws}/incidents`} className="inline-flex items-center gap-1 text-sm text-accent hover:underline">All incidents <ArrowRight size={13} aria-hidden /></Link>}>
        {!d ? <p className="text-sm text-muted">Loading…</p> : d.top_incidents.length === 0 ? <p className="text-sm text-muted">No incidents in this period.</p> : (
          <ul className="divide-y divide-border">
            {d.top_incidents.map((i) => {
              const total = Math.max(1, i.minutes_affected + i.minutes_protected);
              return (
                <li key={i.id}><Link href={`/w/${ws}/incidents/${i.id}`} className="grid gap-1.5 py-2.5 text-sm hover:text-accent sm:grid-cols-[minmax(0,1fr)_10rem_5rem_7rem] sm:items-center sm:gap-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{i.title}</span><span className="text-xs text-subtle">{relTime(i.detected_at)} · {i.severity}</span></span>
                  <span className="flex h-2.5 gap-[2px]" title={`${dur(i.minutes_affected)} affected, ${dur(i.minutes_protected)} on a backup`}>
                    <span className="h-full rounded-l-[4px] bg-unavailable" style={{ width: `${(i.minutes_affected / total) * 100}%` }} />
                    {i.minutes_protected > 0 && <span className="h-full rounded-r-[4px] bg-healthy" style={{ width: `${(i.minutes_protected / total) * 100}%` }} />}
                  </span>
                  <span className="tnum text-xs sm:text-right">{money(i.cost_affected) ?? dur(i.minutes_affected)}</span>
                  <span className={cx("text-xs sm:text-right", i.backed_up ? "text-healthy" : "text-muted")}>{i.backed_up ? "Backup applied" : i.open ? "Open" : "No backup"}</span>
                </Link></li>
              );
            })}
          </ul>
        )}
      </Panel>
      <p className="flex items-start gap-1.5 text-xs text-subtle"><ShieldCheck size={13} aria-hidden className="mt-0.5 shrink-0" />Measured from this workspace&apos;s incidents, approved backups and dependency map. Money is an estimate: measured minutes × the hour cost an admin set{d?.hour_cost ? ` (${money(d.hour_cost)})` : ""}.</p>
    </div>
  );
}
