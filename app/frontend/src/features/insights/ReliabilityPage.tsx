"use client";

import { useEffect, useState } from "react";

import { LineTabs } from "@/components/ui/LineTabs";
import { PageHeader } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { absTime } from "@/lib/format";
import { api, type Benchmarks } from "@/services/api";

import { OutageRadarTab } from "./OutageRadar";
import { Card, CostList, Distribution, Flip, Kpi, PostmortemBars, Race, UptimeGrid, VendorBars, WeekColumns } from "./ReliabilityCharts";
import { Source } from "./shared";
import { VendorBoard } from "./VendorStatusPage";

// One screen: your numbers, the industry's and the vendors' side by side. Cards that share a
// question flip between views instead of stacking, so the page barely scrolls.

const PER_MINUTE = 30_833; // New Relic Observability Forecast 2026, mean high-impact outage
const NR_URL = "https://www.businesswire.com/news/home/20260922268747/en/";
const CFR_BANDS = [0.02, 0.04, 0.08, 0.16, 0.32, 0.64, Infinity];

const usd = (v: number) => (v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : `$${Math.round(v / 1000)}K`);
const short = (m: number | null) => (m == null ? "–" : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} d`);
const times = (slow: number | null, fast: number | null) => (slow == null || fast == null || fast <= 0 ? "–" : `${Math.round(slow / fast)}×`);
function Stat({ value, label, good }: { value: string; label: string; good?: boolean }) {
  return <div className="min-w-0"><div className={`tnum text-lg font-semibold ${good ? "text-healthy" : ""}`}>{value}</div><div className="truncate text-[11px] text-subtle">{label}</div></div>;
}
const Skeleton = () => <div className="h-32 animate-pulse rounded-xl bg-surface-2" />;

function Overview({ ws, b }: { ws: string; b: Benchmarks }) {
  const biz = useApi(() => api.business(ws, 90), [ws], { pollMs: 120000 });
  const up = useApi(() => api.uptime(ws), [ws], { pollMs: 60000 });
  const [dora, setDora] = useState<"rec" | "cfr">("rec");
  const [ext, setExt] = useState<"vendors" | "outages">("vendors");

  const y = b.yours;
  const live = b.vendors_live;
  const slowest = [...live.vendors].filter((v) => v.median_minutes !== null).sort((a, c) => a.median_minutes! - c.median_minutes!).pop();
  const gap = live.pooled_median_minutes !== null && y.time_to_backup.median_minutes !== null
    ? Math.max(live.pooled_median_minutes - y.time_to_backup.median_minutes, 0) : null;
  const avail = biz.data?.totals.availability ?? null;
  const rec = b.published.find((p) => p.id === "dora-recovery");
  const cfr = b.published.find((p) => p.id === "dora-cfr");
  const cfrMine = y.backup_change_failure_rate.value;
  const doraSet = dora === "rec" ? rec : cfr;
  const mine = dora === "rec" ? (rec?.tiers?.findIndex((t) => t.label === y.time_to_backup.dora_tier) ?? -1)
    : cfrMine == null ? -1 : CFR_BANDS.findIndex((x) => cfrMine < x);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Availability" value={avail == null ? "–" : `${(avail * 100).toFixed(2)}%`} ring={avail} tone={avail != null && avail >= 0.999 ? "good" : avail != null ? "warn" : undefined} />
        <Kpi label="Time to backup" value={short(y.time_to_backup.median_minutes)} n={y.time_to_backup.n} tone={y.time_to_backup.dora_tier === "Under 1 hour" ? "good" : undefined} />
        <Kpi label="Time to approve" value={short(y.time_to_approve.median_minutes)} n={y.time_to_approve.n} />
        <Kpi label="Time to resolve" value={short(y.time_to_resolve.median_minutes)} n={y.time_to_resolve.n} />
        <Kpi label="Incidents" value={String(y.incidents)} sub={`${y.open_incidents} open · ${y.window_days} d`} tone={y.open_incidents ? "warn" : undefined} />
        <div className="flex min-w-0 flex-col justify-center rounded-2xl border border-healthy/30 bg-healthy-soft px-3.5 py-3 shadow-1" title="Minutes sooner than the vendor x $30,833 a minute (New Relic 2026 published mean)">
          <div className="truncate text-xs text-healthy">Saved per incident</div>
          <div className="tnum text-xl font-semibold tracking-tight text-healthy">{gap === null ? "–" : usd(gap * PER_MINUTE)}</div>
          <div className="truncate text-[11px] text-subtle">{gap === null ? "needs a backup" : `${short(gap)} before the vendor`}</div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-5" title="Until users are fine" right={<Source source="median · DORA · live" url={rec?.url ?? NR_URL} />}>
          <Race rows={[
            { label: "You (backup)", minutes: y.time_to_backup.median_minutes, tone: "bg-healthy", logo: "", note: y.time_to_backup.n ? `Detection to verified backup, ${y.time_to_backup.n} incidents, ${y.window_days} days.` : "No backup applied yet." },
            { label: "DORA top band", minutes: 60, tone: "bg-accent", note: "Under 1 hour: 21% of teams. DORA 2025." },
            { label: "Vendors (live)", minutes: live.pooled_median_minutes, tone: "bg-degraded", note: `${live.pooled_n} public incidents, live from status pages.` },
            ...(slowest ? [{ label: slowest.name, minutes: slowest.median_minutes, tone: "bg-unavailable", logo: slowest.id, note: `Slowest vendor, last ${slowest.n} incidents.` }] : []),
          ]} />
          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-border pt-3">
            <Stat value={times(live.pooled_median_minutes, y.time_to_backup.median_minutes)} label="faster than vendors" good />
            <Stat value={y.time_to_backup.dora_top_share != null ? `Top ${y.time_to_backup.dora_top_share}%` : "–"} label="DORA recovery" good={y.time_to_backup.dora_top_share != null} />
            <Stat value={live.pooled_within_hour != null ? `${Math.round((1 - live.pooled_within_hour) * 100)}%` : "–"} label="vendor outages > 1 h" />
          </div>
        </Card>
        <Card className="lg:col-span-4" title="DORA 2025"
          right={<Flip value={dora} onChange={setDora} options={[["rec", "Recovery"], ["cfr", "Change fail"]]} />}>
          {doraSet?.tiers ? <Distribution label={doraSet.metric} rows={doraSet.tiers} mine={mine} /> : <Skeleton />}
          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-border pt-3">
            <Stat value={y.time_to_backup.dora_tier ?? "–"} label="your recovery band" good={y.time_to_backup.dora_tier === "Under 1 hour"} />
            <Stat value={cfrMine == null ? "–" : `${Math.round(cfrMine * 100)}%`} label={`backups failed · n=${y.backup_change_failure_rate.n}`} good={cfrMine != null && cfrMine < 0.08} />
            <Stat value="21%" label="of teams recover < 1 h" />
          </div>
        </Card>
        <Card className="lg:col-span-3" title="Cost of downtime" right={<span className="text-[11px] text-subtle">published</span>}>
          <CostList b={b} />
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-4" title="Your services, 24 h" right={<span className="text-[11px] text-subtle">grey = no evidence</span>}>
          {up.data ? <UptimeGrid u={up.data} limit={7} /> : <Skeleton />}
        </Card>
        <Card className="lg:col-span-4" title={ext === "vendors" ? "Vendor fix time" : "Major outages"}
          right={<Flip value={ext} onChange={setExt} options={[["vendors", "Live"], ["outages", "Post-mortems"]]} />}>
          {ext === "vendors" ? <VendorBars b={b} limit={7} /> : <PostmortemBars b={b} limit={7} />}
        </Card>
        <Card className="lg:col-span-4" title="Weekly impact" right={<span className="text-[11px] text-subtle">90 d</span>}>
          {biz.data ? <WeekColumns weeks={biz.data.weekly} /> : <Skeleton />}
        </Card>
      </div>
    </div>
  );
}

type Tab = "overview" | "outages" | "vendors";
const TABS: { id: Tab; label: string }[] = [{ id: "overview", label: "Overview" }, { id: "outages", label: "Live outages" }, { id: "vendors", label: "Vendor status" }];

export function ReliabilityPage({ ws }: { ws: string }) {
  const state = useApi(() => api.benchmarks(ws), [ws], { pollMs: 300000 });
  const [tab, setTabState] = useState<Tab>("overview");
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the tab named in the link
    if (t === "vendors" || t === "outages") setTabState(t);
  }, []);
  const setTab = (t: Tab) => { setTabState(t); history.replaceState(null, "", t === "overview" ? `/w/${ws}/insights` : `/w/${ws}/insights?tab=${t}`); };
  return (
    <div>
      <PageHeader title="Reliability"
        help="Measured from your incidents and live vendor status pages, next to published benchmarks (DORA 2025, New Relic, PagerDuty, Uptime Institute). Hover any number for its source."
        meta={state.fetchedAt ? <>Live · {absTime(state.fetchedAt.toISOString())}</> : undefined} />
      <LineTabs label="Reliability views" value={tab} onChange={setTab} tabs={TABS} className="mb-4" />
      {tab === "outages" ? <OutageRadarTab ws={ws} /> : tab === "vendors" ? <VendorBoard ws={ws} /> : (
        <AsyncBlock state={state}>{(b) => <Overview ws={ws} b={b} />}</AsyncBlock>
      )}
    </div>
  );
}
