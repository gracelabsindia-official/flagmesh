"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldCheck, ShieldX } from "lucide-react";

import { Badge } from "@/components/ui/badges";
import { Input, Select } from "@/components/ui/forms";
import { Button, Mono, PageHeader, Toolbar } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState, ErrorState } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useApi } from "@/hooks/useApi";
import { absTime } from "@/lib/format";
import { api, ApiError, AUDIT_BATCH } from "@/services/api";
import type { AuditEvent, Member } from "@/types/api";

import { usePeople } from "../governance/people";
import { actor, describe } from "../incidents/IncidentTimeline";

function Who({ e, people }: { e: AuditEvent; people: Member[] | null }) {
  const a = actor(e, people);
  return (
    <div className="whitespace-nowrap">
      <div className="font-medium">{a.name}</div>
      <div className="text-xs text-subtle">{a.role}{a.slack ? " · via Slack" : ""}</div>
    </div>
  );
}

export function AuditPage({ ws }: { ws: string }) {
  const events = useApi(() => api.audit(ws), [ws]);
  const people = usePeople(ws);
  const [verify, setVerify] = useState<{ ok: boolean; first_bad_seq: number | null } | null>(null);
  const [verr, setVerr] = useState<ApiError | null>(null);
  const [q, setQ] = useState("");
  const [outcome, setOutcome] = useState("all");
  const [older, setOlder] = useState<AuditEvent[]>([]);
  const [more, setMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Cursor paging on the server (before_seq), so the whole log is reachable, not just the latest batch.
  const loadOlder = async (loaded: AuditEvent[]) => {
    const last = loaded[loaded.length - 1];
    if (!last) return;
    setLoadingOlder(true);
    try {
      const batch = await api.audit(ws, undefined, last.seq);
      setOlder((o) => [...o, ...batch]);
      setMore(batch.length === AUDIT_BATCH);
    } catch (e) { setVerr(e as ApiError); } finally { setLoadingOlder(false); }
  };

  const runVerify = async () => {
    try { setVerify(await api.auditVerify(ws)); setVerr(null); } catch (e) { setVerr(e as ApiError); }
  };

  return (
    <div>
      <PageHeader title="Activity log"
        description="Append-only, hash-chained record of every registry change, incident transition, approval and Flagsmith write. Verification recomputes the chain on the server."
        actions={<Button onClick={runVerify}>Verify integrity</Button>} />
      {verify && (
        <div role="status" className={`mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${verify.ok ? "border-healthy/30 bg-healthy-soft" : "border-unavailable/30 bg-unavailable-soft"}`}>
          {verify.ok ? <ShieldCheck size={16} className="text-healthy" aria-hidden /> : <ShieldX size={16} className="text-unavailable" aria-hidden />}
          {verify.ok ? "Hash chain intact for this workspace." : `Chain broken at sequence ${verify.first_bad_seq}. Treat records from that point as untrusted.`}
        </div>
      )}
      {verr && <div className="mb-4"><ErrorState error={verr} /></div>}
      <Toolbar>
        <Input aria-label="Filter actions" placeholder="Filter by action…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <Select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} className="max-w-40">
          <option value="all">All outcomes</option><option value="success">success</option>
          <option value="failure">failure</option><option value="info">info</option>
        </Select>
      </Toolbar>
      <AsyncBlock state={events} isEmpty={(d) => d.length === 0} empty={<EmptyState title="No audit events" />}>
        {(latest) => { const evs = [...latest, ...older]; return (<>
          <DataTable caption="Audit events" rowKey={(e) => String(e.seq)} noun="events" pageSize={10}
            rows={evs.filter((e) => (outcome === "all" || e.outcome === outcome) && e.action.includes(q.trim()))}
            columns={[
                            { key: "at", header: "When (UTC)", className: "w-44", cell: (e) => <div className="tnum whitespace-nowrap font-mono text-xs"><div>{absTime(e.at)}</div><div className="text-subtle">#{e.seq}</div></div> },
              { key: "what", header: "Event", className: "w-full", cell: (e) => <div><div>{describe(e)}</div><Mono className="text-subtle">{e.action}</Mono></div> },
              { key: "who", header: "Who", className: "w-44", cell: (e) => <Who e={e} people={people.data ?? null} /> },
              { key: "out", header: "Outcome", className: "w-24", cell: (e) => <Badge tone={e.outcome === "failure" ? "unavailable" : e.outcome === "success" ? "healthy" : "neutral"}>{e.outcome}</Badge> },
              { key: "inc", header: "Incident", className: "w-20", cell: (e) => e.incident_id ? <Link className="text-xs text-accent hover:underline" href={`/w/${ws}/incidents/${e.incident_id}`}>open</Link> : "-" },
              { key: "h", header: "Hash", className: "w-28", cell: (e) => <Mono className="text-subtle" >{e.hash.slice(0, 10)}</Mono> },
            ]} />
          {more && latest.length + older.length >= AUDIT_BATCH && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" onClick={() => loadOlder(evs)} disabled={loadingOlder}>{loadingOlder ? "Loading…" : `Load ${AUDIT_BATCH} older events`}</Button>
            </div>
          )}
        </>); }}
      </AsyncBlock>
    </div>
  );
}
