"use client";

import Link from "next/link";
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import {
  Activity, Bell, CheckCircle2, CircleAlert, Flag, LogIn, Radio, Settings2, ShieldCheck, Siren, X,
  XCircle, type LucideIcon,
} from "lucide-react";

import { relTime } from "@/lib/format";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";
import type { AuditEvent } from "@/types/api";

import { describe } from "../incidents/IncidentTimeline";

const POLL_MS = 8000;
const SEEN_KEY = (ws: string) => `fm-seen-${ws}`;

export type Tone = "critical" | "warning" | "success" | "info";
export interface EventMeta { icon: LucideIcon; tone: Tone; notify: boolean }

/** How an audit event is shown: icon, tone, and whether it is worth a notification. */
export function eventMeta(e: AuditEvent): EventMeta {
  const a = e.action;
  if (e.outcome === "failure" || a.endsWith(".failed")) return { icon: XCircle, tone: "critical", notify: true };
  if (a === "incident.opened" || a === "incident.declared") return { icon: Siren, tone: "critical", notify: true };
  if (a === "signal.firing" || (a === "resource.health_changed" && e.details.to !== "healthy"))
    return { icon: CircleAlert, tone: "warning", notify: true };
  if (a.endsWith(".proposed")) return { icon: ShieldCheck, tone: "warning", notify: true };
  if (a.endsWith(".approved") || a.endsWith(".succeeded") || a === "flagsmith.feature_state_changed")
    return { icon: CheckCircle2, tone: "success", notify: true };
  if (a.endsWith(".rejected") || a.endsWith(".cancelled")) return { icon: XCircle, tone: "warning", notify: true };
  if (a === "incident.transitioned" || a === "signal.resolved") return { icon: Activity, tone: "info", notify: true };
  if (a.startsWith("flagsmith.")) return { icon: Flag, tone: "info", notify: false };
  if (a.startsWith("auth.")) return { icon: LogIn, tone: "info", notify: false };
  return { icon: Settings2, tone: "info", notify: false };
}

export const TONE_CLASS: Record<Tone, string> = {
  critical: "bg-unavailable-soft text-unavailable",
  warning: "bg-degraded-soft text-degraded",
  success: "bg-healthy-soft text-healthy",
  info: "bg-surface-2 text-muted",
};

export function eventHref(ws: string, e: AuditEvent): string {
  return e.incident_id ? `/w/${ws}/incidents/${e.incident_id}` : `/w/${ws}/audit`;
}

interface LiveState {
  events: AuditEvent[] | null; connected: boolean; lastSync: Date | null;
  unread: number; markSeen: () => void;
}
const Ctx = createContext<LiveState>({ events: null, connected: false, lastSync: null, unread: 0, markSeen: () => {} });
export const useLive = () => useContext(Ctx);

function readSeen(ws: string): number {
  try { return Number(localStorage.getItem(SEEN_KEY(ws)) ?? 0); } catch { return 0; }
}

/** Polls the audit log, tracks unread notifications per browser and raises toasts for new events. */
export function LiveEventsProvider({ ws, children }: { ws: string; children: ReactNode }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [connected, setConnected] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [seen, setSeen] = useState(0);
  const [toasts, setToasts] = useState<AuditEvent[]>([]);
  const newest = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const data = await api.audit(ws);
        if (!alive) return;
        const top = data[0]?.seq ?? 0;
        if (newest.current === null) {
          // First load: nothing is "new" yet; a first-time viewer starts with everything read.
          const stored = readSeen(ws);
          setSeen(stored || top);
          if (!stored) try { localStorage.setItem(SEEN_KEY(ws), String(top)); } catch { /* ignore */ }
        } else if (top > newest.current) {
          const fresh = data.filter((e) => e.seq > newest.current! && eventMeta(e).notify).slice(0, 3);
          if (fresh.length) setToasts((t) => [...fresh, ...t].slice(0, 3));
        }
        newest.current = top;
        setEvents(data); setConnected(true); setLastSync(new Date());
      } catch {
        if (alive) setConnected(false);
      }
    };
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [ws]);

  useEffect(() => {
    if (!toasts.length) return;
    const id = setTimeout(() => setToasts((t) => t.slice(0, -1)), 6000);
    return () => clearTimeout(id);
  }, [toasts]);

  const markSeen = useCallback(() => {
    const top = events?.[0]?.seq ?? 0;
    setSeen(top);
    try { localStorage.setItem(SEEN_KEY(ws), String(top)); } catch { /* ignore */ }
  }, [events, ws]);

  const unread = useMemo(() => (events ?? []).filter((e) => e.seq > seen && eventMeta(e).notify).length, [events, seen]);
  const value = useMemo(() => ({ events, connected, lastSync, unread, markSeen }), [events, connected, lastSync, unread, markSeen]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 lg:left-64">
        {toasts.map((e) => {
          const m = eventMeta(e);
          return (
            <div key={e.seq} className="fm-rise pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-surface p-3 shadow-2">
              <span className={cx("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", TONE_CLASS[m.tone])}><m.icon size={16} aria-hidden /></span>
              <Link href={eventHref(ws, e)} className="min-w-0 flex-1" onClick={() => setToasts((t) => t.filter((x) => x.seq !== e.seq))}>
                <div className="text-sm font-medium">{describe(e)}</div>
                <div className="text-xs text-subtle">just now</div>
              </Link>
              <button type="button" aria-label="Dismiss" onClick={() => setToasts((t) => t.filter((x) => x.seq !== e.seq))}
                className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-fg"><X size={14} /></button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

/** "Live" status pill: pulsing while the feed is syncing, grey when it cannot reach the API. */
export function LivePill() {
  const { connected, lastSync } = useLive();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-muted"
      title={lastSync ? `Last synced ${lastSync.toLocaleTimeString()}` : "Connecting"}>
      <span className="relative flex size-2">
        {connected && <span className="absolute inline-flex size-full animate-ping rounded-full bg-healthy opacity-60" />}
        <span className={cx("relative inline-flex size-2 rounded-full", connected ? "bg-healthy" : "bg-unknown")} />
      </span>
      {connected ? "Live" : "Offline"}
    </span>
  );
}

/** Bell with unread count and a dropdown of recent notable events. */
export function NotificationBell({ ws }: { ws: string }) {
  const { events, unread, markSeen } = useLive();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const items = (events ?? []).filter((e) => eventMeta(e).notify).slice(0, 12);

  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent | KeyboardEvent) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !box.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => { setOpen((o) => !o); if (!open) markSeen(); }} aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative inline-flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg">
        <Bell size={18} />
        {unread > 0 && (
          <span className="tnum absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-unavailable px-1 text-[11px] font-semibold leading-[18px] text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fm-rise absolute right-0 top-11 z-50 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface shadow-2" style={{ ["--d" as string]: "0ms" }}>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="font-semibold">Notifications</span><LivePill />
          </div>
          <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted"><Radio size={18} className="mx-auto mb-2 text-subtle" aria-hidden />Nothing yet. Incidents, approvals and flag changes appear here.</li>}
            {items.map((e) => {
              const m = eventMeta(e);
              return (
                <li key={e.seq}>
                  <Link href={eventHref(ws, e)} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 transition-colors hover:bg-surface-2">
                    <span className={cx("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", TONE_CLASS[m.tone])}><m.icon size={15} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">{describe(e)}</span>
                      <span className="text-xs text-subtle">{relTime(e.at)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href={`/w/${ws}/audit`} onClick={() => setOpen(false)} className="block border-t border-border px-4 py-2.5 text-center text-sm text-accent hover:bg-surface-2">
            Open the full audit timeline
          </Link>
        </div>
      )}
    </div>
  );
}
