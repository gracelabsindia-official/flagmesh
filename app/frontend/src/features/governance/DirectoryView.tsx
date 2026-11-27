"use client";

import { Check, CircleAlert, CircleCheck, CircleDashed, Copy, Plus, RefreshCw, RotateCw, Trash2, Unplug } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Field, Input, Select, Textarea } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import type { ApiState } from "@/hooks/useApi";
import { relTime } from "@/lib/format";
import { api, ApiError } from "@/services/api";
import type { DirectoryState } from "@/types/api";

import { GOOGLE_SCOPES, PROVIDERS, providerInfo, type ProviderInfo } from "./directoryGuides";
import { forgetPeople } from "./people";
import { ROLES } from "./roles";

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted">{label}</div>
      <div className="flex items-center gap-2">
        <code className={`min-w-0 flex-1 select-all break-all rounded-lg border px-3 py-2 font-mono text-xs ${secret ? "border-degraded/30 bg-degraded-soft/50" : "border-border bg-surface-2"}`}>{value}</code>
        <Button size="sm" aria-label={`Copy ${label}`} onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); } catch { /* select by hand */ } }}>
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

function RoleSelect({ value, onChange, label, disabled, none = "No access", wide }: {
  value: string | null; onChange: (v: string | null) => void; label: string; disabled?: boolean; none?: string; wide?: boolean;
}) {
  return (
    <span className={`block ${wide ? "min-w-0 flex-1 sm:w-60 sm:flex-none" : "w-40 shrink-0 sm:w-48"}`}>
      <Select aria-label={label} value={value ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{none}</option>
        {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </Select>
    </span>
  );
}

function Steps({ p }: { p: ProviderInfo }) {
  return (
    <ol className="space-y-2">
      {p.steps.map((s, i) => (
        <li key={s} className="flex gap-3"><span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{i + 1}</span><span className="pt-0.5">{s}</span></li>
      ))}
    </ol>
  );
}

function GoogleForm({ ws, connected, onDone }: { ws: string; connected: boolean; onDone: () => void }) {
  const [key, setKey] = useState("");
  const [admin, setAdmin] = useState("");
  const [groups, setGroups] = useState<{ email: string; role: string | null }[]>([{ email: "", role: "commander" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<{ email: string; role: string | null }>) => setGroups((g) => g.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const ready = (key.trim() || connected) && /@/.test(admin) && groups.some((g) => /@/.test(g.email));
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.connectGoogle(ws, { service_account_json: key.trim() || undefined, admin_email: admin.trim(), groups: groups.filter((g) => g.email.trim()) });
      forgetPeople(ws); onDone();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach Google. Try again."); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) submit(); }}>
      <CopyField label="Scopes for domain-wide delegation" value={GOOGLE_SCOPES} />
      <Field label="Service account key (JSON)" htmlFor="g-key" hint={connected ? "Leave empty to keep the saved key. It is encrypted and never shown again." : "Encrypted on the server and never shown again."}>
        <Textarea id="g-key" value={key} onChange={(e) => setKey(e.target.value)} className="min-h-24 font-mono text-xs" placeholder='{ "type": "service_account", … }' />
      </Field>
      <Field label="Workspace admin to act as" htmlFor="g-admin" hint="Only read access is used.">
        <Input id="g-admin" type="email" value={admin} onChange={(e) => setAdmin(e.target.value)} placeholder="it-admin@company.com" />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium text-muted">Groups to sync, and the role each grants</legend>
        {groups.map((g, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input className="min-w-0" aria-label={`Group ${i + 1} email`} value={g.email} onChange={(e) => set(i, { email: e.target.value })} placeholder="sre-oncall@company.com" />
            <RoleSelect label={`Role for group ${i + 1}`} value={g.role} onChange={(role) => set(i, { role })} />
            {groups.length > 1 && <Button size="sm" variant="ghost" aria-label={`Remove group ${i + 1}`} onClick={() => setGroups((x) => x.filter((_, j) => j !== i))}><Trash2 size={13} aria-hidden /></Button>}
          </div>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setGroups((g) => [...g, { email: "", role: "leadership" }])}><Plus size={13} aria-hidden /> Add group</Button>
      </fieldset>
      {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
      <Button type="submit" variant="primary" disabled={!ready || busy}>{busy ? "Checking with Google…" : connected ? "Save and sync" : "Connect and sync"}</Button>
    </form>
  );
}

function SetupDrawer({ ws, p, scimUrl, onClose, onDone }: { ws: string; p: ProviderInfo | undefined; scimUrl: string; onClose: () => void; onDone: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { if (token) onDone(); setToken(null); setError(null); onClose(); };
  const connect = async () => {
    if (!p || p.id === "google") return;
    setBusy(true); setError(null);
    try { const d = await api.connectDirectory(ws, p.id); setToken(d.token ?? null); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not connect."); } finally { setBusy(false); }
  };
  return (
    <Drawer open={Boolean(p)} onClose={close} title={p ? `Connect ${p.name}` : ""} subtitle={p?.how} icon={p ? <BrandTile size="sm" logo={p.logo} /> : undefined}
      footer={p && p.id !== "google" ? (token ? <Button variant="primary" onClick={close}>Done</Button>
        : <Button variant="primary" disabled={busy} onClick={connect}>{busy ? "Creating…" : "Create token and connect"}</Button>) : undefined}>
      {p && (
        <div className="space-y-5">
          <Steps p={p} />
          {p.id === "google" ? <GoogleForm ws={ws} connected={false} onDone={() => { onDone(); onClose(); }} /> : (
            <div className="space-y-3 rounded-xl border border-border p-4">
              <CopyField label="Tenant URL (SCIM base URL)" value={scimUrl} />
              {token ? <CopyField label="Secret token, shown once" value={token} secret />
                : <p className="text-xs text-muted">The secret token is created when you connect and shown once. FlagMesh keeps only a hash.</p>}
              {scimUrl.includes("localhost") && <p className="text-xs text-degraded">This address is local. {p.name} must reach FlagMesh over the internet, so set FLAGMESH_PUBLIC_URL to your public address.</p>}
            </div>
          )}
          {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
        </div>
      )}
    </Drawer>
  );
}

function SyncBadge({ d }: { d: DirectoryState }) {
  if (d.last_sync_ok === false) return <Badge tone="degraded" icon={<CircleAlert size={12} aria-hidden />}>needs attention</Badge>;
  if (!d.last_sync_at) return <Badge tone="unknown" icon={<CircleDashed size={12} aria-hidden />}>waiting for first sync</Badge>;
  return <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>in sync</Badge>;
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-xl border border-border bg-surface-2/50 px-4 py-3"><div className="text-xs text-subtle">{label}</div><div className="tnum mt-1 text-xl font-semibold">{value}</div></div>;
}

function Connected({ ws, d, reload }: { ws: string; d: DirectoryState; reload: () => void }) {
  // reload refreshes both the directory and the People list.
  const p = providerInfo(d.provider)!;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [editGoogle, setEditGoogle] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setNote(null);
    try { await fn(); forgetPeople(ws); setNote({ ok: true, text: ok }); reload(); }
    catch (e) { setNote({ ok: false, text: e instanceof ApiError ? e.message : "That did not work. Try again." }); }
    finally { setBusy(false); setConfirm(false); }
  };
  const groups = d.groups ?? [];
  const mapped = groups.filter((g) => g.role).length;
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-1">
        <div className="flex flex-wrap items-start gap-4">
          <BrandTile logo={p.logo} />
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 font-semibold">{p.name} <SyncBadge d={d} /></h2>
            <p className="mt-0.5 text-sm text-muted">{d.last_sync_detail ?? (d.provider === "google" ? "The first sync runs when you connect." : `Waiting for ${p.name} to send people. Assign groups to the FlagMesh app there.`)}</p>
            <p className="mt-1 text-xs text-subtle">{d.last_sync_at ? `Last activity ${relTime(d.last_sync_at)}` : "No activity yet"}{d.connected_at ? ` · connected ${relTime(d.connected_at)}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => run(() => api.syncDirectory(ws), d.provider === "google" ? "Synced with Google Workspace." : "Re-checked everyone's role from their groups.")}>
              <RefreshCw size={13} aria-hidden /> {d.provider === "google" ? "Sync now" : "Re-check roles"}
            </Button>
            {d.provider === "google" ? <Button size="sm" onClick={() => setEditGoogle((v) => !v)}>Edit groups</Button>
              : <Button size="sm" disabled={busy} onClick={() => run(async () => setToken((await api.rotateDirectoryToken(ws)).token ?? null), `New token made. Paste it into ${p.name}; the old one stopped working.`)}><RotateCw size={13} aria-hidden /> Rotate token</Button>}
            {confirm ? (
              <><Button size="sm" variant="danger" disabled={busy} onClick={() => run(() => api.disconnectDirectory(ws), "Disconnected. Everyone keeps their current role, now managed here.")}>Disconnect</Button><Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button></>
            ) : <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}><Unplug size={13} aria-hidden /> Disconnect</Button>}
          </div>
        </div>
        {confirm && <p className="mt-3 text-sm text-muted">Syncing stops. Everyone keeps their current role and becomes hand-managed in FlagMesh.</p>}
        {d.provider !== "google" && (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <CopyField label="Tenant URL" value={d.scim_url} />
            {token ? <CopyField label="New secret token, shown once" value={token} secret />
              : <div><div className="mb-1 text-xs font-medium text-muted">Secret token</div><code className="block rounded-lg border border-border bg-surface-2 px-3 py-2 font-mono text-xs">{d.token_prefix}…</code></div>}
          </div>
        )}
        {d.provider === "google" && <p className="mt-3 text-xs text-subtle">Service account {d.google_client_email}. Synced every 30 minutes by the worker.</p>}
        {editGoogle && <div className="mt-4 border-t border-border pt-4"><GoogleForm ws={ws} connected onDone={() => { setEditGoogle(false); reload(); }} /></div>}
        {note && <p role={note.ok ? "status" : "alert"} className={`mt-3 rounded-lg px-3 py-2 text-sm ${note.ok ? "bg-healthy-soft text-healthy" : "bg-unavailable-soft text-unavailable"}`}>{note.text}</p>}
      </section>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="People synced" value={d.people ?? 0} />
        <Stat label="With access to this workspace" value={d.with_access ?? 0} />
        <Stat label="Groups with a role" value={`${mapped}/${groups.length}`} />
      </div>
      <section className="rounded-2xl border border-border bg-surface shadow-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div><h2 className="font-semibold">Groups and roles</h2><p className="text-xs text-muted">Highest role wins when someone is in several groups. Deactivated people lose access at once. The last admin is never removed.</p></div>
          <label className="flex w-full items-center gap-2 text-sm text-muted sm:w-auto"><span className="whitespace-nowrap">Everyone else</span> <RoleSelect label="Role for people in no mapped group" value={d.default_role ?? null} disabled={busy} none="No access (recommended)" wide onChange={(r) => run(() => api.setDirectoryDefaultRole(ws, r), "Saved. Roles updated and recorded in the activity log.")} /></label>
        </header>
        {groups.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">No groups yet. {d.provider === "google" ? "Add groups with Edit groups." : `Assign groups to the FlagMesh app in ${p.name}; they appear here after its next provisioning cycle.`}</p>
        ) : (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto">
            {groups.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{g.name}</span><span className="text-xs text-subtle">{g.members} {g.members === 1 ? "person" : "people"}</span></span>
                <RoleSelect label={`Role for ${g.name}`} value={g.role} disabled={busy} onChange={(r) => run(() => api.setGroupRole(ws, g.id, r), `${g.name}: ${r ? ROLES.find((x) => x.id === r)?.name : "no access"}. Recorded in the activity log.`)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function DirectoryView({ ws, state, onPeopleChanged }: { ws: string; state: ApiState<DirectoryState>; onPeopleChanged: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const reload = () => { state.reload(); onPeopleChanged(); };
  return (
    <AsyncBlock state={state}>
      {(d) => d.connected ? <Connected ws={ws} d={d} reload={reload} /> : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-1">
            <h2 className="font-semibold">Sync people from your company directory</h2>
            <p className="mt-1 max-w-3xl text-sm text-muted">Joiners get the right role from their groups, movers change role when their group changes, and leavers lose access the moment they are deactivated. Pair it with single sign-on under Settings, Sign-in.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {PROVIDERS.map((p) => (
              <button key={p.id} type="button" onClick={() => setOpen(p.id)}
                className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-1 transition-colors hover:border-border-strong">
                <span className="flex items-center gap-3"><BrandTile logo={p.logo} /><span><span className="block font-semibold">{p.name}</span><span className="text-xs text-subtle">{p.how}</span></span></span>
                <span className="text-sm text-muted">{p.tagline}</span>
                <span className="mt-auto text-sm font-medium text-accent">Set up</span>
              </button>
            ))}
          </div>
          <SetupDrawer ws={ws} p={providerInfo(open ?? undefined)} scimUrl={d.scim_url} onClose={() => setOpen(null)} onDone={reload} />
        </div>
      )}
    </AsyncBlock>
  );
}
