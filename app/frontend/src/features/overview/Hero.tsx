"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, CircleCheck, CircleDashed, Siren, TriangleAlert } from "lucide-react";

import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import type { Graph, Incident, Resource } from "@/types/api";

import { fmtMinutes } from "../insights/shared";

const BAD = new Set(["degraded", "unavailable", "compromised"]);

/** Features that depend, directly or through other services, on a service in trouble. */
export function affectedFeatures(graph: Graph | null, troubledKeys: Set<string>): string[] {
  if (!graph) return [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const hit = new Set(graph.nodes.filter((n) => n.kind !== "feature" && (troubledKeys.has(n.key) || BAD.has(n.health ?? ""))).map((n) => n.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of graph.edges) {
      if (hit.has(e.target) && !hit.has(e.source)) { hit.add(e.source); grew = true; }
    }
  }
  return [...hit].map((id) => byId.get(id)).filter((n) => n?.kind === "feature").map((n) => n!.name);
}

type Mood = "critical" | "warning" | "ok" | "quiet";
const MOOD: Record<Mood, { word: string; icon: ReactNode; dot: string }> = {
  critical: { word: "Incident", icon: <Siren size={16} aria-hidden />, dot: "bg-unavailable" },
  warning: { word: "Attention", icon: <TriangleAlert size={16} aria-hidden />, dot: "bg-degraded" },
  ok: { word: "All clear", icon: <CircleCheck size={16} aria-hidden />, dot: "bg-healthy" },
  quiet: { word: "Not set up", icon: <CircleDashed size={16} aria-hidden />, dot: "bg-unknown" },
};

function HeroStat({ label, value, note }: { label: string; value: ReactNode; note: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-hero-muted">{label}</div>
      <div className="tnum mt-1.5 text-3xl font-semibold leading-none tracking-tight">{value}</div>
      <div className="mt-1.5 text-xs text-hero-muted">{note}</div>
    </div>
  );
}

export function Hero({ ws, open, resources, graph, pending, featureCount, timeToBackup, vendorIssues, aside }: {
  ws: string; aside?: ReactNode; open: Incident[] | null; resources: Resource[] | null; graph: Graph | null; pending: number | null;
  featureCount: number | null; timeToBackup: number | null | undefined; vendorIssues: number | null;
}) {
  const troubled = (resources ?? []).filter((r) => BAD.has(r.health));
  const keys = new Set([...(open ?? []).flatMap((i) => i.resource_keys), ...troubled.map((r) => r.key)]);
  const affected = affectedFeatures(graph, keys);
  let mood: Mood, title: string, text: ReactNode, cta: { label: string; href: string } | null = null;
  const first = open?.[0];
  const sick = troubled[0];
  if (open && first) {
    mood = "critical";
    title = open.length === 1 ? "An incident needs attention" : `${open.length} incidents need attention`;
    text = <>{first.title} · started {relTime(first.detected_at)}</>;
    cta = { label: "Open incident", href: `incidents/${first.id}` };
  } else if (sick) {
    mood = "warning";
    title = `${sick.name} is ${sick.health}`;
    text = "Check what breaks and which backups are ready.";
    cta = { label: "See what breaks", href: `blast-radius?resource=${encodeURIComponent(sick.key)}` };
  } else if (pending) {
    mood = "warning";
    title = `${pending} change${pending === 1 ? " is" : "s are"} waiting for approval`;
    text = "An incident commander approves before any flag is switched.";
    cta = { label: "Review", href: "approvals" };
  } else if (featureCount) {
    mood = "ok";
    title = "Users are not affected";
    text = "No open incidents and no service reported in trouble. Services without evidence stay unknown.";
  } else {
    mood = "quiet";
    title = "Nothing is protected yet";
    text = "Add a feature and its backup so FlagMesh knows what to do when a service breaks.";
    cta = { label: "Add a feature", href: "features" };
  }
  const m = MOOD[mood];
  return (
    <section aria-live="polite" className="relative mb-4 overflow-hidden rounded-3xl bg-gradient-to-br from-hero to-hero-2 p-5 text-hero-fg shadow-2 lg:px-7">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-accent/30 blur-3xl" />
      <div className="relative grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
              <span className={cx("size-2 rounded-full", m.dot, mood === "critical" && "animate-pulse")} aria-hidden />{m.icon}{m.word}
            </span>
            {aside}
          </div>
          <h1 className="mt-2.5 text-2xl font-semibold leading-tight tracking-tight lg:text-[1.75rem]">{title}</h1>
          <p className="mt-1.5 line-clamp-2 max-w-xl text-sm text-hero-muted">{text}</p>
          {cta && (
            <Link href={`/w/${ws}/${cta.href}`} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-4 text-sm font-semibold text-hero hover:bg-white/90">
              {cta.label} <ArrowRight size={15} aria-hidden />
            </Link>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <HeroStat label="Features affected" value={graph && open ? affected.length : "…"}
            note={affected.length ? affected.slice(0, 2).join(", ") + (affected.length > 2 ? ` +${affected.length - 2}` : "") : featureCount ? `of ${featureCount} features` : "Nothing declared"} />
          <HeroStat label="Time to backup" value={timeToBackup === undefined ? "…" : fmtMinutes(timeToBackup)} note="Median, last 90 days" />
          <HeroStat label="Vendors with issues" value={vendorIssues ?? "…"} note="Live public status pages" />
        </div>
      </div>
    </section>
  );
}
