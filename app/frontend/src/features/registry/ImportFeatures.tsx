"use client";

import { useMemo, useState } from "react";
import { Check, ClipboardPaste, Eye, Flag, Upload } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { SearchBox } from "@/components/ui/filters";
import { Dialog, Select, Textarea } from "@/components/ui/forms";
import { LineTabs } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { cx } from "@/lib/cx";
import { ApiError, api } from "@/services/api";
import type { CatalogPreview, Feature, FeatureImportResult, FlagsmithCatalog, ImportRow } from "@/types/api";

// Import features from where an org already keeps them:
// 1. Flagsmith: every flag not yet linked to a feature, one click each.
// 2. Service catalog: Backstage catalog-info.yaml (Port, OpsLevel and Cortex export the same
//    shape). Component -> feature, Resource/API -> service, dependsOn -> the dependency map,
//    tier label -> criticality, flagsmith.com/flag annotation -> the linked flag.
// 3. Spreadsheet or CMDB: CSV or JSON rows.

type Tab = "flags" | "catalog" | "sheet";
const CRITS = ["critical", "high", "medium", "low"];
const SHEET = "key,name,criticality,owner_team,flag,depends_on,hour_cost\ncheckout,Checkout,critical,payments,checkout_enabled,stripe;orders-db,12000\nsearch,Search,high,discovery,,elastic,";
const YAML = `apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: checkout
  title: Checkout
  labels: { tier: "1" }
  annotations: { flagsmith.com/flag: checkout_enabled }
spec:
  type: website
  lifecycle: production
  owner: group:default/payments
  dependsOn: [resource:default/stripe, resource:default/orders-db]
---
apiVersion: backstage.io/v1alpha1
kind: Resource
metadata: { name: orders-db, title: Orders database }
spec: { type: database, owner: group:default/payments }`;

function parseSheet(text: string): ImportRow[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith("[")) { try { return JSON.parse(t); } catch { return []; } }
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0]!.toLowerCase().includes("key") ? lines.shift()!.split(",").map((h) => h.trim().toLowerCase()) : ["key", "name", "criticality"];
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i] ?? `c${i}`, v.trim()])) as ImportRow);
}

const human = (flag: string) => flag.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function summary(r: FeatureImportResult): string {
  const parts = [`Created ${r.created.length} feature${r.created.length === 1 ? "" : "s"}`];
  if (r.services?.length) parts.push(`${r.services.length} service${r.services.length === 1 ? "" : "s"}`);
  if (r.skipped.length) parts.push(`skipped ${r.skipped.length} (${r.skipped.slice(0, 2).map((s) => `${s.key}: ${s.why}`).join("; ")})`);
  if (r.unmapped.length) parts.push(`${r.unmapped.length} dependenc${r.unmapped.length === 1 ? "y" : "ies"} not in Services yet: ${[...new Set(r.unmapped.map((u) => u.service))].slice(0, 3).join(", ")}`);
  return parts.join(", ") + ".";
}

export function ImportFeatures({ ws, features, catalog, onClose, onDone }: {
  ws: string; features: Feature[]; catalog: FlagsmithCatalog | null; onClose: () => void; onDone: () => void;
}) {
  const [tab, setTab] = useState<Tab>("flags");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [crit, setCrit] = useState("high");
  const [yaml, setYaml] = useState("");
  const [preview, setPreview] = useState<CatalogPreview | null>(null);
  const [sheet, setSheet] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rows = useMemo(() => parseSheet(sheet), [sheet]);

  const linked = new Set(features.map((f) => f.flagsmith_feature_name).filter(Boolean));
  const keys = new Set(features.map((f) => f.key));
  const flags = (catalog?.projects ?? []).flatMap((p) => p.flags.map((f) => ({ ...f, project: p })))
    .filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function run(fn: () => Promise<string>) {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); onDone(); }
    catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Could not import." }); }
    finally { setBusy(false); }
  }
  const importFlags = () => run(async () => {
    const chosen = flags.filter((f) => picked.has(`${f.project.id}:${f.name}`));
    const r = await api.importFeatures(ws, chosen.map((f) => ({ key: f.name.toLowerCase(), name: human(f.name), flag: f.name, project_id: f.project.id, criticality: crit })));
    setPicked(new Set());
    return summary(r);
  });
  const look = () => run(async () => {
    const p = await api.previewBackstage(ws, yaml); setPreview(p);
    return `Found ${p.features.length} feature${p.features.length === 1 ? "" : "s"} and ${p.services.length} service${p.services.length === 1 ? "" : "s"}${p.ignored ? `; ${p.ignored} other entities ignored` : ""}.`;
  });
  const importCatalog = () => run(async () => { const r = await api.importBackstage(ws, yaml); setPreview(null); setYaml(""); return summary(r); });
  const importSheet = () => run(async () => { const r = await api.importFeatures(ws, rows); setSheet(""); return summary(r); });

  return (
    <Dialog open onClose={onClose} title="Import features" wide
      footer={<div className="flex w-full flex-wrap items-center gap-2">
        {msg && <span role="status" className={cx("mr-auto text-sm", msg.ok ? "text-healthy" : "text-unavailable")}>{msg.text}</span>}
        <Button className="ml-auto" onClick={onClose}>Done</Button>
        {tab === "flags" && <Button variant="primary" disabled={!picked.size || busy} onClick={importFlags}><Flag size={15} aria-hidden /> Import {picked.size || ""} {picked.size === 1 ? "flag" : "flags"}</Button>}
        {tab === "catalog" && !preview && <Button variant="primary" disabled={!yaml.trim() || busy} onClick={look}><Eye size={15} aria-hidden /> Preview</Button>}
        {tab === "catalog" && preview && <Button variant="primary" disabled={busy || !(preview.features.length + preview.services.length)} onClick={importCatalog}><Upload size={15} aria-hidden /> Import all</Button>}
        {tab === "sheet" && <Button variant="primary" disabled={!rows.length || busy} onClick={importSheet}><ClipboardPaste size={15} aria-hidden /> Import {rows.length || ""} rows</Button>}
      </div>}>
      <LineTabs label="Import from" value={tab} onChange={(t) => { setTab(t); setMsg(null); }} className="-mt-2 mb-4"
        tabs={[{ id: "flags", label: "Flagsmith flags" }, { id: "catalog", label: "Service catalog" }, { id: "sheet", label: "Spreadsheet" }]} />

      {tab === "flags" && (
        <div className="space-y-3">
          {!catalog?.configured ? <p className="rounded-lg bg-surface-2 p-3 text-sm text-muted">Connect Flagsmith in Settings to list its flags here.</p> : (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="min-w-48 flex-1"><SearchBox value={q} onChange={setQ} placeholder="Search flags" /></div>
                <Select aria-label="Criticality for new features" value={crit} onChange={(e) => setCrit(e.target.value)} className="w-36!">
                  {CRITS.map((c) => <option key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</option>)}
                </Select>
              </div>
              <ul className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                {flags.map((f) => {
                  const id = `${f.project.id}:${f.name}`;
                  const done = linked.has(f.name) || keys.has(f.name.toLowerCase());
                  const on = picked.has(id);
                  return (
                    <li key={id}>
                      <button type="button" disabled={done} aria-pressed={on} onClick={() => toggle(id)}
                        className={cx("flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left",
                          done ? "cursor-default border-border opacity-60" : on ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}>
                        <BrandTile size="sm" logo="flagsmith" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-sm">{f.name}</span>
                          <span className="block truncate text-xs text-subtle">{done ? "Already a feature" : f.project.name}</span>
                        </span>
                        {(on || done) && <Check size={15} className={done ? "text-subtle" : "text-accent"} aria-hidden />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {flags.length === 0 && <p className="text-sm text-muted">No flags found.</p>}
            </>
          )}
        </div>
      )}

      {tab === "catalog" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
            {["backstage", "opslevel"].map((l) => <BrandTile key={l} size="xs" logo={l} />)}
            <BrandTile size="xs" name="Port" /><BrandTile size="xs" name="Cortex" />
            <span>Paste <code className="font-mono">catalog-info.yaml</code></span>
            <button type="button" className="ml-auto font-medium text-accent hover:underline" onClick={() => { setYaml(YAML); setPreview(null); }}>Example</button>
          </div>
          <Textarea aria-label="Catalog YAML" rows={9} value={yaml} onChange={(e) => { setYaml(e.target.value); setPreview(null); }} placeholder={YAML} className="font-mono text-xs" />
          {preview && (
            <div className="grid gap-3 sm:grid-cols-2">
              {([["Features", preview.features], ["Services", preview.services]] as const).map(([label, list]) => (
                <div key={label} className="rounded-xl border border-border p-3">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-subtle">{label} <span className="tnum">{list.length}</span></h4>
                  <ul className="space-y-1 text-sm">
                    {list.slice(0, 8).map((r) => (
                      <li key={r.key} className="flex items-center gap-2"><BrandTile size="xs" name={r.name ?? r.key ?? ""} /><span className="truncate">{r.name}</span><span className="ml-auto text-xs text-subtle">{r.criticality}</span></li>
                    ))}
                    {list.length > 8 && <li className="text-xs text-subtle">+{list.length - 8} more</li>}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "sheet" && (
        <div className="space-y-3">
          <Textarea aria-label="CSV or JSON rows" rows={8} value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder={SHEET} className="font-mono text-xs" />
          <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => setSheet(SHEET)}>Example</button>
            <span>key, name, criticality, owner_team, flag, depends_on (a;b), hour_cost</span>
          </div>
          {rows.length > 0 && <p className="text-sm">{rows.length} ready: {rows.slice(0, 4).map((r) => r.name || r.key).join(", ")}{rows.length > 4 ? "…" : ""}</p>}
        </div>
      )}
    </Dialog>
  );
}
