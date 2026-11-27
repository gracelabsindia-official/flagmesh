"use client";

import { Building2, ChevronRight, FileBarChart, FileText, Globe2, Link2, Lock, ScrollText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SearchBox } from "@/components/ui/filters";
import { Select } from "@/components/ui/forms";
import { LineTabs } from "@/components/ui/LineTabs";
import { Button, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import { ApiError, api } from "@/services/api";
import type { ReportsState, ReportTemplate } from "@/types/api";

import { AlertsPanel } from "./AlertsPanel";

const ICON: Record<ReportTemplate, typeof FileText> = { exec_brief: Building2, post_incident: ScrollText, monthly: FileBarChart, vendor_risk: Globe2 };
const SHORT: Record<ReportTemplate, string> = { exec_brief: "Executive brief", post_incident: "Post-incident", monthly: "Reliability", vendor_risk: "Vendor risk" };
const PERIODS = [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last quarter"], [365, "Last 12 months"]] as const;

/** One template, one click: its scope picker and Generate live on the card itself. */
function TemplateCard({ ws, t, incidents }: { ws: string; t: ReportsState["templates"][number]; incidents: { id: string; title: string }[] }) {
  const router = useRouter();
  const I = ICON[t.id];
  const [picked, setScope] = useState<string>(t.needs === "incident" ? "" : "30");
  const scope = picked || (t.needs === "incident" ? (incidents[0]?.id ?? "") : "30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.generateReport(ws, t.needs === "incident" ? { template: t.id, incident_id: scope } : { template: t.id, days: Number(scope) });
      router.push(`/w/${ws}/reports/${r.id}`);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not generate."); setBusy(false); }
  };
  return (
    <div className="flex flex-col rounded-xl border border-border bg-surface p-4 shadow-1">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent"><I size={16} aria-hidden /></span>
        <h3 className="text-sm font-semibold">{t.name}</h3>
      </div>
      <p className="mt-2 flex-1 text-xs leading-relaxed text-muted">{t.about}</p>
      <div className="mt-3 flex gap-2">
        <Select aria-label={t.needs === "incident" ? "Incident" : "Period"} value={scope} onChange={(e) => setScope(e.target.value)} className="h-8! min-w-0 flex-1 text-xs!">
          {t.needs === "incident"
            ? (incidents.length ? incidents.slice(0, 40).map((i) => <option key={i.id} value={i.id}>{i.title.slice(0, 60)}</option>) : <option value="">No incidents yet</option>)
            : PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Button size="sm" variant="primary" disabled={busy || !scope} onClick={go}>{busy ? "…" : "Generate"}</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-unavailable">{error}</p>}
    </div>
  );
}

function Library({ ws, st }: { ws: string; st: ReturnType<typeof useApi<ReportsState>> }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ReportTemplate | "all">("all");
  return (
    <section className="rounded-xl border border-border bg-surface shadow-1">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="mr-2 text-sm font-semibold">Library</h2>
        <div className="flex flex-wrap gap-1">
          {(["all", "exec_brief", "post_incident", "monthly", "vendor_risk"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={cx("h-7 rounded-full border px-2.5 text-xs font-medium", kind === k ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:bg-surface-2")}>
              {k === "all" ? "All" : SHORT[k]}
            </button>
          ))}
        </div>
        <div className="ml-auto w-full sm:w-60"><SearchBox value={q} onChange={setQ} placeholder="Search reports" /></div>
      </div>
      <AsyncBlock state={{ ...st, data: st.data?.reports ?? null }} isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="No reports yet">Pick a template above. It takes a second.</EmptyState>}>
        {(all) => {
          const rows = all.filter((r) => (kind === "all" || r.template === kind) && (!q || r.title.toLowerCase().includes(q.toLowerCase())));
          return (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-sm">
                <thead className="text-left text-xs text-subtle">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Report</th>
                    <th className="hidden w-36 px-4 py-2 font-medium md:table-cell">Type</th>
                    <th className="hidden w-32 px-4 py-2 font-medium sm:table-cell">Created</th>
                    <th className="w-40 px-4 py-2 font-medium">Access</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => {
                    const I = ICON[r.template];
                    const expired = r.share_expires_at && new Date(r.share_expires_at).getTime() < Date.now();
                    return (
                      <tr key={r.id} className="group relative hover:bg-surface-2">
                        <td className="max-w-0 px-4 py-2.5">
                          <Link href={`/w/${ws}/reports/${r.id}`} className="flex items-center gap-2.5 font-medium after:absolute after:inset-0">
                            <I size={15} aria-hidden className="shrink-0 text-accent" /><span className="truncate">{r.title}</span>
                          </Link>
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-2.5 text-muted md:table-cell">{SHORT[r.template]}</td>
                        <td className="hidden whitespace-nowrap px-4 py-2.5 text-muted sm:table-cell">{relTime(r.created_at)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          {r.shared && !expired
                            ? <span className="inline-flex items-center gap-1 rounded-full bg-healthy-soft px-2 py-0.5 text-xs font-medium text-healthy"><Link2 size={11} aria-hidden />Link · {r.views} view{r.views === 1 ? "" : "s"}</span>
                            : <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted"><Lock size={11} aria-hidden />{expired ? "Link expired" : "Private"}</span>}
                        </td>
                        <td className="pr-3 text-subtle"><ChevronRight size={15} aria-hidden className="group-hover:text-fg" /></td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted">No reports match.</td></tr>}
                </tbody>
              </table>
            </div>
          );
        }}
      </AsyncBlock>
    </section>
  );
}

type Tab = "reports" | "alerts";

export function ReportsPage({ ws }: { ws: string }) {
  const [tab, setTab] = useState<Tab>("reports");
  const st = useApi(() => api.reports(ws), [ws], { pollMs: 30000 });
  const inc = useApi(() => api.incidents(ws), [ws]);
  return (
    <div>
      <PageHeader title="Reports & alerts"
        help="Reports are frozen, FlagMesh-branded snapshots of measured data: share a read-only link that expires, email it, post it to Slack or save it as a PDF. Alerts send you the moments that matter on email, Slack or Teams." />
      <LineTabs<Tab> className="mb-4" label="Reports or alerts" value={tab} onChange={setTab}
        tabs={[{ id: "reports", label: "Reports", count: st.data?.reports.length }, { id: "alerts", label: "My alerts" }]} />
      {tab === "alerts" ? <AlertsPanel ws={ws} /> : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(st.data?.templates ?? []).map((t) => <TemplateCard key={t.id} ws={ws} t={t} incidents={inc.data ?? []} />)}
          </div>
          <Library ws={ws} st={st} />
        </div>
      )}
    </div>
  );
}
