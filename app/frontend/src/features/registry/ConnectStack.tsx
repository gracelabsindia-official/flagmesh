"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, ClipboardPaste, Plug, Radio } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { SearchBox } from "@/components/ui/filters";
import { Dialog, Select, Textarea } from "@/components/ui/forms";
import { LineTabs } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { vendorLogo } from "@/lib/logos";
import { ApiError, api } from "@/services/api";

// "Connect your stack": three ways an org brings what it already runs into FlagMesh.
// 1. Watched vendors: pick from ~60 vendors whose public status FlagMesh already reads; each one
//    becomes a service and the status watch opens an incident when that vendor posts one.
// 2. Import a list: paste CSV or JSON from a CMDB, Backstage or a spreadsheet.
// 3. Live alerts: links to the monitoring and data integrations (webhooks, DataHub, Airflow).

type Tab = "vendors" | "import" | "alerts";
const KIND_LABEL: Record<string, string> = { ai_provider: "AI", cloud_service: "Cloud", database: "Data", identity_provider: "Identity", infrastructure: "Dev & infra", vendor_api: "SaaS & APIs" };
const SAMPLE = "key,name,kind,criticality\nbilling-api,Billing API,service,critical\norders-db,Orders database,database,high";

function parse(text: string): Record<string, string>[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith("[")) { try { return JSON.parse(t); } catch { return []; } }
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0]!.toLowerCase().includes("key") ? lines.shift()!.split(",").map((h) => h.trim().toLowerCase()) : ["key", "name", "kind", "criticality"];
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i] ?? `c${i}`, v.trim()])));
}

export function ConnectStack({ ws, open, onClose, onDone }: { ws: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const [tab, setTab] = useState<Tab>("vendors");
  const cat = useApi(() => api.catalog(ws), [ws]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("all");
  const [crit, setCrit] = useState("high");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rows = useMemo(() => parse(text), [text]);
  const list = (cat.data ?? []).filter((c) => (group === "all" || c.kind === group) && (!q || c.name.toLowerCase().includes(q.toLowerCase())));

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function run(fn: () => Promise<string>) {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); onDone(); cat.reload(); }
    catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Could not import." }); }
    finally { setBusy(false); }
  }
  const addVendors = () => run(async () => {
    const r = await api.addFromCatalog(ws, [...picked], crit); setPicked(new Set());
    return `Added ${r.created.length} service${r.created.length === 1 ? "" : "s"}. FlagMesh now watches their status pages.`;
  });
  const importRows = () => run(async () => {
    const r = await api.importResources(ws, rows); setText("");
    return `Created ${r.created.length}${r.skipped.length ? `, skipped ${r.skipped.length} (${r.skipped.slice(0, 2).map((s) => `${s.key}: ${s.why}`).join("; ")})` : ""}.`;
  });

  return (
    <Dialog open={open} onClose={onClose} title="Connect your stack" wide
      footer={<div className="flex w-full flex-wrap items-center gap-2">
        {msg && <span role="status" className={cx("mr-auto text-sm", msg.ok ? "text-healthy" : "text-unavailable")}>{msg.text}</span>}
        <Button className="ml-auto" onClick={onClose}>Done</Button>
        {tab === "vendors" && <Button variant="primary" disabled={!picked.size || busy} onClick={addVendors}><Plug size={15} aria-hidden /> Add {picked.size || ""} {picked.size === 1 ? "service" : "services"}</Button>}
        {tab === "import" && <Button variant="primary" disabled={!rows.length || busy} onClick={importRows}><ClipboardPaste size={15} aria-hidden /> Import {rows.length || ""} rows</Button>}
      </div>}>
      <LineTabs label="How to connect" value={tab} onChange={setTab} className="-mt-2 mb-4"
        tabs={[{ id: "vendors", label: "Watched vendors" }, { id: "import", label: "Import a list" }, { id: "alerts", label: "Live alerts" }]} />
      {tab === "vendors" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="min-w-48 flex-1"><SearchBox value={q} onChange={setQ} placeholder="Search vendors" /></div>
            <Select aria-label="Type" value={group} onChange={(e) => setGroup(e.target.value)} className="w-40!">
              <option value="all">All types</option>
              {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select aria-label="Criticality for new services" value={crit} onChange={(e) => setCrit(e.target.value)} className="w-36!">
              {["critical", "high", "medium", "low"].map((c) => <option key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</option>)}
            </Select>
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {list.map((c) => {
              const on = picked.has(c.id);
              return (
                <li key={c.id}>
                  <button type="button" disabled={c.added} aria-pressed={on} onClick={() => toggle(c.id)}
                    className={cx("flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors",
                      c.added ? "cursor-default border-border opacity-60" : on ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}>
                    <BrandTile size="sm" logo={vendorLogo(c.id)} name={c.name} icon={Radio} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.name}</span>
                      <span className="block truncate text-xs text-subtle">{c.added ? "Already added" : KIND_LABEL[c.kind]}</span>
                    </span>
                    {(on || c.added) && <Check size={15} className={c.added ? "text-subtle" : "text-accent"} aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-subtle">Health starts unknown. When a picked vendor posts an incident on its status page, FlagMesh opens one here within minutes.</p>
        </div>
      )}
      {tab === "import" && (
        <div className="space-y-3">
          <Textarea aria-label="CSV or JSON rows" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} className="font-mono text-xs" />
          <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => setText(SAMPLE)}>Use the example</button>
            <span>CSV with a header row, or a JSON array. Columns: key, name, kind, criticality, owner_team. Works with exports from Backstage, a CMDB or a spreadsheet.</span>
          </div>
          {rows.length > 0 && <p className="text-sm">{rows.length} row{rows.length === 1 ? "" : "s"} ready: {rows.slice(0, 4).map((r) => r.name || r.key).join(", ")}{rows.length > 4 ? "…" : ""}</p>}
        </div>
      )}
      {tab === "alerts" && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {[["datadog", "Datadog"], ["grafana", "Grafana and Prometheus"], ["pagerduty", "PagerDuty"], ["opsgenie", "Opsgenie"], ["datahub", "DataHub"], ["airflow", "Airflow"]].map(([id, name]) => (
            <li key={id}>
              <Link href={`/w/${ws}/connections`} className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 hover:bg-surface-2">
                <BrandTile size="sm" logo={id} icon={Plug} /><span className="text-sm font-medium">{name}</span>
                <span className="ml-auto text-xs text-accent">Set up</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
