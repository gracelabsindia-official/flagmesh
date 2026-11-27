"use client";

import { useId, useState } from "react";
import { Ban, CircleAlert, Flag, LifeBuoy, RotateCcw, Server } from "lucide-react";

import { cx } from "@/lib/cx";
import { formatState } from "@/lib/format";
import { logoForResource } from "@/lib/logos";
import { BrandTile } from "@/components/ui/BrandTile";
import type { ActionItem, Feature, FeatureStateSnapshot } from "@/types/api";

/** What a change does to one feature, read from its Flagsmith before/target states only. */
export function outcomeOf(prior: FeatureStateSnapshot | null, target: FeatureStateSnapshot): "off" | "backup" | "on" {
  if (target.enabled === false) return "off";
  if (target.set_value || (prior && JSON.stringify(prior.value) !== JSON.stringify(target.value))) return "backup";
  return "on";
}

const AFTER = {
  off: { label: "Off on purpose", icon: Ban, tone: "text-degraded", ring: "border-degraded/60 bg-degraded/10" },
  backup: { label: "On its backup", icon: LifeBuoy, tone: "text-healthy", ring: "border-healthy/60 bg-healthy/10" },
  on: { label: "Turned on", icon: LifeBuoy, tone: "text-healthy", ring: "border-healthy/60 bg-healthy/10" },
} as const;
const RESTORED = { label: "Back to normal", icon: RotateCcw, tone: "text-healthy", ring: "border-healthy/60 bg-healthy/10" };
const ON_BACKUP = { label: "On its backup", icon: LifeBuoy, tone: "text-degraded", ring: "border-degraded/50 bg-surface" };
const AT_RISK = { label: "At risk", icon: CircleAlert, tone: "text-unavailable", ring: "border-unavailable/40 bg-surface" };

/**
 * Before/after preview for an approval: the failed services, the features that depend on them
 * and the Flagsmith flags in the request. Drag the slider: "before" shows every feature at risk
 * (its state is unknown while the service is down, never shown as fine); "after" shows what the
 * approved change sets, flag by flag. Analysis only; nothing changes until someone approves.
 */
export function ChangePreview({ services, items, features, recovery = false }: {
  services: string[]; items: ActionItem[]; features: Feature[] | null; recovery?: boolean;
}) {
  const [pos, setPos] = useState(0);
  const id = useId();
  const after = pos >= 50;
  const nameFor = (i: ActionItem) => features?.find((f) => f.id === i.feature_id)?.name ?? i.flagsmith_feature_name;

  return (
    <section aria-labelledby={`${id}-t`} className="rounded-2xl border border-border bg-surface-2/40 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-t`} className="text-sm font-semibold">Preview the change</h3>
        <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium", after ? "bg-healthy/15 text-healthy" : "bg-unavailable/15 text-unavailable")}>
          {after ? "After approval" : "Right now"}
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,1.1fr)] gap-x-3 text-[11px] font-medium uppercase tracking-wide text-subtle">
        <span>Service</span><span>Feature</span><span>Flagsmith flag</span>
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,1.1fr)] gap-x-3 gap-y-2">
        <div className="flex flex-col justify-center gap-2" style={{ gridColumn: 1, gridRow: `1 / span ${Math.max(items.length, 1)}` }}>
          {services.map((s) => (
            <div key={s} className={cx("flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2", recovery ? "border-healthy/50 bg-healthy/10" : "border-unavailable/50 bg-unavailable/10")}>
              <BrandTile size="sm" logo={logoForResource(s)} icon={logoForResource(s) ? undefined : Server} />
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs">{s}</span>
                <span className={cx("text-[11px]", recovery ? "text-healthy" : "text-unavailable")}>{recovery ? "Healthy again" : "Failing"}</span>
              </span>
            </div>
          ))}
        </div>
        {items.map((i) => {
          const o = recovery ? RESTORED : AFTER[outcomeOf(i.prior_state, i.target_state)];
          const before = recovery ? ON_BACKUP : AT_RISK;
          const Icon = after ? o.icon : before.icon;
          return (
            <div key={i.id} className="contents">
              <div className={cx("relative flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors duration-300",
                after ? o.ring : before.ring)}>
                <span aria-hidden className={cx("absolute -left-3 top-1/2 h-0.5 w-3 transition-colors duration-300", after || recovery ? "bg-border-strong" : "bg-unavailable")} />
                <Icon size={15} aria-hidden className={cx("shrink-0", after ? o.tone : before.tone)} />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium">{nameFor(i)}</span>
                  <span className={cx("text-[11px]", after ? o.tone : before.tone)}>{after ? o.label : before.label}</span>
                </span>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-surface px-2.5 py-2">
                <Flag size={14} aria-hidden className="shrink-0 text-accent" />
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[11px]">{i.flagsmith_feature_name}</span>
                  <span className="block truncate font-mono text-[11px] text-muted">{formatState(after ? i.target_state : i.prior_state)}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <label className="mt-4 block">
        <span className="sr-only">Slide from before to after</span>
        <input type="range" min={0} max={100} step={1} value={pos} onChange={(e) => setPos(Number(e.target.value))}
          aria-valuetext={after ? "After approval" : "Right now"} className="w-full accent-[var(--accent)]" />
      </label>
      <div className="flex justify-between text-xs text-subtle"><span>Right now</span><span>After approval</span></div>

      <ul className="mt-3 space-y-1 text-xs text-muted" aria-live="polite">
        {items.map((i) => <li key={i.id}><span className="font-medium text-fg">{nameFor(i)}:</span> {after ? i.expected_behavior : recovery ? "running on its backup since the incident." : `depends on ${services.join(", ") || "a failing service"}; unknown while it is down.`}</li>)}
      </ul>
      <p className="mt-2 text-[11px] text-subtle">Preview from the request&apos;s recorded before and target states. Nothing changes until someone other than the requester approves.</p>
    </section>
  );
}
