"use client";

import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

import { WhoCan } from "@/features/governance/people";
import type { Perm } from "@/features/governance/roles";
import { cx } from "@/lib/cx";
import type { Fallback, Feature, Me, Resource } from "@/types/api";

interface Step { title: string; text: string; cta: string; href: string; done: boolean; needs: Perm }

/**
 * Four steps from empty to protected, each computed from real data with one button. Hidden once
 * everything is done; while loading (any input null) nothing is shown rather than a guess.
 */
export function SetupGuide({ ws, me, resources, features, fallbacks }: {
  ws: string; me: Me | null; resources: Resource[] | null; features: Feature[] | null; fallbacks: Fallback[] | null;
}) {
  if (!me || !resources || !features || !fallbacks) return null;
  const steps: Step[] = [
    { title: "Connect Flagsmith", text: "So FlagMesh can read and switch your flags.", cta: "Connect", href: "connections",
      done: me.integrations.flagsmith.configured, needs: "workspace.admin" },
    { title: "Add your services", text: "The vendors and systems your features call: payments, AI, search…", cta: "Add a service", href: "services",
      done: resources.length > 0, needs: "registry.write" },
    { title: "Add features and backups", text: "For each feature: its flag, what it needs, and the safe flag change if that breaks.", cta: "Add a feature", href: "features",
      done: features.length > 0 && fallbacks.length > 0, needs: "registry.write" },
    { title: "Send alerts in", text: "Datadog, PagerDuty, Grafana and others mark a service as down automatically.", cta: "Connect alerts", href: "connections",
      done: resources.some((r) => r.health_observed_at), needs: "workspace.admin" },
  ];
  const done = steps.filter((s) => s.done).length;
  const mine = (s: Step) => me.permissions.includes(s.needs);
  // Setup is for the people who set things up: responders and viewers never see this card.
  if (done === steps.length || !steps.some(mine)) return null;
  const next = steps.findIndex((s) => !s.done);

  return (
    <section aria-labelledby="setup-title" className="mb-6 rounded-2xl border border-border bg-surface p-5 shadow-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="setup-title" className="font-semibold">Get protected in four steps</h2>
        <p className="text-sm text-muted">{done} of {steps.length} done</p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className={cx("flex flex-col rounded-xl border p-4",
            i === next ? "border-accent bg-accent-soft/50" : "border-border")}>
            <div className="flex items-center gap-2">
              <span className={cx("inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                s.done ? "bg-healthy-soft text-healthy" : "bg-surface-2 text-muted")}>
                {s.done ? <Check size={13} aria-label="done" /> : i + 1}
              </span>
              <h3 className={cx("text-sm font-semibold", s.done && "text-muted line-through decoration-border-strong")}>{s.title}</h3>
            </div>
            <p className="mt-1.5 flex-1 text-sm text-muted">{s.text}</p>
            {!s.done && !mine(s) && <p className="mt-3 text-xs text-subtle"><WhoCan ws={ws} perm={s.needs} does="set this up" /></p>}
            {!s.done && mine(s) && (
              <Link href={`/w/${ws}/${s.href}`}
                className={cx("mt-3 inline-flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors",
                  i === next ? "bg-accent text-accent-fg hover:bg-accent-hover" : "border border-border hover:bg-surface-2")}>
                {s.cta} <ArrowRight size={13} aria-hidden />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
