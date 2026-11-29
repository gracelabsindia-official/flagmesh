"use client";

import { useState } from "react";
import { Minus, Plus, Wallet } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Dialog, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { logoForResource } from "@/lib/logos";
import { relTime } from "@/lib/format";
import { api, ApiError } from "@/services/api";
import type { Resource } from "@/types/api";

import { usd } from "./Money";

// Leadership decides budgets: add to or cut what a service may spend a month. The decision
// changes the service's monthly cost, can answer an engineer's budget request, and goes to the
// activity log with the reason. Roles without budget.decide see the decisions, not the buttons.

export function BudgetDialog({ ws, open, onClose, onDone, resources, initialKey, requestId, title }: {
  ws: string; open: boolean; onClose: () => void; onDone: () => void; resources: Pick<Resource, "key" | "name" | "monthly_cost">[];
  initialKey?: string | null; requestId?: string; title?: string;
}) {
  const [key, setKey] = useState(initialKey ?? resources[0]?.key ?? "");
  const [change, setChange] = useState<"add" | "cut">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = resources.find((x) => x.key === key);
  const n = Number(amount.replace(/[$,\s]/g, ""));
  const valid = Number.isFinite(n) && n > 0 && reason.trim().length >= 3 && Boolean(r);
  const before = r?.monthly_cost ?? 0;
  const after = valid ? (change === "add" ? before + n : before - n) : null;
  async function save() {
    if (!valid) return;
    setBusy(true); setError(null);
    try {
      await api.decideBudget(ws, key, { change, amount: Math.round(n), reason: reason.trim(), ...(requestId ? { request_id: requestId } : {}) });
      setAmount(""); setReason(""); onDone(); onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save the decision."); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title={title ?? "Decide a budget"}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid || busy} onClick={save}>{busy ? "Saving…" : change === "add" ? "Add budget" : "Cut budget"}</Button></>}>
      <div className="space-y-4">
        <Field label="Service" htmlFor="bd-key">
          <Select id="bd-key" value={key} onChange={(e) => setKey(e.target.value)} disabled={Boolean(initialKey && requestId)}>
            {resources.map((x) => <option key={x.key} value={x.key}>{x.name}{x.monthly_cost != null ? ` (${usd(x.monthly_cost)} / month)` : " (not priced)"}</option>)}
          </Select>
        </Field>
        <div role="radiogroup" aria-label="Add or cut" className="grid grid-cols-2 gap-2">
          {(["add", "cut"] as const).map((c) => (
            <button key={c} type="button" role="radio" aria-checked={change === c} onClick={() => setChange(c)}
              className={cx("inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium",
                change === c ? (c === "add" ? "border-healthy bg-healthy-soft text-healthy" : "border-degraded bg-degraded-soft text-degraded") : "border-border-strong bg-surface hover:bg-surface-2")}>
              {c === "add" ? <Plus size={15} aria-hidden /> : <Minus size={15} aria-hidden />}{c === "add" ? "Add" : "Cut"}
            </button>
          ))}
        </div>
        <Field label="Amount a month (USD)" htmlFor="bd-amount">
          <Input id="bd-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1500" />
        </Field>
        <Field label="Why" htmlFor="bd-reason" hint="Kept in the activity log with your name.">
          <Textarea id="bd-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Second AI provider so summaries survive an outage" />
        </Field>
        {r && (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
            {r.name}: <span className="tnum">{usd(before) ?? "$0"}</span> a month
            {after != null && <> → <span className={cx("tnum font-semibold", after < 0 ? "text-unavailable" : change === "add" ? "text-healthy" : "text-degraded")}>{usd(Math.max(after, 0)) ?? "$0"}</span></>}
            {after != null && after < 0 && <span className="block text-xs text-unavailable">That cuts more than it costs.</span>}
          </p>
        )}
        {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
      </div>
    </Dialog>
  );
}

/** The latest budget decisions, newest first. Everyone can read them; leadership makes them. */
export function BudgetLog({ ws, resources, canDecide, reloadKey, onChanged }: {
  ws: string; resources: Resource[]; canDecide: boolean; reloadKey: number; onChanged: () => void;
}) {
  const log = useApi(() => api.budgetDecisions(ws), [ws, reloadKey]);
  const [deciding, setDeciding] = useState(false);
  const rows = (log.data ?? []).slice(0, 4);
  if (!canDecide && rows.length === 0) return null;
  return (
    <div className="mb-4 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
      <div className="mb-2 flex items-center gap-2">
        <Wallet size={15} className="text-accent" aria-hidden />
        <span className="flex-1 text-sm font-semibold">Budget decisions</span>
        {canDecide && <Button className="h-8" onClick={() => setDeciding(true)}><Plus size={14} aria-hidden /> Add or cut</Button>}
      </div>
      {rows.length ? (
        <ul className="divide-y divide-border">
          {rows.map((d, i) => (
            <li key={`${d.key}-${d.at ?? i}`} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
              <BrandTile size="xs" logo={logoForResource(d.key, d.name)} name={d.name} />
              <span className="font-medium">{d.name}</span>
              <span className={cx("tnum font-semibold", d.change === "add" ? "text-healthy" : "text-degraded")}>{d.change === "add" ? "+" : "−"}{usd(d.amount)}/mo</span>
              <span className="min-w-0 flex-1 truncate text-muted">{d.reason}</span>
              {d.at && <span className="text-xs text-subtle">{relTime(d.at)}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted">No budget decisions yet. Add to a service that needs a backup, or cut spend no feature uses.</p>}
      {canDecide && <BudgetDialog ws={ws} open={deciding} onClose={() => setDeciding(false)} onDone={() => { log.reload(); onChanged(); }} resources={resources} />}
    </div>
  );
}
