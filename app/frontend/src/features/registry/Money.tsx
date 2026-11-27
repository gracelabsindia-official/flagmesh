"use client";

import { useState } from "react";
import { Check, Pencil } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Input } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { cx } from "@/lib/cx";
import { logoForResource } from "@/lib/logos";
import { ApiError } from "@/services/api";
import type { Fallback, Feature, Resource } from "@/types/api";

// Money on Features and Services. Every number is what the team typed in (vendor bill, run
// cost, what an hour down costs). Nothing is estimated here: unset stays "not set".

export const usd = (v: number | null | undefined) => v == null ? null
  : v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e4 ? `$${Math.round(v / 1e3)}K` : `$${v.toLocaleString("en-US")}`;

/** "$2,400 / month" with an inline editor for roles that may set costs. */
export function CostField({ label, unit, value, canEdit, onSave }: {
  label: string; unit: string; value: number | null; canEdit: boolean; onSave: (v: number | null) => Promise<unknown>;
}) {
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null);
    const v = draft.trim() === "" ? null : Number(draft.replace(/[$,\s]/g, ""));
    if (v !== null && (!Number.isFinite(v) || v < 0)) { setErr("A whole amount, or empty to clear."); return; }
    try { await onSave(v === null ? null : Math.round(v)); setEdit(false); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); }
  }
  return (
    <div>
      <div className="text-xs text-subtle">{label}</div>
      {edit ? (
        <div className="mt-1 flex items-center gap-1.5">
          <span className="text-muted">$</span>
          <Input aria-label={label} inputMode="numeric" value={draft} autoFocus className="h-8 w-28"
            onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setEdit(false); }} />
          <span className="text-xs text-subtle">{unit}</span>
          <Button className="h-8 px-2" onClick={save} aria-label="Save"><Check size={14} aria-hidden /></Button>
        </div>
      ) : (
        <div className="mt-0.5 flex items-center gap-1.5">
          {value != null ? <span className="tnum font-semibold">{usd(value)}<span className="font-normal text-subtle"> {unit}</span></span> : <span className="text-unknown">Not set</span>}
          {canEdit && <button type="button" onClick={() => { setDraft(value?.toString() ?? ""); setEdit(true); }} className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={`Edit ${label.toLowerCase()}`}><Pencil size={12} aria-hidden /></button>}
        </div>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-unavailable">{err}</p>}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
      <div className="truncate text-xs text-subtle">{label}</div>
      <div className={cx("tnum mt-1 text-xl font-semibold", tone)}>{value}</div>
      {sub && <div className="truncate text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** Services: what the stack costs a month, and where the money goes. */
export function ServiceSpend({ resources, usedBy }: { resources: Resource[]; usedBy: (id: string) => number }) {
  const priced = resources.filter((r) => r.monthly_cost != null).sort((a, b) => b.monthly_cost! - a.monthly_cost!);
  const total = priced.reduce((s, r) => s + r.monthly_cost!, 0);
  const top = priced.slice(0, 5);
  const max = Math.max(1, ...top.map((r) => r.monthly_cost!));
  const noUse = priced.filter((r) => usedBy(r.id) === 0).reduce((s, r) => s + r.monthly_cost!, 0);
  return (
    <div className="mb-4 grid gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)]">
      <Tile label="Monthly spend" value={usd(total) ?? "$0"} sub={`${priced.length} of ${resources.length} priced`} />
      <Tile label="Per year" value={usd(total * 12) ?? "$0"} />
      <Tile label="No feature uses it" value={usd(noUse) ?? "$0"} sub="a month" tone={noUse ? "text-degraded" : undefined} />
      <div className="min-w-0 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
        <div className="mb-2 text-xs text-subtle">Top spend</div>
        {top.length ? (
          <ul className="space-y-1.5">
            {top.map((r) => (
              <li key={r.id} className="flex items-center gap-2 text-xs">
                <BrandTile size="xs" logo={logoForResource(r.key, r.name)} name={r.name} />
                <span className="w-24 shrink-0 truncate">{r.name}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="fm-grow block h-full rounded-full bg-accent" style={{ width: `${(r.monthly_cost! / max) * 100}%` }} /></span>
                <span className="tnum w-14 text-right">{usd(r.monthly_cost)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-unknown">No costs set yet.</p>}
      </div>
    </div>
  );
}

/** Features: what an hour down costs, and how much of that has no backup. */
export function FeatureExposure({ features, fallbacks }: { features: Feature[]; fallbacks: Fallback[] }) {
  const priced = features.filter((f) => f.hour_cost != null);
  const covered = (f: Feature) => fallbacks.some((b) => b.feature_id === f.id);
  const total = priced.reduce((s, f) => s + f.hour_cost!, 0);
  const bare = priced.filter((f) => !covered(f)).reduce((s, f) => s + f.hour_cost!, 0);
  const pct = total ? Math.round(((total - bare) / total) * 100) : null;
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="An hour down, all features" value={usd(total) ?? "$0"} sub={`${priced.length} of ${features.length} priced`} />
      <Tile label="Of that, no backup" value={usd(bare) ?? "$0"} sub="per hour" tone={bare ? "text-unavailable" : "text-healthy"} />
      <Tile label="Protected" value={pct == null ? "–" : `${pct}%`} sub="of hourly value" tone={pct != null && pct >= 80 ? "text-healthy" : "text-degraded"} />
      <Tile label="A day down, no backup" value={usd(bare * 24) ?? "$0"} tone={bare ? "text-unavailable" : undefined} />
    </div>
  );
}
