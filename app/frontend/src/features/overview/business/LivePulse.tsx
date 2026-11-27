"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, HeartPulse, Radio } from "lucide-react";

import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";
import type { AuditEvent, Incident, Resource } from "@/types/api";

import { useLive } from "../../live/LiveEvents";
import { useOutageFeed } from "../../insights/OutageRadar";

// The moving layer of the leadership home. Every motion is driven by real state:
// - heartbeat lines: one per key service; the *state* (healthy, degraded, down, no evidence) is
//   the service's recorded health, the waveform is a picture of it (no evidence = flat line);
// - the activity line: events per minute from the hash-chained activity log, last 30 minutes,
//   sliding every few seconds;
// - counters: outages the radar sees now, and time since the last incident, ticking.

type Pulse = "healthy" | "degraded" | "down" | "none";
const PULSE: Record<Pulse, { stroke: string; speed: string; label: string; text: string }> = {
  healthy: { stroke: "var(--healthy)", speed: "3.2s", label: "Healthy", text: "text-healthy" },
  degraded: { stroke: "var(--degraded)", speed: "1.8s", label: "Degraded", text: "text-degraded" },
  down: { stroke: "var(--unavailable)", speed: "0.9s", label: "Down", text: "text-unavailable" },
  none: { stroke: "var(--unknown)", speed: "6s", label: "No evidence", text: "text-subtle" },
};
const pulseOf = (h: string): Pulse => h === "healthy" ? "healthy" : h === "degraded" ? "degraded" : h === "unavailable" || h === "compromised" ? "down" : "none";

/** One ECG cycle in a 100x40 box; repeated twice and slid left forever. */
function wave(p: Pulse): string {
  if (p === "none") return "M0 20 L100 20";
  if (p === "healthy") return "M0 20 L30 20 L36 16 L40 20 L46 20 L50 4 L54 34 L58 20 L66 20 L72 14 L80 20 L100 20";
  if (p === "degraded") return "M0 20 L18 20 L22 13 L26 22 L34 20 L40 8 L44 30 L48 18 L56 23 L62 11 L66 27 L70 20 L84 16 L100 20";
  return "M0 20 L10 20 L14 2 L18 38 L22 20 L32 20 L36 4 L40 36 L44 20 L56 20 L60 3 L64 37 L68 20 L80 20 L84 6 L88 34 L92 20 L100 20";
}

export function Heartbeat({ state, className, strokeWidth = 2 }: { state: Pulse; className?: string; strokeWidth?: number }) {
  const v = PULSE[state];
  const d = wave(state);
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className={cx("overflow-hidden", className)} aria-hidden>
      <g className="fm-ecg" style={{ animationDuration: v.speed }}>
        <path d={d} fill="none" stroke={v.stroke} strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <path d={d} transform="translate(100 0)" fill="none" stroke={v.stroke} strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

const toMs = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();

/** Events per minute over the last 30 minutes, redrawn as time moves so the line slides. */
function ActivityLine({ events, now }: { events: AuditEvent[] | null; now: number }) {
  const N = 30;
  const counts = useMemo(() => {
    const c = Array(N).fill(0) as number[];
    for (const e of events ?? []) {
      const ago = Math.floor((now - toMs(e.at)) / 60000);
      if (ago >= 0 && ago < N) c[N - 1 - ago]! += 1;
    }
    return c;
  }, [events, now]);
  const max = Math.max(3, ...counts);
  const frac = (now % 60000) / 60000; // slide within the current minute
  const x = (i: number) => ((i - frac) / (N - 1)) * 300;
  const pts = counts.map((v, i) => `${x(i).toFixed(1)},${(78 - (v / max) * 66).toFixed(1)}`).join(" ");
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div>
      <svg viewBox="0 0 300 80" preserveAspectRatio="none" className="h-24 w-full" role="img" aria-label={`${total} recorded events in the last 30 minutes`}>
        {[20, 46, 72].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        <polygon points={`${x(0)},80 ${pts} ${x(N - 1)},80`} fill="var(--accent)" opacity="0.12" />
        <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <circle cx={x(N - 1)} cy={78 - (counts[N - 1]! / max) * 66} r="3.5" fill="var(--accent)" className="fm-breathe" />
      </svg>
      <div className="flex justify-between text-[11px] text-subtle"><span>30 min ago</span><span className="tnum">{total} events</span><span>now</span></div>
    </div>
  );
}

function since(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return d ? `${d}d ${p(h)}:${p(m)}:${p(sec)}` : `${p(h)}:${p(m)}:${p(sec)}`;
}

export function LivePulse({ ws }: { ws: string }) {
  const { events } = useLive();
  const now = useNow(1000);
  const resources = useApi(() => api.resources(ws), [ws], { pollMs: 20000 });
  const incidents = useApi(() => api.incidents(ws), [ws], { pollMs: 20000 });
  const feed = useOutageFeed(ws);
  const res: Resource[] = (resources.data ?? []).slice().sort((a, b) =>
    ["critical", "high", "medium", "low"].indexOf(a.criticality) - ["critical", "high", "medium", "low"].indexOf(b.criticality));
  const open = (incidents.data ?? []).filter((i: Incident) => ["alert", "suspected", "confirmed"].includes(i.state));
  const overall: Pulse = open.length ? "down" : res.some((r) => pulseOf(r.health) === "down") ? "down"
    : res.some((r) => pulseOf(r.health) === "degraded") ? "degraded" : res.some((r) => r.health === "healthy") ? "healthy" : "none";
  const last = (incidents.data ?? []).map((i) => toMs(i.detected_at)).sort((a, b) => b - a)[0];
  const ongoing = (feed.data?.items ?? []).filter((i) => i.ongoing).length;
  const v = PULSE[overall];

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
      <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="border-b border-border p-5 lg:border-b-0 lg:border-r">
          <div className="flex flex-wrap items-center gap-2">
            <HeartPulse size={16} aria-hidden className={v.text} />
            <h2 className="font-semibold">Live pulse</h2>
            <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium", overall === "healthy" ? "bg-healthy-soft text-healthy" : overall === "degraded" ? "bg-degraded-soft text-degraded" : overall === "down" ? "bg-unavailable-soft text-unavailable" : "bg-surface-2 text-subtle")}>
              {open.length ? `${open.length} open incident${open.length === 1 ? "" : "s"}` : v.label}
            </span>
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-subtle"><span className="relative flex size-2"><span className="fm-ping absolute inline-flex size-full rounded-full bg-healthy/60" /><span className="relative size-2 rounded-full bg-healthy" /></span>live</span>
          </div>
          <Heartbeat state={overall} className="mt-3 h-20 w-full" strokeWidth={2.5} />
          <ul className="mt-3 grid gap-x-5 gap-y-2 sm:grid-cols-2">
            {res.slice(0, 6).map((r) => {
              const p = pulseOf(r.health);
              return (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_5.5rem_4.5rem] items-center gap-2 text-sm">
                  <span className="truncate" title={r.name}>{r.name}</span>
                  <Heartbeat state={p} className="h-5 w-full" />
                  <span className={cx("text-right text-xs", PULSE[p].text)}>{PULSE[p].label}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[11px] text-subtle">Each line beats at the health FlagMesh has recorded for that service. A flat grey line means no evidence yet, never &quot;healthy&quot;.</p>
        </div>
        <div className="grid content-start gap-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-surface-2 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle"><Radio size={12} aria-hidden />Outages worldwide</div>
              <div className="tnum mt-1 text-2xl font-semibold">{feed.data ? ongoing : "…"}</div>
              <div className="text-xs text-muted">ongoing now, {feed.data?.sources.length ?? "~70"} sources</div>
            </div>
            <div className="rounded-xl bg-surface-2 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle"><Activity size={12} aria-hidden />{open.length ? "Incident open for" : "Since last incident"}</div>
              <div className={cx("tnum mt-1 text-2xl font-semibold", open.length ? "text-unavailable" : "text-fg")}>
                {open.length ? since(now - Math.min(...open.map((i) => toMs(i.detected_at)))) : last ? since(now - last) : "–"}
              </div>
              <div className="text-xs text-muted">{open.length ? "and counting" : "ticking live"}</div>
            </div>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium">Activity, live</h3>
            <ActivityLine events={events} now={now} />
          </div>
        </div>
      </div>
    </section>
  );
}
