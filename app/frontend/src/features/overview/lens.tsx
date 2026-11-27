"use client";

import { Briefcase, Radio, type LucideIcon } from "lucide-react";

import { homeViews } from "@/features/governance/roles";
import { cx } from "@/lib/cx";

export type Lens = "leadership" | "oncall";
export const LENSES: { id: Lens; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "leadership", label: "Leadership", icon: Briefcase, hint: "Risk, speed and cost in one screen" },
  { id: "oncall", label: "On-call", icon: Radio, hint: "What to act on right now" },
];

/** The views a role gets, first one first: admins both, responders and engineers On-call,
 * viewers (leadership and stakeholders) Leadership. See features/governance/roles.ts. */
export function lensesFor(role: string | undefined): Lens[] {
  return homeViews(role);
}

export function LensSwitch({ value, onChange }: { value: Lens; onChange: (l: Lens) => void }) {
  return (
    <div role="radiogroup" aria-label="View" className="inline-grid grid-cols-2 gap-1 rounded-xl bg-white/10 p-1">
      {LENSES.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={value === l.id} title={l.hint} onClick={() => onChange(l.id)}
          className={cx("inline-flex h-7 items-center justify-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
            value === l.id ? "bg-white font-semibold text-hero" : "text-hero-muted hover:text-hero-fg")}>
          <l.icon size={14} aria-hidden /><span className="truncate">{l.label}</span>
        </button>
      ))}
    </div>
  );
}

/** For roles with one view: names it, without offering a switch. */
export function LensLabel({ value }: { value: Lens }) {
  const l = LENSES.find((x) => x.id === value)!;
  return (
    <span title={l.hint} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-sm font-medium text-hero-fg">
      <l.icon size={14} aria-hidden />{l.label} view
    </span>
  );
}
