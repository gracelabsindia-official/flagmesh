"use client";

import { Building2, Check, Eye, KeyRound, Search, ShieldCheck, Siren, UserMinus, Wrench, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badges";
import { Input, Select } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import type { ApiState } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { absTime, relTime } from "@/lib/format";
import { api, ApiError } from "@/services/api";
import type { Member, MemberSecret } from "@/types/api";

import { SecretReveal } from "./MemberDialogs";
import { forgetPeople } from "./people";
import { joinWords, roleInfo, roleName, ROLES } from "./roles";

export const ROLE_ICON: Record<string, LucideIcon> = { admin: ShieldCheck, commander: Siren, engineer: Wrench, leadership: Eye };

export function RoleBadge({ role }: { role: string }) {
  const Icon = ROLE_ICON[role] ?? Eye;
  return <Badge tone={role === "admin" ? "accent" : "neutral"} icon={<Icon size={12} aria-hidden />}>{roleName(role)}</Badge>;
}

function initials(name: string) {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

const SIGN_IN_LABEL = (m: string) => (m === "password" ? "Password" : m === "token" ? "Break-glass token" : `SSO (${m.slice(4)})`);

function PersonCard({ p, admin, onOpen }: { p: Member; admin: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-1 transition-colors hover:border-border-strong focus-visible:border-accent">
      <span className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">{initials(p.display_name)}</span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 font-medium"><span className="truncate">{p.display_name}</span>{p.you && <span className="rounded-full bg-surface-2 px-1.5 text-[11px] text-muted">you</span>}</span>
          {p.email && <span className="block truncate text-xs text-muted">{p.email}</span>}
        </span>
      </span>
      <span className="mt-auto flex flex-wrap items-center gap-1.5">
        <RoleBadge role={p.role} />
        {p.break_glass && <Badge tone="degraded" icon={<KeyRound size={12} aria-hidden />}>break-glass</Badge>}
        {p.source === "directory" && <Badge icon={<Building2 size={12} aria-hidden />} title="Synced from the company directory">directory</Badge>}
        {admin && <span className="ml-auto text-[11px] text-subtle">{p.last_login_at ? `signed in ${relTime(p.last_login_at)}` : "not signed in yet"}</span>}
      </span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">{title}</h3>{children}</section>;
}

function PersonDrawer({ ws, p, admin, admins, synced, onClose, onChanged }: {
  ws: string; p: Member | undefined; admin: boolean; admins: string[]; synced: string | null; onClose: () => void; onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [secret, setSecret] = useState<MemberSecret | null>(null);
  const [confirming, setConfirming] = useState(false);
  const info = roleInfo(p?.role);
  const fromDirectory = p?.source === "directory";
  const manage = admin && p && !p.you && !fromDirectory;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setNote(null);
    try { await fn(); forgetPeople(ws); setNote({ ok: true, text: ok }); onChanged(); }
    catch (e) { setNote({ ok: false, text: e instanceof ApiError ? e.message : "That did not work. Try again." }); }
    finally { setBusy(false); setConfirming(false); }
  };
  const close = () => { setNote(null); setSecret(null); setConfirming(false); onClose(); };
  const remove = async (id: string) => {
    setBusy(true);
    try { await api.removeMember(ws, id); forgetPeople(ws); onChanged(); close(); }
    catch (e) { setNote({ ok: false, text: e instanceof ApiError ? e.message : "Could not remove them. Try again." }); setConfirming(false); }
    finally { setBusy(false); }
  };

  return (
    <Drawer open={Boolean(p)} onClose={close} title={p?.display_name ?? ""} subtitle={p?.email}
      icon={p ? <span aria-hidden className="inline-flex size-10 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">{initials(p.display_name)}</span> : undefined}
      footer={manage ? (confirming ? (
        <>
          <span className="mr-auto text-sm">Remove {p.display_name} from this workspace?</span>
          <Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
          <Button variant="danger" disabled={busy} onClick={() => remove(p.id)}>Remove</Button>
        </>
      ) : <Button variant="ghost" onClick={() => setConfirming(true)}><UserMinus size={14} aria-hidden /> Remove from workspace</Button>) : undefined}>
      {p && info && (
        <div className="space-y-5">
          <Section title="Role">
            {manage && !p.break_glass ? (
              <Select aria-label={`Role of ${p.display_name}`} value={p.role} disabled={busy} className="w-56"
                onChange={(e) => run(() => api.setMemberRole(ws, p.id, e.target.value), `Now ${roleName(e.target.value)}. Recorded in the activity log.`)}>
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}: {r.summary.toLowerCase()}</option>)}
              </Select>
            ) : <RoleBadge role={p.role} />}
            <p className="mt-1.5 text-xs text-muted">
              {fromDirectory ? `Comes from their groups in ${synced ?? "your company directory"}. Change it there${admin ? ", or change the group's role on the Directory tab" : ""}.`
                : p.you && admin ? "Another admin can change your role, so a workspace is never left without one."
                : p.break_glass ? "Break-glass accounts stay Incident commanders: they exist for incident command."
                : !admin ? `${joinWords(admins) || "An admin"} can change roles.` : info.who}
            </p>
          </Section>
          <Section title={`What ${p.you ? "you" : "they"} can do`}>
            <ul className="space-y-1">{info.can.map((c) => <li key={c} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-healthy" aria-hidden />{c}</li>)}</ul>
          </Section>
          {admin && (
            <Section title="Sign-in">
              <p>{p.sign_in?.length ? p.sign_in.map(SIGN_IN_LABEL).join(", ")
                : fromDirectory ? "Single sign-on with their work account, linked on first sign-in" : "No password or SSO link yet"}</p>
              <p className="mt-0.5 text-xs text-muted" title={p.last_login_at ? absTime(p.last_login_at) : undefined}>
                {p.last_login_at ? `Last signed in ${relTime(p.last_login_at)}` : "Has not signed in yet"}{p.added_at ? ` · added ${relTime(p.added_at)}` : ""}
              </p>
              {manage && !p.break_glass && !secret && (
                <Button size="sm" className="mt-2" disabled={busy} onClick={() => run(async () => setSecret(await api.resetMemberPassword(ws, p.id)), "New one-time password made. Their old sessions are signed out.")}>
                  <KeyRound size={13} aria-hidden /> Reset password
                </Button>
              )}
              {secret && <div className="mt-3"><SecretReveal secret={secret} name={p.display_name} /></div>}
            </Section>
          )}
          {note && <p role={note.ok ? "status" : "alert"} className={cx("rounded-lg px-3 py-2 text-sm", note.ok ? "bg-healthy-soft text-healthy" : "bg-unavailable-soft text-unavailable")}>{note.text}</p>}
        </div>
      )}
    </Drawer>
  );
}

export function PeopleView({ ws, admin, people, synced }: { ws: string; admin: boolean; people: ApiState<Member[]>; synced: string | null }) {
  const [q, setQ] = useState("");
  const [role, setRole] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = people.data ?? [];
  const query = q.trim().toLowerCase();
  const shown = all.filter((p) => (role === "all" || p.role === role) && (!query || `${p.display_name} ${p.email ?? ""}`.toLowerCase().includes(query)));
  const pager = usePager(shown, 12);
  const admins = all.filter((p) => p.role === "admin" && !p.you).map((p) => p.display_name);
  const chips = [{ id: "all", label: "Everyone", n: all.length }, ...ROLES.map((r) => ({ id: r.id, label: r.plural, n: all.filter((p) => p.role === r.id).length }))];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search people</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" className="pl-9" />
        </label>
        <div role="radiogroup" aria-label="Filter by role" className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={role === c.id} onClick={() => setRole(c.id)}
              className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                role === c.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
              {c.label}<span className="tnum text-[11px] opacity-80">{c.n}</span>
            </button>
          ))}
        </div>
        {!admin && people.data && <p className="text-xs text-subtle sm:ml-auto">Need a different role? Ask {joinWords(admins) || "a workspace admin"}.</p>}
      </div>
      <AsyncBlock state={people} isEmpty={() => shown.length === 0}
        empty={<EmptyState title={all.length ? "Nobody matches" : "Nobody here yet"}>{all.length ? "Try another name or role." : "Add the first person to get started."}</EmptyState>}>
        {() => (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {pager.slice.map((p) => <PersonCard key={p.id} p={p} admin={admin} onOpen={() => setOpenId(p.id)} />)}
            </div>
            <Pager {...pager} noun="people" />
          </>
        )}
      </AsyncBlock>
      <PersonDrawer ws={ws} p={all.find((p) => p.id === openId)} admin={admin} admins={admins} synced={synced}
        onClose={() => setOpenId(null)} onChanged={people.reload} />
    </div>
  );
}
