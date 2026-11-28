"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Boxes, HelpCircle, Network, Plug, Plus, ShieldAlert } from "lucide-react";

import { Badge, CriticalityBadge, HealthBadge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { SearchBox } from "@/components/ui/filters";
import { Select } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { Button, Mono, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import { logoForResource } from "@/lib/logos";
import { api, ApiError } from "@/services/api";
import type { Health, Resource } from "@/types/api";

import { AskDialog, type AskPreset } from "../requests/AskDialog";
import { BudgetDialog, BudgetLog } from "./Budget";
import { CostField, ServiceSpend, usd } from "./Money";
import { AskedFor, openFor, RequestBackup, RequestResource, WaitingBanner } from "./Nudge";
import { ConnectStack } from "./ConnectStack";
import { featuresUsing } from "./dependents";
import { AddServiceDialog, KIND_LABEL } from "./QuickDialogs";

const REPORTABLE: Health[] = ["healthy", "degraded", "unavailable"];
const BAR: Record<string, string> = { healthy: "bg-healthy", degraded: "bg-degraded", unavailable: "bg-unavailable", compromised: "bg-compromised" };
type View = "all" | "trouble" | "exposed" | "unknown";

function ServiceTile({ r, used, exposed, slots, asked, onOpen }: { r: Resource; used: number; exposed: number; slots?: string[]; asked: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="relative flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-border bg-surface p-4 text-left shadow-1 transition hover:-translate-y-0.5 hover:border-border-strong">
      <span aria-hidden className={cx("absolute inset-x-0 top-0 h-1", BAR[r.health ?? ""] ?? "bg-unknown/60")} />
      <span className="flex items-center gap-3">
        <BrandTile size="md" logo={logoForResource(r.key, r.name)} name={r.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{r.name}</span>
          <span className="block truncate text-xs text-subtle">{KIND_LABEL[r.kind] ?? r.kind}{r.owner_team ? ` · ${r.owner_team}` : ""}</span>
        </span>
        {r.monthly_cost != null && <span className="tnum shrink-0 text-sm font-semibold" title="Monthly cost">{usd(r.monthly_cost)}<span className="text-xs font-normal text-subtle">/mo</span></span>}
      </span>
      <span className="flex flex-wrap items-center gap-1.5"><HealthBadge health={r.health} /><CriticalityBadge value={r.criticality} />{asked && <Badge tone="accent">Requested</Badge>}</span>
      {slots && (
        <span className="flex h-3 gap-px" role="img" aria-label="Health over the last 24 hours; grey means no evidence">
          {slots.map((h, i) => <span key={i} className={cx("min-w-0 flex-1 rounded-[1px]", BAR[h] ?? "bg-unknown/30")} />)}
        </span>
      )}
      <span className="text-xs text-muted">
        {used ? `Used by ${used} feature${used === 1 ? "" : "s"}` : "No features declared"}
        {exposed ? <span className="text-degraded"> · {exposed} without a backup</span> : null}
        {r.health_observed_at ? ` · ${relTime(r.health_observed_at)}` : ""}
      </span>
    </button>
  );
}

export function ServicesPage({ ws }: { ws: string }) {
  const data = useApi(async () => {
    const [resources, graph, me, fallbacks] = await Promise.all([api.resources(ws), api.graph(ws), api.me(ws), api.fallbacks(ws)]);
    return { resources, graph, me, fallbacks };
  }, [ws], { pollMs: 30000 });
  const uptime = useApi(() => api.uptime(ws), [ws], { pollMs: 60000 });
  const [adding, setAdding] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [preset, setPreset] = useState<AskPreset | null>(null);
  const reqs = useApi(() => api.teamRequests(ws, "open"), [ws], { pollMs: 30000 });
  const perms = data.data?.me.permissions ?? [];
  const [budgetTick, setBudgetTick] = useState(0);
  const [budgetFor, setBudgetFor] = useState<string | null>(null);
  const d0 = data.data;
  const exposedOf = (id: string) => d0 ? featuresUsing(d0.graph, id).filter((f) => !d0.fallbacks.some((b) => b.feature_id === f.node.id)).length : 0;
  const views: { id: View; label: string; test: (r: Resource) => boolean }[] = [
    { id: "all", label: "All", test: () => true },
    { id: "trouble", label: "In trouble", test: (r) => ["degraded", "unavailable", "compromised"].includes(r.health) },
    { id: "exposed", label: "Features exposed", test: (r) => exposedOf(r.id) > 0 },
    { id: "unknown", label: "No evidence", test: (r) => r.health === "unknown" },
  ];
  const test = views.find((v) => v.id === view)!.test;
  const resources = (d0?.resources ?? []).filter((r) => test(r) && [r.name, r.key, r.owner_team ?? ""].some((x) => x.toLowerCase().includes(q.toLowerCase())));
  const pager = usePager(resources, 12);

  async function report(key: string, health: Health) {
    setError(null);
    try { await api.setHealth(ws, key, health); data.reload(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not update the status."); }
  }

  return (
    <div>
      <PageHeader title="Services"
        help="Everything your features rely on: your services, vendors, AI providers and databases. With no evidence, health stays unknown, never assumed healthy. The thin bar on each card is its last 24 hours."
        actions={<>
          {!perms.includes("registry.write") && <Button onClick={() => setAsking("")}><HelpCircle size={15} aria-hidden /> Ask</Button>}
          {!perms.includes("registry.write") && <Button onClick={() => setPreset({ kind: "dependency", about: "service", topic: "unknown_service" })}><Plus size={15} aria-hidden /> Request a service</Button>}
          <Link href={`/w/${ws}/graph`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-sm font-medium hover:bg-surface-2"><Network size={15} aria-hidden /> Map</Link>
          {perms.includes("registry.write") && <Button onClick={() => setAdding(true)}><Plus size={15} aria-hidden /> Add one</Button>}
          {perms.includes("registry.write") && <Button variant="primary" onClick={() => setConnecting(true)}><Plug size={15} aria-hidden /> Connect your stack</Button>}
        </>} />
      <AsyncBlock state={data} isEmpty={(d) => d.resources.length === 0}
        empty={<EmptyState title="No services yet"
          action={perms.includes("registry.write") ? <Button variant="primary" onClick={() => setConnecting(true)}><Plug size={15} aria-hidden /> Connect your stack</Button> : undefined}>
          Add the vendors and services your features need, like a payment provider or an AI API.
        </EmptyState>}>
        {(d) => {
          const open = d.resources.find((r) => r.id === openId);
          const using = open ? featuresUsing(d.graph, open.id) : [];
          return (
            <>
              {perms.includes("registry.write") && <WaitingBanner ws={ws} reqs={reqs.data} kinds={["backup", "dependency"]} type="service" />}
              {(perms.includes("cost.write") || d.resources.some((r) => r.monthly_cost != null)) && <ServiceSpend resources={d.resources} usedBy={(id) => featuresUsing(d.graph, id).length} />}
              <BudgetLog ws={ws} resources={d.resources} canDecide={perms.includes("budget.decide")} reloadKey={budgetTick} onChanged={data.reload} />
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {views.map((v) => (
                  <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}
                    className={cx("h-8 rounded-full border px-3 text-xs font-medium", view === v.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:bg-surface-2")}>
                    {v.label} <span className="tnum text-subtle">{d.resources.filter(v.test).length}</span>
                  </button>
                ))}
                <SearchBox value={q} onChange={setQ} placeholder="Search services" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {pager.slice.map((r) => <ServiceTile key={r.id} r={r} used={featuresUsing(d.graph, r.id).length} exposed={exposedOf(r.id)}
                  slots={uptime.data?.services.find((u) => u.key === r.key)?.slots} asked={openFor(reqs.data, "service", r.key).length > 0} onOpen={() => { setError(null); setOpenId(r.id); }} />)}
              </div>
              {resources.length === 0 && <p className="py-8 text-center text-sm text-muted">No services match these filters.</p>}
              <Pager {...pager} noun="services" />
              <Drawer open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.name ?? ""}
                subtitle={open ? <Mono className="text-subtle">{open.key}</Mono> : undefined}
                icon={open ? <BrandTile size="sm" logo={logoForResource(open.key, open.name)} name={open.name} icon={Boxes} /> : undefined}
                footer={open ? (
                  <div className="flex w-full flex-wrap justify-end gap-2">
                    <Button onClick={() => setAsking(open.key)}><HelpCircle size={14} aria-hidden /> Ask</Button>
                    {perms.includes("registry.write") ? <RequestResource type="service" k={open.key} onAsk={setPreset} />
                      : <RequestBackup type="service" k={open.key} reqs={reqs.data} onAsk={setPreset} kind={exposedOf(open.id) ? "backup" : "dependency"} />}
                    <Link href={`/w/${ws}/blast-radius?resource=${encodeURIComponent(open.key)}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg">What if it fails? <ArrowRight size={14} aria-hidden /></Link>
                  </div>
                ) : undefined}>
                {open && (
                  <div className="space-y-5">
                    {perms.includes("registry.write") && <AskedFor ws={ws} type="service" k={open.key} reqs={reqs.data} />}
                    <section>
                      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Health</h3>
                      <div className="flex flex-wrap items-center gap-2"><HealthBadge health={open.health} /><CriticalityBadge value={open.criticality} /></div>
                      <p className="mt-1.5 text-xs text-muted">{open.health_observed_at ? `Last evidence ${relTime(open.health_observed_at)} from ${open.health_source}.` : "No evidence yet, so it is unknown. Connect a tool in Settings to receive alerts for it."}</p>
                    </section>
                    <section>
                      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Features that break if it fails</h3>
                      {using.length ? (
                        <ul className="flex flex-wrap gap-1.5">{using.map((f) => {
                          const safe = d.fallbacks.some((b) => b.feature_id === f.node.id);
                          return (
                            <li key={f.node.id} className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs", safe ? "bg-surface-2" : "bg-degraded-soft text-degraded")}>
                              {!safe && <ShieldAlert size={11} aria-hidden />}{f.node.name}{f.via && <span className="text-subtle"> · via {f.via}</span>}{!safe && <span className="sr-only"> (no backup)</span>}
                            </li>
                          );
                        })}</ul>
                      ) : <p className="text-xs text-muted">Nothing declared yet. Declaring it is how FlagMesh knows what breaks.</p>}
                    </section>
                    <section className="grid gap-3 sm:grid-cols-2">
                      <CostField key={open.id} label="Costs" unit="/ month" value={open.monthly_cost} canEdit={perms.includes("cost.write")}
                        onSave={async (v) => { await api.setServiceCost(ws, open.key, v); data.reload(); }} />
                      {perms.includes("budget.decide") && <div><div className="text-xs text-subtle">Budget</div><Button className="mt-1 h-8" onClick={() => setBudgetFor(open.key)}>Add or cut</Button></div>}
                      <div><div className="text-xs text-subtle">Features at stake</div><div className="mt-0.5 tnum">{using.length}{exposedOf(open.id) ? <span className="text-degraded"> · {exposedOf(open.id)} no backup</span> : null}</div></div>
                      <div><div className="text-xs text-subtle">Type</div><div className="mt-0.5">{KIND_LABEL[open.kind] ?? open.kind}</div></div>
                      <div><div className="text-xs text-subtle">Owner</div><div className="mt-0.5">{open.owner_team ?? "Not set"}</div></div>
                    </section>
                    {perms.includes("incident.manage") && (
                      <section>
                        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Report status by hand</h3>
                        <Select aria-label={`Report status of ${open.name}`} value="" className="w-48" onChange={(e) => e.target.value && report(open.key, e.target.value as Health)}>
                          <option value="">Choose…</option>
                          {REPORTABLE.map((h) => <option key={h} value={h}>{h}</option>)}
                        </Select>
                        <p className="mt-1.5 text-xs text-subtle">Recorded in the activity log with your name.</p>
                        {error && <p role="alert" className="mt-2 text-sm text-unavailable">{error}</p>}
                      </section>
                    )}
                  </div>
                )}
              </Drawer>
              {budgetFor && <BudgetDialog ws={ws} open onClose={() => setBudgetFor(null)} initialKey={budgetFor} resources={d.resources}
                onDone={() => { data.reload(); setBudgetTick((t) => t + 1); }} />}
            </>
          );
        }}
      </AsyncBlock>
      <AskDialog ws={ws} open={asking !== null} onClose={() => setAsking(null)} onDone={() => setAsking(null)}
        preset={{ kind: "question", about: "service", key: asking || undefined }} />
      <AskDialog ws={ws} open={preset !== null} onClose={() => setPreset(null)} onDone={() => { setPreset(null); reqs.reload(); }} preset={preset ?? undefined} />
      {adding && <AddServiceDialog ws={ws} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); data.reload(); }} />}
      {connecting && <ConnectStack ws={ws} open onClose={() => setConnecting(false)} onDone={data.reload} />}
    </div>
  );
}
