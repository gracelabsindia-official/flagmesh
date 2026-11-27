"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Dialog, Field, Input } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api, ApiError } from "@/services/api";
import type { MemberAdded, MemberSecret, SignInMethod } from "@/types/api";

import { forgetPeople } from "./people";
import { ROLES, type RoleId } from "./roles";

/** A temporary password or break-glass token, shown once with a copy button. */
export function SecretReveal({ secret, name }: { secret: MemberSecret; name: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(secret.value); setCopied(true); } catch { /* select it by hand */ }
  };
  const what = secret.kind === "password" ? "one-time password" : "break-glass token";
  return (
    <div className="rounded-xl border border-degraded/30 bg-degraded-soft/50 p-4 text-sm">
      <p className="flex items-center gap-2 font-medium"><KeyRound size={15} aria-hidden /> {name}&apos;s {what}</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs">{secret.value}</code>
        <Button size="sm" onClick={copy} aria-label={`Copy the ${what}`}>{copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{copied ? "Copied" : "Copy"}</Button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Share it with them privately. It is shown only now; FlagMesh keeps just a hash.
        {secret.kind === "password" ? " They sign in with their email and this password." : ` On the sign-in page they open “Break-glass or API token” and enter it with the workspace name. It works even when the identity provider is down.`}
      </p>
    </div>
  );
}

const METHODS: { id: SignInMethod; label: string; note: string }[] = [
  { id: "password", label: "One-time password", note: "You get a password to pass on." },
  { id: "sso", label: "Single sign-on", note: "They use your identity provider with this email." },
  { id: "token", label: "Break-glass token", note: "Works when the identity provider is down. Always an Incident commander, every use audited." },
];

function Choice({ name, checked, onChange, label, note, disabled }: {
  name: string; checked: boolean; onChange: () => void; label: string; note: string; disabled?: boolean;
}) {
  return (
    <label className={cx("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
      checked ? "border-accent bg-accent-soft/40" : "border-border hover:border-border-strong", disabled && "cursor-not-allowed opacity-50")}>
      <input type="radio" name={name} checked={checked} onChange={onChange} disabled={disabled} className="mt-0.5 accent-[var(--accent)]" />
      <span className="min-w-0"><span className="block font-medium">{label}</span><span className="block text-xs text-muted">{note}</span></span>
    </label>
  );
}

export function AddMemberDialog({ ws, synced, onClose, onAdded }: { ws: string; synced: string | null; onClose: () => void; onAdded: () => void }) {
  const providers = useApi(() => api.authProviders(), []);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<RoleId>("engineer");
  const [method, setMethod] = useState<SignInMethod | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<MemberAdded | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  // The dialog focuses its close button when it opens; start on the email field instead.
  useEffect(() => { emailRef.current?.focus(); }, []);

  const sso = (providers.data?.providers ?? []).filter((p) => p.configured);
  const offered = METHODS.filter((m) => (m.id === "password" ? providers.data?.password !== false : m.id === "sso" ? sso.length > 0 : true));
  const chosen = method ?? offered[0]?.id ?? "token";
  const glass = chosen === "token";
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const out = await api.addMember(ws, { email: email.trim(), display_name: name.trim() || undefined, role: glass ? "commander" : role, sign_in: chosen });
      forgetPeople(ws);
      setDone(out);
      onAdded();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add them. Try again.");
    } finally { setBusy(false); }
  };

  if (done) {
    const who = done.member.display_name;
    return (
      <Dialog open onClose={onClose} title={`${who} is on the team`} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <div className="space-y-3 text-sm">
          <p>Added as <b>{ROLES.find((r) => r.id === done.member.role)?.name}</b>. Recorded in the activity log.</p>
          {done.secret && <SecretReveal secret={done.secret} name={who} />}
          {done.existing_account && <p className="text-muted">They already had a FlagMesh account, so they sign in the way they already do and will see this workspace in the switcher.</p>}
          {!done.secret && !done.existing_account && <p className="text-muted">They sign in with {sso.map((p) => p.name).join(" or ") || "single sign-on"} using {done.member.email}.</p>}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title="Add a person"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!valid || busy} onClick={submit}>{busy ? "Adding…" : "Add to workspace"}</Button>
      </>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) submit(); }}>
        {synced && <p className="rounded-lg bg-accent-soft/50 px-3 py-2 text-sm text-muted">People normally arrive from {synced}. Add someone here only if they are not in it, such as a contractor or a break-glass account.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Work email" htmlFor="m-email"><Input ref={emailRef} id="m-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></Field>
          <Field label="Name" htmlFor="m-name" hint="Optional"><Input id="m-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="How the team knows them" /></Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Role</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLES.map((r) => (
              <Choice key={r.id} name="m-role" checked={(glass ? "commander" : role) === r.id} onChange={() => setRole(r.id)}
                label={r.name} note={r.summary} disabled={glass && r.id !== "commander"} />
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">How they sign in, if they are new to FlagMesh</legend>
          <div className="space-y-2">
            {offered.map((m) => <Choice key={m.id} name="m-method" checked={chosen === m.id} onChange={() => setMethod(m.id)} label={m.label} note={m.note} />)}
          </div>
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
      </form>
    </Dialog>
  );
}
