"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Radio } from "lucide-react";

import { Panel } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";

import { useOutageFeed } from "../insights/OutageRadar";

// The "live" layer of every Command center: a ticker of what the outage radar is seeing right
// now, and status-page style bars for each service over the last 24 hours. Both are real data:
// the ticker is the live radar, the bars are recorded health changes. No evidence = grey.

const SLOT: Record<string, [string, string]> = {
  healthy: ["bg-healthy", "Healthy"], degraded: ["bg-degraded", "Degraded"],
  unavailable: ["bg-unavailable", "Unavailable"], compromised: ["bg-compromised", "Compromised"],
  unknown: ["bg-unknown/35", "No evidence"],
};

function useTick(ms: number) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

/** One line that cycles through live outages worldwide; your vendors first. */
export function LiveTicker({ ws }: { ws: string }) {
  const st = useOutageFeed(ws);
  const tick = useTick(3500);
  const items = (st.data?.items ?? []).filter((i) => i.ongoing)
    .sort((a, b) => Number(Boolean(b.mine)) - Number(Boolean(a.mine)));
  const cur = items.length ? items[tick % items.length] : undefined;
  const sources = st.data?.sources.length ?? 0;
  const mine = items.filter((i) => i.mine).length;
  return (
    <div className="mb-4 flex min-w-0 items-center gap-3 overflow-hidden rounded-xl border border-border bg-surface px-3 py-2 text-sm shadow-1">
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-unavailable-soft px-2 py-0.5 text-xs font-semibold text-unavailable">
        <span className="relative flex size-2"><span className="fm-ping absolute inline-flex size-full rounded-full bg-unavailable/60" /><span className="relative size-2 rounded-full bg-unavailable" /></span>LIVE
      </span>
      {!st.data ? (
        <span className="flex min-w-0 items-center gap-2 text-muted"><Radio size={14} aria-hidden className="fm-spin shrink-0" />Checking about 70 live sources…</span>
      ) : (
        <>
          <span className="hidden shrink-0 text-xs text-subtle sm:inline">{sources} sources · {items.length} ongoing{mine ? ` · ${mine} about your vendors` : ""}</span>
          <span key={cur?.id ?? "none"} className="fm-rise min-w-0 flex-1 truncate" aria-live="off">
            {cur ? <>{cur.mine && <b className="mr-1 text-unavailable">You use it ·</b>}<b className="font-medium">{cur.vendor}</b> <span className="text-muted">{cur.title}</span></> : <span className="text-muted">No ongoing outages reported by the sources that answered.</span>}
          </span>
          <Link href={`/w/${ws}/outages`} className="inline-flex shrink-0 items-center gap-1 text-xs text-accent hover:underline">Radar <ArrowRight size={12} aria-hidden /></Link>
        </>
      )}
    </div>
  );
}

/** Status-page style health history per service. */
export function UptimeBars({ ws, limit = 8 }: { ws: string; limit?: number }) {
  const st = useApi(() => api.uptime(ws), [ws], { pollMs: 30000 });
  const [all, setAll] = useState(false);
  const rows = (st.data?.services ?? []).slice().sort((a, b) => b.changes - a.changes || a.name.localeCompare(b.name));
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <Panel title="Service health, last 24 hours" actions={<Link href={`/w/${ws}/services`} className="text-sm text-accent hover:underline">Services</Link>}>
      {!st.data ? <p className="text-sm text-muted">Loading…</p> : rows.length === 0 ? <p className="text-sm text-muted">No services declared yet.</p> : (
        <div className="space-y-2.5">
          {shown.map((s) => (
            <div key={s.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
              <span className="truncate" title={s.name}>{s.name}</span>
              <span className="flex h-5 gap-px" role="img" aria-label={`${s.name}: ${s.healthy_share == null ? "no evidence in 24 hours" : `${Math.round(s.healthy_share * 100)}% healthy where measured`}`}>
                {s.slots.map((h, i) => (
                  <span key={i} title={`${SLOT[h]?.[1] ?? h}`} className={cx("min-w-0 flex-1 rounded-[2px]", SLOT[h]?.[0] ?? "bg-unknown/35", i === s.slots.length - 1 && "fm-breathe")} />
                ))}
              </span>
              <span className={cx("tnum text-right text-xs", s.healthy_share == null ? "text-subtle" : s.healthy_share < 0.99 ? "text-degraded" : "text-healthy")}>
                {s.healthy_share == null ? "no data" : `${(s.healthy_share * 100).toFixed(s.healthy_share === 1 ? 0 : 1)}%`}
              </span>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              {(["healthy", "degraded", "unavailable", "unknown"] as const).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span className={cx("size-2.5 rounded-sm", SLOT[k]![0])} />{SLOT[k]![1]}</span>)}
            </span>
            <span className="text-xs text-subtle">24 h ago → now</span>
          </div>
          {rows.length > limit && <button type="button" className="text-xs text-accent hover:underline" onClick={() => setAll((x) => !x)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
        </div>
      )}
    </Panel>
  );
}
