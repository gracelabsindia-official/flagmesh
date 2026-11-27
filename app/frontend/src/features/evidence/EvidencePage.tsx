"use client";

import { useState } from "react";

import { Badge, SeverityBadge } from "@/components/ui/badges";
import { LineTabs } from "@/components/ui/LineTabs";
import { Mono, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useApi } from "@/hooks/useApi";
import { absTime, relTime } from "@/lib/format";
import { api } from "@/services/api";

type View = "firing" | "resolved" | "all";

/** Raw signals received from integrations. Signals are evidence; they never confirm an incident. */
export function EvidencePage({ ws }: { ws: string }) {
  const sigs = useApi(() => api.signals(ws), [ws], { pollMs: 15000 });
  const [view, setView] = useState<View>("firing");
  return (
    <div>
      <PageHeader title="Evidence"
        description="Signals received from Alertmanager and the signed webhook, de-duplicated by fingerprint. A signal can open an alert; only a person can confirm an incident." />
      <LineTabs<View> className="mb-4" label="Signal status" value={view} onChange={setView}
        tabs={[{ id: "firing", label: "Firing" }, { id: "resolved", label: "Resolved" }, { id: "all", label: "All" }]} />
      <AsyncBlock state={sigs} isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="No signals received">Configure an integration on the Integrations page. Until then, health stays unknown rather than assumed healthy.</EmptyState>}>
        {(all) => (
          <DataTable caption="Signals" rowKey={(s) => s.id}
            rows={all.filter((s) => view === "all" || s.status === view)}
            columns={[
              { key: "src", header: "Source / fingerprint", cell: (s) => <div><Mono>{s.source}</Mono><div className="max-w-64 truncate font-mono text-xs text-subtle" title={s.fingerprint}>{s.fingerprint}</div></div> },
              { key: "res", header: "Resource", cell: (s) => s.resource_key ? <Mono>{s.resource_key}</Mono> : <Badge tone="unknown">unmapped</Badge> },
              { key: "st", header: "Status", cell: (s) => <Badge tone={s.status === "firing" ? "unavailable" : "healthy"}>{s.status}</Badge> },
              { key: "sev", header: "Severity", cell: (s) => <SeverityBadge severity={s.severity} /> },
              { key: "sum", header: "Summary", cell: (s) => <span className="text-muted">{s.summary}</span> },
              { key: "n", header: "Received", cell: (s) => <span className="tnum text-xs" title={`started ${absTime(s.starts_at)}`}>×{s.receive_count}, last {relTime(s.last_received_at)}</span> },
              { key: "ev", header: "", cell: (s) => s.evidence_url ? <a className="text-xs text-accent hover:underline" href={s.evidence_url} target="_blank" rel="noreferrer">source</a> : null },
            ]} />
        )}
      </AsyncBlock>
    </div>
  );
}
