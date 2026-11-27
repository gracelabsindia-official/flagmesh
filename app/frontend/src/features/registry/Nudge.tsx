"use client";

import Link from "next/link";
import { BellRing, HandCoins, ShieldPlus, Waypoints } from "lucide-react";

import { Button } from "@/components/ui/primitives";
import { relTime } from "@/lib/format";
import type { SubjectType, TeamRequest, TeamRequestKind } from "@/types/api";

import type { AskPreset } from "../requests/AskDialog";

// Close the loop between roles. People who can't add a backup can ask for one; engineers see
// what is waiting on them; engineers can ask leadership for the vendor or budget a backup needs.

export const openFor = (reqs: TeamRequest[] | null | undefined, type: SubjectType, key: string, kind?: TeamRequestKind) =>
  (reqs ?? []).filter((r) => r.subject_type === type && r.subject_key === key && (!kind || r.kind === kind));

/** The request already open for this thing, or the button to raise one. */
export function RequestBackup({ type, k, reqs, onAsk, kind = "backup" }: {
  type: SubjectType; k: string; reqs: TeamRequest[] | null | undefined; onAsk: (p: AskPreset) => void; kind?: "backup" | "dependency";
}) {
  const open = openFor(reqs, type, k, kind)[0];
  const label = kind === "backup" ? "Request a backup" : "Request mapping";
  if (open) return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent-soft px-3 text-sm text-accent">
      <BellRing size={14} aria-hidden /> Requested {relTime(open.created_at)} · {open.status === "in_progress" ? "engineer on it" : "waiting on engineers"}
    </span>
  );
  return (
    <Button variant="primary" onClick={() => onAsk({ kind, about: type, key: k, topic: kind === "backup" ? "add_backup" : "map" })}>
      {kind === "backup" ? <ShieldPlus size={14} aria-hidden /> : <Waypoints size={14} aria-hidden />} {label}
    </Button>
  );
}

/** For engineers: the requests about this thing, so they see who is waiting. */
export function AskedFor({ ws, type, k, reqs }: { ws: string; type: SubjectType; k: string; reqs: TeamRequest[] | null | undefined }) {
  const list = openFor(reqs, type, k);
  if (!list.length) return null;
  return (
    <section className="rounded-xl border border-accent/40 bg-accent-soft/50 p-3">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent"><BellRing size={12} aria-hidden /> Asked for</h3>
      <ul className="space-y-1 text-sm">
        {list.map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="truncate">{r.title}</span><span className="shrink-0 text-xs text-subtle">{relTime(r.created_at)}</span></li>)}
      </ul>
      <Link href={`/w/${ws}/requests`} className="mt-2 inline-block text-xs font-medium text-accent hover:underline">Open requests</Link>
    </section>
  );
}

/** Page banner for the role that owns the work: "3 requests are waiting on engineers". */
export function WaitingBanner({ ws, reqs, kinds, type }: { ws: string; reqs: TeamRequest[] | null | undefined; kinds: TeamRequestKind[]; type: SubjectType }) {
  const list = (reqs ?? []).filter((r) => r.can_work && kinds.includes(r.kind) && (r.subject_type === type || r.subject_type == null));
  if (!list.length) return null;
  return (
    <Link href={`/w/${ws}/requests`} className="mb-4 flex items-center gap-2.5 rounded-xl border border-accent/40 bg-accent-soft/50 px-3.5 py-2.5 text-sm hover:bg-accent-soft">
      <BellRing size={16} className="text-accent" aria-hidden />
      <span><b className="tnum">{list.length}</b> request{list.length === 1 ? "" : "s"} waiting on you</span>
      <span className="hidden truncate text-muted sm:inline">· {list.slice(0, 2).map((r) => r.subject ?? r.title).join(", ")}</span>
      <span className="ml-auto text-xs font-medium text-accent">Open</span>
    </Link>
  );
}

/** For engineers: ask leadership for what a backup needs. */
export function RequestResource({ type, k, onAsk }: { type: SubjectType; k: string; onAsk: (p: AskPreset) => void }) {
  return <Button onClick={() => onAsk({ kind: "resource", about: type, key: k, topic: "second_vendor" })}><HandCoins size={14} aria-hidden /> Request vendor or budget</Button>;
}
