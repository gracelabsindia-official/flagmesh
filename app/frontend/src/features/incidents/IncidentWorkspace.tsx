"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, FileText, HelpCircle } from "lucide-react";

import { HealthBadge, IncidentStateBadge, SeverityBadge, SourceTag } from "@/components/ui/badges";
import { LineTabs } from "@/components/ui/LineTabs";
import { Button, KeyValue, Mono, PageHeader, Panel } from "@/components/ui/primitives";
import { AsyncBlock, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { absTime, humanize, relTime } from "@/lib/format";
import { api } from "@/services/api";

import { BlastRadiusView } from "../blast-radius/BlastRadiusView";
import { AskDialog } from "../requests/AskDialog";
import { ActionRequestList } from "./ActionRequestList";
import { IncidentTimeline } from "./IncidentTimeline";
import { MitigationComposer } from "./MitigationComposer";
import { TransitionControls } from "./TransitionControls";

type Tab = "impact" | "response" | "timeline";

export function IncidentWorkspace({ ws, id }: { ws: string; id: string }) {
  const incident = useApi(() => api.incident(ws, id), [ws, id], { pollMs: 15000 });
  const blast = useApi(() => api.incidentBlastRadius(ws, id), [ws, id]);
  const requests = useApi(() => api.actionRequests(ws, { incidentId: id }), [ws, id], { pollMs: 5000 });
  const me = useApi(() => api.me(ws), [ws]);
  const [tab, setTab] = useState<Tab>("impact");
  const [asking, setAsking] = useState(false);
  const [briefing, setBriefing] = useState(false);
  const router = useRouter();
  const brief = async () => {
    setBriefing(true);
    try { const r = await api.generateReport(ws, { template: "exec_brief", incident_id: id }); router.push(`/w/${ws}/reports/${r.id}`); }
    catch { setBriefing(false); }
  };

  if (incident.error) return <ErrorState error={incident.error} onRetry={incident.reload} />;
  const inc = incident.data;
  const refreshAll = () => { incident.reload(); blast.reload(); requests.reload(); };

  return (
    <div>
      <Link href={`/w/${ws}/incidents`} className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
        <ArrowLeft size={12} aria-hidden /> Incidents
      </Link>
      <PageHeader
        title={inc?.title ?? "Loading incident…"}
        description={inc?.summary || undefined}
        actions={inc && me.data && (
          <>
            <Button size="sm" onClick={() => setAsking(true)}><HelpCircle size={14} aria-hidden />Ask about this</Button>
            {me.data.role !== "engineer" && <Button size="sm" disabled={briefing} onClick={brief}><FileText size={14} aria-hidden />{briefing ? "Generating…" : "Executive brief"}</Button>}
            <TransitionControls ws={ws} incident={inc} canManage={me.data.permissions.includes("incident.manage")}
              canTriage={me.data.permissions.includes("action.propose")} onDone={refreshAll} />
          </>
        )}
      />
      {inc && (
        <div className="-mt-2 mb-4 flex flex-wrap items-center gap-2 text-xs text-subtle">
          <IncidentStateBadge state={inc.state} />
          <SeverityBadge severity={inc.severity} />
          <span>{humanize(inc.category)}</span>
          <span>· source <Mono>{inc.source}</Mono></span>
          <span title={absTime(inc.detected_at)}>· detected {relTime(inc.detected_at)}</span>
          <SourceTag kind="live" />
        </div>
      )}
      <AskDialog ws={ws} open={asking} onClose={() => setAsking(false)} onDone={() => setAsking(false)} preset={{ kind: "question", about: "incident", key: id }} />

      {inc && (inc.state === "alert") && (
        <div className="mb-4 rounded-lg border border-degraded/30 bg-degraded-soft px-3 py-2 text-sm text-fg">
          This is an unconfirmed alert. Mark it suspected or confirm it before proposing backups{me.data && !me.data.permissions.includes("action.propose") ? "; an incident commander or engineer can" : ""}.
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <LineTabs<Tab> className="mb-4" label="Incident views" value={tab} onChange={setTab} tabs={[
            { id: "impact", label: "Impact" },
            { id: "response", label: `Response${requests.data ? ` (${requests.data.length})` : ""}` },
            { id: "timeline", label: "Timeline" },
          ]} />
          {tab === "impact" && <AsyncBlock state={blast}>{(d) => <BlastRadiusView data={d} />}</AsyncBlock>}
          {tab === "response" && inc && me.data && (
            <div className="space-y-4">
              <AsyncBlock state={blast}>
                {(d) => (
                  <MitigationComposer ws={ws} incident={inc} blast={d}
                    canPropose={me.data!.permissions.includes("action.propose")} onCreated={requests.reload} />
                )}
              </AsyncBlock>
              <AsyncBlock state={requests}>
                {(reqs) => <ActionRequestList ws={ws} requests={reqs} me={me.data!} onChange={refreshAll} />}
              </AsyncBlock>
            </div>
          )}
          {tab === "timeline" && <IncidentTimeline ws={ws} incidentId={id} />}
        </div>

        <aside className="space-y-4">
          <Panel title="Details">
            {inc && (
              <KeyValue items={[
                ["Started", <span key="s" title={absTime(inc.started_at)}>{absTime(inc.started_at)}</span>],
                ["Detected", absTime(inc.detected_at)],
                ["Resolved", inc.resolved_at ? absTime(inc.resolved_at) : null],
                ["Incident id", <Mono key="id">{inc.id}</Mono>],
              ]} />
            )}
          </Panel>
          <Panel title="Affected resources" padded={false}>
            <AsyncBlock state={blast}>
              {(d) => (
                <ul className="divide-y divide-border text-sm">
                  {d.resources.filter((r) => r.direct).map((r) => (
                    <li key={r.id} className="flex items-center justify-between px-4 py-2">
                      <Mono>{r.key}</Mono><HealthBadge health={r.health} />
                    </li>
                  ))}
                </ul>
              )}
            </AsyncBlock>
          </Panel>
          <Panel title={`Evidence (${inc?.signals.length ?? 0})`} padded={false}>
            <ul className="divide-y divide-border text-sm">
              {inc?.signals.map((s) => (
                <li key={s.id} className="px-4 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Mono className="truncate">{s.source}:{s.fingerprint}</Mono>
                    <span className={s.status === "firing" ? "text-xs text-unavailable" : "text-xs text-healthy"}>{s.status}</span>
                  </div>
                  <p className="text-xs text-muted">{s.summary}</p>
                  <p className="text-xs text-subtle">
                    received ×{s.receive_count}, last {relTime(s.last_received_at)}
                    {s.evidence_url && <> · <a className="text-accent hover:underline" href={s.evidence_url} target="_blank" rel="noreferrer">source</a></>}
                  </p>
                </li>
              ))}
              {inc && inc.signals.length === 0 && <li className="px-4 py-3 text-xs text-muted">Declared manually; no integration signals attached.</li>}
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
