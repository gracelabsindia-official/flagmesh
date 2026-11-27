"use client";

import { useState } from "react";
import { CircleCheck, CircleDashed, CircleX } from "lucide-react";

import { RequestStatusBadge } from "@/components/ui/badges";
import { Field, Textarea } from "@/components/ui/forms";
import { Button, Mono, Panel } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { absTime, formatState, relTime } from "@/lib/format";
import { api, ApiError } from "@/services/api";
import { nameOf, usePeople, WhoCan } from "@/features/governance/people";
import type { ActionItem, ActionRequest, Me, Member } from "@/types/api";

function ItemRow({ item }: { item: ActionItem }) {
  const Icon = item.result === "verified" ? CircleCheck : item.result === "failed" ? CircleX : CircleDashed;
  const tone = item.result === "verified" ? "text-healthy" : item.result === "failed" ? "text-unavailable" : "text-subtle";
  return (
    <tr className="border-b border-border last:border-0 text-sm">
      <td className="px-3 py-2"><Mono>{item.flagsmith_feature_name}</Mono><div className="text-xs text-subtle">{item.environment_key}</div></td>
      <td className="px-3 py-2 font-mono text-xs">{formatState(item.prior_state)}</td>
      <td className="px-3 py-2 font-mono text-xs">{formatState(item.target_state)}</td>
      <td className="px-3 py-2 font-mono text-xs">{item.observed_state ? formatState(item.observed_state) : "-"}</td>
      <td className="px-3 py-2">
        <span className={`inline-flex items-center gap-1 text-xs ${tone}`}><Icon size={13} aria-hidden />{item.result}</span>
        {item.error && <div className="text-xs text-unavailable">{item.error}</div>}
      </td>
    </tr>
  );
}

// Mirrors services/actions.py: a mitigation gets one recovery unless the last one was rejected,
// cancelled or failed.
const RECOVERY_LIVE: ActionRequest["status"][] = ["proposed", "approved", "queued", "executing", "succeeded"];

function RequestCard({ ws, req, me, people, recovered, onChange }: {
  ws: string; req: ActionRequest; me: Me; people: Member[] | null; recovered: boolean; onChange: () => void;
}) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = req.requested_by === me.user.id;
  const canDecide = req.status === "proposed" && !mine && me.permissions.includes("action.approve")
    && !req.approvals.some((a) => a.user_id === me.user.id);
  const canRecover = req.kind === "mitigation" && req.status === "succeeded" && !recovered && me.permissions.includes("action.propose");

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); setError(null); setComment(""); onChange(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };

  return (
    <Panel
      title={<span className="flex items-center gap-2">{req.kind === "mitigation" ? "Mitigation" : "Recovery"} <RequestStatusBadge status={req.status} />{req.dry_run && <span className="text-xs font-normal text-subtle">dry run, not executable</span>}</span>}
      actions={<span className="text-xs text-subtle" title={absTime(req.created_at)}>{relTime(req.created_at)}</span>}
      padded={false}>
      <div className="space-y-1 px-4 pt-3 text-sm">
        <p>{req.reason}</p>
        <p className="text-xs text-subtle">
          Requested by <span className="font-medium text-muted">{nameOf(people, req.requested_by, me.user.id)}</span> · approvals {req.approvals.filter((a) => a.decision === "approve").length}/{req.required_approvals}
          {req.failure_reason && <span className="text-unavailable"> · {req.failure_reason}</span>}
        </p>
      </div>
      <div className="mt-2 overflow-x-auto overflow-y-hidden border-y border-border">
        <table className="w-full text-left">
          <thead><tr className="border-b border-border text-xs text-subtle">
            <th className="px-3 py-1.5 font-medium">Flagsmith feature</th><th className="px-3 py-1.5 font-medium">Before</th>
            <th className="px-3 py-1.5 font-medium">Target</th><th className="px-3 py-1.5 font-medium">Observed after</th>
            <th className="px-3 py-1.5 font-medium">Verification</th>
          </tr></thead>
          <tbody>{req.items.map((i) => <ItemRow key={i.id} item={i} />)}</tbody>
        </table>
      </div>
      {req.items.length > 0 && (
        <ul className="space-y-0.5 px-4 pt-2 text-xs text-muted">
          {req.items.map((i) => <li key={i.id}><Mono>{i.flagsmith_feature_name}</Mono>: {i.expected_behavior}</li>)}
        </ul>
      )}
      <div className="space-y-2 px-4 py-3">
        {canDecide && (
          <>
            <Field label="Decision comment" htmlFor={`c-${req.id}`}>
              <Textarea id={`c-${req.id}`} value={comment} onChange={(e) => setComment(e.target.value)} className="min-h-14" />
            </Field>
            <div className="flex gap-2">
              <Button variant="primary" disabled={busy} onClick={() => run(() => api.decide(ws, req.id, "approve", comment))}>Approve and execute</Button>
              <Button disabled={busy} onClick={() => run(() => api.decide(ws, req.id, "reject", comment))}>Reject</Button>
            </div>
          </>
        )}
        {req.status === "proposed" && mine && <p className="text-xs text-subtle">Waiting for an approver, since nobody approves their own backup. <WhoCan ws={ws} perm="action.approve" does="approve backups" /></p>}
        {req.status === "proposed" && !mine && !me.permissions.includes("action.approve") && <p className="text-xs text-subtle">Waiting for approval. <WhoCan ws={ws} perm="action.approve" does="approve backups" /></p>}
        {req.status === "proposed" && mine && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.cancel(ws, req.id))}>Cancel request</Button>
        )}
        {canRecover && (
          <Button size="sm" disabled={busy} onClick={() => run(() => api.proposeRecovery(ws, req.id, "Dependency healthy again; restore prior feature states"))}>
            Propose recovery
          </Button>
        )}
        {req.approvals.map((a) => (
          <p key={a.user_id} className="text-xs text-muted">
            <span className="font-medium">{nameOf(people, a.user_id, me.user.id)}</span> {a.decision}d {relTime(a.created_at)}{a.comment && `, “${a.comment}”`}
          </p>
        ))}
        {error && <ErrorState error={error} />}
      </div>
    </Panel>
  );
}

/** `all` is every request in view (defaults to `requests`), used to spot existing recoveries. */
export function ActionRequestList({ ws, requests, me, onChange, all = requests }: {
  ws: string; requests: ActionRequest[]; me: Me; onChange: () => void; all?: ActionRequest[];
}) {
  const people = usePeople(ws);
  if (requests.length === 0) {
    return <EmptyState title="No actions proposed yet">Proposed mitigations and recoveries appear here with their approval and verification status.</EmptyState>;
  }
  return (
    <div className="space-y-3">
      {requests.map((r) => (
        <RequestCard key={r.id} ws={ws} req={r} me={me} people={people.data} onChange={onChange}
          recovered={all.some((x) => x.reverses_request_id === r.id && RECOVERY_LIVE.includes(x.status))} />
      ))}
    </div>
  );
}

export { ErrorState };
