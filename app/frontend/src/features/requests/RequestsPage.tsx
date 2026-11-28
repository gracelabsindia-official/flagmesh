"use client";

import { CircleCheck, CircleDot, CircleX, Inbox, Plus, Undo2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badges";
import { Field, Textarea } from "@/components/ui/forms";
import { Drawer, LineTabs } from "@/components/ui/LineTabs";
import { Button, KeyValue, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { relTime } from "@/lib/format";
import { ApiError, api } from "@/services/api";
import type { Priority, TeamRequest, TeamRequestKind, TeamRequestStatus } from "@/types/api";

import { AskDialog, KINDS } from "./AskDialog";
import { BudgetDialog } from "../registry/Budget";

import { nameOf, usePeople } from "../governance/people";
import { roleName } from "../governance/roles";

const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<TeamRequestKind, (typeof KINDS)[number]>;
const STATUS: Record<TeamRequestStatus, { label: string; tone: "accent" | "degraded" | "healthy" | "neutral" | "unavailable"; icon: LucideIcon }> = {
  open: { label: "Open", tone: "accent", icon: CircleDot },
  in_progress: { label: "In progress", tone: "degraded", icon: CircleDot },
  done: { label: "Done", tone: "healthy", icon: CircleCheck },
  declined: { label: "Declined", tone: "unavailable", icon: CircleX },
  withdrawn: { label: "Withdrawn", tone: "neutral", icon: Undo2 },
};
const PRIORITY_TONE: Record<Priority, "neutral" | "accent" | "degraded" | "unavailable"> = { low: "neutral", normal: "neutral", high: "degraded", urgent: "unavailable" };

type View = "todo" | "mine" | "open" | "closed";

function StatusBadge({ s }: { s: TeamRequestStatus }) {
  const v = STATUS[s];
  return <Badge tone={v.tone} icon={<v.icon size={12} aria-hidden />}>{v.label}</Badge>;
}

export function RequestsPage({ ws }: { ws: string }) {
  const [picked, setView] = useState<View | null>(null);
  const [asking, setAsking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const me = useApi(() => api.me(ws), [ws]);
  const people = usePeople(ws);
  const role = me.data?.role;
  // Every role owns some kinds (leadership: vendor, budget and capacity requests).
  const view: View = picked ?? "todo";
  const reqs = useApi(() => api.teamRequests(ws, view === "closed" ? "closed" : view === "mine" ? "all" : "open"), [ws, view], { pollMs: 10000 });
  const rows = (reqs.data ?? []).filter((r) => view === "todo" ? r.can_work : view === "mine" ? r.mine : true);
  const current = reqs.data?.find((r) => r.id === openId) ?? null;

  return (
    <div>
      <PageHeader title="Requests"
        help={<>Ask the team for anything: a question about a service or incident, a backup, a dependency, access. The role that owns the work picks it up and every step lands in the activity log.{role ? <> You are signed in as {roleName(role)}.</> : null}</>}
        actions={<Button variant="primary" onClick={() => setAsking(true)}><Plus size={15} aria-hidden /> Ask the team</Button>} />
      <LineTabs<View> className="mb-4" label="Request filter" value={view} onChange={setView}
        tabs={[{ id: "todo", label: "For my role" }, { id: "mine", label: "Asked by me" }, { id: "open", label: "All open" }, { id: "closed", label: "Closed" }]} />
      <AsyncBlock state={{ ...reqs, data: reqs.data ? rows : null }} isEmpty={(d) => d.length === 0}
        empty={<EmptyState title={view === "todo" ? "Nothing waiting for your role" : view === "mine" ? "You haven't asked for anything yet" : "No requests here"}>
          Anyone in the workspace can ask. Requests go to the role that owns the work.
        </EmptyState>}>
        {(rs) => (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
            {rs.map((r) => {
              const k = KIND[r.kind];
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-surface-2 sm:items-center">
                    <span className="mt-0.5 rounded-lg bg-accent-soft p-2 text-accent sm:mt-0"><k.icon size={16} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{r.title}</span>
                      <span className="block truncate text-xs text-muted">{r.subject ? <span className="font-medium text-fg/80">{r.subject} · </span> : null}{k.label} · for {k.owner.toLowerCase()} · asked by {nameOf(people.data, r.created_by, me.data?.user.id)} {relTime(r.created_at)}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                      {r.priority !== "normal" && <Badge tone={PRIORITY_TONE[r.priority]}>{r.priority}</Badge>}
                      <StatusBadge s={r.status} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </AsyncBlock>
      <AskDialog ws={ws} open={asking} onClose={() => setAsking(false)} onDone={() => { setAsking(false); setView("mine"); reqs.reload(); }} />
      <RequestDrawer ws={ws} r={current} meId={me.data?.user.id} people={people.data} canBudget={me.data?.permissions.includes("budget.decide") ?? false} onClose={() => setOpenId(null)} onChanged={reqs.reload} />
    </div>
  );
}

function RequestDrawer({ ws, r, meId, people, canBudget, onClose, onChanged }: {
  ws: string; r: TeamRequest | null; meId?: string; people: Parameters<typeof nameOf>[0]; canBudget: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const [budget, setBudget] = useState(false);
  const budgetable = Boolean(r && canBudget && r.kind === "resource" && r.subject_type === "service" && r.subject_key && r.can_close);
  const services = useApi(() => budgetable ? api.resources(ws) : Promise.resolve([]), [ws, budgetable]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (status: Exclude<TeamRequestStatus, "open">) => {
    if (!r) return;
    setBusy(true); setError(null);
    try { await api.updateTeamRequest(ws, r.id, status, note.trim() || undefined); setNote(""); onChanged(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not update the request."); }
    finally { setBusy(false); }
  };
  const k = r ? KIND[r.kind] : null;
  const closable = r?.can_close;
  return (
    <Drawer open={Boolean(r)} onClose={() => { setError(null); onClose(); }} title={r?.title ?? ""} subtitle={k ? `${k.label} · for ${k.owner.toLowerCase()}` : undefined}
      icon={k ? <span className="rounded-lg bg-accent-soft p-2 text-accent"><k.icon size={18} aria-hidden /></span> : undefined}
      footer={r && (r.can_work || r.can_withdraw) ? (
        <div className="flex w-full flex-wrap justify-end gap-2">
          {r.can_withdraw && <Button disabled={busy} onClick={() => act("withdrawn")}>Withdraw</Button>}
          {r.can_work && r.status === "open" && <Button disabled={busy} onClick={() => act("in_progress")}>Pick it up</Button>}
          {closable && <Button disabled={busy || !note.trim()} title="Say why in the note" onClick={() => act("declined")}>Decline</Button>}
          {budgetable && <Button variant="primary" disabled={busy} onClick={() => setBudget(true)}>Decide budget</Button>}
          {closable && <Button variant={budgetable ? "secondary" : "primary"} disabled={busy} onClick={() => act("done")}>Mark done</Button>}
        </div>
      ) : undefined}>
      {r && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5"><StatusBadge s={r.status} /><Badge tone={PRIORITY_TONE[r.priority]}>{r.priority} priority</Badge></div>
          {r.detail && <p className="whitespace-pre-wrap text-sm text-fg">{r.detail}</p>}
          <KeyValue items={[
            ["Asked by", `${nameOf(people, r.created_by, meId)}, ${relTime(r.created_at)}`],
            ["Picked up by", r.assignee_id ? nameOf(people, r.assignee_id, meId) : "Nobody yet"],
            ...(r.subject ? [["About", r.subject] as [string, string]] : []),
            ...(r.incident_id ? [["Incident", <Link key="i" className="text-accent hover:underline" href={`/w/${ws}/incidents/${r.incident_id}`}>Open incident</Link>] as [string, React.ReactNode]] : []),
            ...(r.resolution ? [["Note", r.resolution] as [string, string]] : []),
          ]} />
          {r.can_work && r.kind === "access" && r.mine && <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">This is your own access request, so another admin closes it.</p>}
          {r.can_work && (
            <Field label="Note (needed to decline)" htmlFor="rq-note"><Textarea id="rq-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="What was done, or why not" /></Field>
          )}
          {!r.can_work && !r.can_withdraw && r.status !== "done" && r.status !== "declined" && r.status !== "withdrawn" && (
            <p className="flex items-center gap-2 text-xs text-muted"><Inbox size={14} aria-hidden /> {k?.owner} or admins pick this up.</p>
          )}
          {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
          {budgetable && budget && r && (
            <BudgetDialog ws={ws} open onClose={() => setBudget(false)} onDone={onChanged} title={`Budget for: ${r.title}`}
              resources={services.data ?? []} initialKey={r.subject_key} requestId={r.id} />
          )}
        </div>
      )}
    </Drawer>
  );
}
