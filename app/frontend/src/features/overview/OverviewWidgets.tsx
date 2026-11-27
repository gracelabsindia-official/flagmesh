"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { relTime } from "@/lib/format";
import { cx } from "@/lib/cx";
import type { AuditEvent } from "@/types/api";

import { describe } from "../incidents/IncidentTimeline";
import { RadarFeed } from "../insights/OutageRadar";
import { eventHref, eventMeta, LivePill, TONE_CLASS, type Tone } from "../live/LiveEvents";

export function Kpi({ icon: Icon, tone = "info", label, value, sub, visual, href }: {
  icon: LucideIcon; tone?: Tone; label: string; value: ReactNode; sub?: ReactNode; visual?: ReactNode; href?: string;
}) {
  const body = (
    <div className="flex h-full items-start gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1 transition-all duration-200 hover:-translate-y-px hover:shadow-[0_10px_24px_-12px_rgb(28_27_25/0.18)]">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          <span className={cx("inline-flex size-9 items-center justify-center rounded-xl", TONE_CLASS[tone])}><Icon size={18} aria-hidden /></span>
          <span className="text-sm text-muted">{label}</span>
        </div>
        <div className="tnum mt-3 text-[2rem] font-semibold leading-none tracking-tight">{value}</div>
        {sub && <div className="mt-2 text-xs text-muted">{sub}</div>}
      </div>
      {visual}
    </div>
  );
  return href ? <Link href={href} className="block rounded-2xl focus-visible:outline-offset-2">{body}</Link> : body;
}

export function LiveFeed({ ws, events }: { ws: string; events: AuditEvent[] | null }) {
  const [view, setView] = useState<"world" | "workspace">("world");
  const items = (events ?? []).filter((e) => !e.action.startsWith("auth.") && !e.action.startsWith("sso.")).slice(0, 6);
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface shadow-1">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-2.5">
        <h2 className="font-semibold">Live feed</h2>
        <div role="tablist" aria-label="Live feed" className="inline-flex rounded-lg bg-surface-2 p-0.5 text-xs font-medium">
          {([["world", "Outages worldwide"], ["workspace", "This workspace"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
              className={cx("rounded-md px-2.5 py-1 transition-colors", view === id ? "bg-surface text-fg shadow-1" : "text-muted hover:text-fg")}>{label}</button>
          ))}
        </div>
        <LivePill />
      </header>
      {view === "world" ? <RadarFeed ws={ws} limit={6} /> : events === null ? <p className="px-5 py-6 text-sm text-muted">Connecting…</p> : items.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">No activity recorded yet.</p>
      ) : (
        <ol className="relative px-5 py-3">
          <span aria-hidden className="absolute bottom-6 left-[37px] top-6 w-px bg-border" />
          {items.map((e) => {
            const m = eventMeta(e);
            return (
              <li key={e.seq} className="relative">
                <Link href={eventHref(ws, e)} className="-mx-2 flex gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2">
                  <span className={cx("relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full ring-4 ring-surface", TONE_CLASS[m.tone])}>
                    <m.icon size={15} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5">
                    <span className="block text-sm leading-snug">{describe(e)}</span>
                    <span className="text-xs text-subtle">{relTime(e.at)} · {e.actor_type === "user" ? "person" : e.actor_type}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
