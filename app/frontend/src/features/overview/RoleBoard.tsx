"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckSquare, ClipboardList, Flag, Server, ShieldCheck, ShieldPlus, Siren, Timer } from "lucide-react";

import { IncidentStateBadge, SeverityBadge } from "@/components/ui/badges";
import { Ring } from "@/components/ui/charts";
import { useApi } from "@/hooks/useApi";
import { absTime, relTime } from "@/lib/format";
import { api } from "@/services/api";
import type { ActionRequest, AuditEvent, Fallback, Feature, Incident, Me, Resource } from "@/types/api";

import { Kpi, LiveFeed } from "./OverviewWidgets";

const BAD = new Set(["degraded", "unavailable", "compromised"]);

/** A clock that ticks every second for the oldest open incident: the number a commander watches. */
function IncidentClock({ ws, inc }: { ws: string; inc: Incident }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const start = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(inc.detected_at) ? inc.detected_at : `${inc.detected_at}Z`).getTime();
  const s = Math.max(0, Math.floor((now - start) / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <Link href={`/w/${ws}/incidents/${inc.id}`} className="mb-4 flex flex-wrap items-center gap-4 rounded-2xl border border-unavailable/30 bg-unavailable-soft px-5 py-3 hover:brightness-[0.98]">
      <Timer size={20} aria-hidden className="text-unavailable" />
      <span className="tnum text-2xl font-semibold tracking-tight text-unavailable" aria-label={`Open for ${hh} hours ${mm} minutes`}>{hh > 23 ? `${Math.floor(hh / 24)}d ` : ""}{pad(hh % 24)}:{pad(mm)}:{pad(ss)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-fg">{inc.title}</span>
        <span className="text-xs text-muted">Open since {absTime(inc.detected_at)}. Every minute here is a minute users wait.</span>
      </span>
      <SeverityBadge severity={inc.severity} />
    </Link>
  );
}

function NeedsYou({ ws, me, open, pending }: { ws: string; me: Me | null; open: Incident[] | null; pending: ActionRequest[] | null }) {
  const canApprove = Boolean(me?.permissions.includes("action.approve"));
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface shadow-1">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 className="font-semibold">Needs you</h2>
        <Link className="text-sm text-accent hover:underline" href={`/w/${ws}/incidents`}>All incidents</Link>
      </header>
      {!open || !pending ? <p className="px-5 py-6 text-sm text-muted">Loading…</p> : open.length + pending.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-5 py-10 text-center">
          <ShieldCheck size={28} className="text-healthy" aria-hidden />
          <p className="font-medium">Nothing needs you</p>
          <p className="text-sm text-muted">Incidents and changes waiting for approval appear here.</p>
        </div>
      ) : (
        <ul className="max-h-[340px] divide-y divide-border overflow-y-auto">
          {pending.map((r) => (
            <li key={r.id}>
              <Link href={`/w/${ws}/approvals`} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm hover:bg-surface-2/60">
                <span className="inline-flex items-center gap-1 rounded-md bg-degraded-soft px-1.5 py-0.5 text-xs font-medium text-degraded"><CheckSquare size={12} aria-hidden />{canApprove && r.requested_by !== me?.user.id ? "Approve" : "Awaiting approval"}</span>
                <span className="min-w-0 flex-1 truncate">{r.items.length} flag change{r.items.length === 1 ? "" : "s"}: {r.reason}</span>
                <span className="text-xs text-subtle">{relTime(r.created_at)}</span>
              </Link>
            </li>
          ))}
          {open.map((i) => (
            <li key={i.id}>
              <Link href={`/w/${ws}/incidents/${i.id}`} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-surface-2/60">
                <IncidentStateBadge state={i.state} /><SeverityBadge severity={i.severity} />
                <span className="min-w-0 flex-1 truncate font-medium">{i.title}</span>
                <span className="tnum text-xs text-subtle" title={absTime(i.detected_at)}>{relTime(i.detected_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Engineers: the work that is theirs, not the whole incident queue. */
function YourWork({ ws, me, features, fallbacks, pending }: { ws: string; me: Me | null; features: Feature[] | null; fallbacks: Fallback[] | null; pending: ActionRequest[] | null }) {
  const reqs = useApi(() => api.teamRequests(ws, "open"), [ws], { pollMs: 15000 });
  const mine = (pending ?? []).filter((r) => r.requested_by === me?.user.id);
  const todo = (reqs.data ?? []).filter((r) => r.can_work);
  const bare = (features ?? []).filter((f) => !(fallbacks ?? []).some((b) => b.feature_id === f.id))
    .sort((a, b) => ["critical", "high", "medium", "low"].indexOf(a.criticality) - ["critical", "high", "medium", "low"].indexOf(b.criticality));
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface shadow-1">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3"><h2 className="font-semibold">Your work</h2><Link className="text-sm text-accent hover:underline" href={`/w/${ws}/requests`}>Requests</Link></header>
      <ul className="max-h-[360px] divide-y divide-border overflow-y-auto text-sm">
        {mine.map((r) => (
          <li key={r.id}><Link href={`/w/${ws}/approvals`} className="flex items-center gap-2 px-5 py-2.5 hover:bg-surface-2/60"><CheckSquare size={14} aria-hidden className="text-degraded" /><span className="min-w-0 flex-1 truncate">Your proposal waits for a commander: {r.reason}</span><span className="text-xs text-subtle">{relTime(r.created_at)}</span></Link></li>
        ))}
        {todo.map((r) => (
          <li key={r.id}><Link href={`/w/${ws}/requests`} className="flex items-center gap-2 px-5 py-2.5 hover:bg-surface-2/60"><ClipboardList size={14} aria-hidden className="text-accent" /><span className="min-w-0 flex-1 truncate">{r.subject ? <b className="font-medium">{r.subject}: </b> : null}{r.title}</span><span className="text-xs capitalize text-subtle">{r.priority}</span></Link></li>
        ))}
        {bare.slice(0, 6).map((f) => (
          <li key={f.id}><Link href={`/w/${ws}/features`} className="flex items-center gap-2 px-5 py-2.5 hover:bg-surface-2/60"><ShieldPlus size={14} aria-hidden className="text-degraded" /><span className="min-w-0 flex-1 truncate">Add a backup for <b className="font-medium">{f.name}</b></span><span className="text-xs capitalize text-subtle">{f.criticality}</span></Link></li>
        ))}
        {mine.length + todo.length + bare.length === 0 && <li className="px-5 py-8 text-center text-muted">Nothing waiting for you. Every feature has a backup.</li>}
      </ul>
    </section>
  );
}

export function RoleBoard({ ws, me, open, pending, resources, features, fallbacks, events }: {
  ws: string; me: Me | null; open: Incident[] | null; pending: ActionRequest[] | null; resources: Resource[] | null;
  features: Feature[] | null; fallbacks: Fallback[] | null; events: AuditEvent[] | null;
}) {
  const engineer = me?.role === "engineer";
  const res = resources ?? [];
  const troubled = res.filter((r) => BAD.has(r.health));
  const feats = features ?? [];
  const covered = feats.filter((f) => (fallbacks ?? []).some((fb) => fb.feature_id === f.id));
  const coverage = features && fallbacks && feats.length ? covered.length / feats.length : null;
  const oldest = open?.slice().sort((a, b) => a.detected_at.localeCompare(b.detected_at))[0];
  return (
    <>
      {!engineer && oldest && <IncidentClock ws={ws} inc={oldest} />}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Siren} tone={open?.length ? "critical" : "success"} label="Open incidents" href={`/w/${ws}/incidents`}
          value={open ? open.length : "-"} sub={open ? (open.length ? "Needs a response" : "None right now") : undefined} />
        <Kpi icon={CheckSquare} tone={pending?.length ? "warning" : "info"} label={engineer ? "Your proposals waiting" : "Waiting for approval"} href={`/w/${ws}/approvals`}
          value={pending ? (engineer ? pending.filter((r) => r.requested_by === me?.user.id).length : pending.length) : "-"}
          sub={pending ? (engineer ? "A commander approves" : pending.length ? "Needs an approver" : "Nothing waiting") : undefined} />
        <Kpi icon={engineer ? Flag : ShieldCheck} tone="info" label="Features with a backup" href={`/w/${ws}/features`}
          value={coverage === null ? "-" : `${covered.length}/${feats.length}`}
          sub={coverage === null ? "No features yet" : coverage < 1 ? `${feats.length - covered.length} have nothing to switch to` : "Every feature is covered"}
          visual={<Ring value={coverage} label="Features with a backup" color={coverage !== null && coverage < 0.6 ? "var(--degraded)" : "var(--healthy)"} />} />
        <Kpi icon={Server} tone={troubled.length ? "critical" : "info"} label="Services in trouble" href={`/w/${ws}/services`}
          value={resources ? troubled.length : "-"}
          sub={resources ? `${res.filter((r) => r.health === "unknown").length} of ${res.length} have no evidence yet` : undefined} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {engineer ? <YourWork ws={ws} me={me} features={features} fallbacks={fallbacks} pending={pending} /> : <NeedsYou ws={ws} me={me} open={open} pending={pending} />}
        <LiveFeed ws={ws} events={events} />
      </div>
    </>
  );
}
