"use client";

import { useState, type FormEvent } from "react";
import { Check, ChevronDown, CircleAlert, CircleCheck, CircleX, Copy, KeyRound } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Badge } from "@/components/ui/badges";
import { Field, Input } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api, ApiError, type SsoConfig, type SsoConfigInput } from "@/services/api";

type Line = { id: string; status: "ok" | "warn" | "fail"; message: string };
const LINE_ICON = {
  ok: <CircleCheck size={14} className="mt-0.5 shrink-0 text-healthy" aria-label="ok" />,
  warn: <CircleAlert size={14} className="mt-0.5 shrink-0 text-degraded" aria-label="warning" />,
  fail: <CircleX size={14} className="mt-0.5 shrink-0 text-unavailable" aria-label="failed" />,
};

const META = {
  microsoft: {
    logo: "microsoft", title: "Microsoft Entra ID", blurb: "Sign in with Microsoft work accounts.",
    steps: ["In the Entra admin center, open App registrations and choose New registration.",
      "Add the redirect URI below as a Web platform redirect.",
      "Copy the Directory (tenant) ID and Application (client) ID, then create a client secret."],
  },
  google: {
    logo: "google", title: "Google Workspace", blurb: "Sign in with Google work accounts.",
    steps: ["In Google Cloud console, open APIs & Services, Credentials.",
      "Create an OAuth client ID of type Web application.",
      "Add the redirect URI below, then copy the client ID and secret."],
  },
  oidc: {
    logo: "okta", title: "Other single sign-on", blurb: "Okta, Auth0, Authentik or any OpenID Connect provider.",
    steps: ["Create a confidential OpenID Connect client for FlagMesh in your provider.",
      "Add the redirect URI below as an allowed redirect.",
      "Copy the issuer URL, client ID and client secret."],
  },
} as const;

const PRESETS = [
  { name: "Okta", issuer: "https://your-org.okta.com" },
  { name: "Auth0", issuer: "https://your-tenant.auth0.com/" },
];

export function CopyField({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{value}</code>
      <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted hover:bg-surface hover:text-fg"
        onClick={() => { void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
        {done ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
      </button>
    </div>
  );
}

function ProviderCard({ ws, cfg, redirect, onChange }: {
  ws: string; cfg: SsoConfig; redirect: string; onChange: (rows: SsoConfig[]) => void;
}) {
  const meta = META[cfg.id];
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<SsoConfigInput>({
    client_id: cfg.client_id ?? "", tenant_id: cfg.tenant_id ?? "", issuer: cfg.issuer ?? "",
    hosted_domain: cfg.hosted_domain ?? "", display_name: cfg.display_name ?? "", client_secret: "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const set = (k: keyof SsoConfigInput) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function test() {
    setBusy("test"); setError(null);
    try { setLines(await api.checkSso(ws, cfg.id)); } catch (e) { setError(e instanceof ApiError ? e.message : "Test failed"); }
    finally { setBusy(null); }
  }
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy("save"); setError(null); setLines(null);
    const body: SsoConfigInput = { client_id: form.client_id };
    if (form.client_secret) body.client_secret = form.client_secret;
    if (cfg.id === "microsoft") body.tenant_id = form.tenant_id;
    if (cfg.id === "google" && form.hosted_domain) body.hosted_domain = form.hosted_domain;
    if (cfg.id === "oidc") { body.issuer = form.issuer; body.display_name = form.display_name; }
    try {
      onChange(await api.saveSso(ws, cfg.id, body));
      setForm((f) => ({ ...f, client_secret: "" }));
      setBusy(null); await test();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save"); setBusy(null); }
  }
  async function disconnect() {
    setBusy("remove"); setError(null);
    try { onChange(await api.removeSso(ws, cfg.id)); setLines(null); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not disconnect"); }
    finally { setBusy(null); }
  }

  const status = cfg.connected
    ? <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>Connected</Badge>
    : <Badge tone="unknown">Not connected</Badge>;

  return (
    <section className="rounded-2xl border border-border bg-surface shadow-1">
      <div className="flex flex-wrap items-center gap-4 p-5">
        <BrandTile logo={meta.logo} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{cfg.id === "oidc" && cfg.display_name ? cfg.display_name : meta.title}</div>
          <div className="text-sm text-muted">
            {cfg.source === "environment" ? "Set in the server environment. Saving here takes over." : meta.blurb}
          </div>
        </div>
        {status}
        <Button onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {cfg.connected ? "Manage" : "Connect"} <ChevronDown size={14} className={cx("transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
      </div>

      {open && (
        <form onSubmit={save} className="grid gap-5 border-t border-border p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="space-y-4 text-sm">
            <ol className="space-y-2.5">
              {meta.steps.map((s, i) => (
                <li key={s} className="flex gap-2.5">
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">{i + 1}</span>
                  <span className="text-muted">{s}</span>
                </li>
              ))}
            </ol>
            <div>
              <div className="mb-1.5 text-xs font-medium text-muted">Redirect URI</div>
              <CopyField value={redirect} />
            </div>
          </div>
          <div className="space-y-3.5">
            {cfg.id === "oidc" && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button key={p.name} type="button" onClick={() => setForm((f) => ({ ...f, display_name: p.name, issuer: f.issuer || p.issuer }))}
                      className={cx("rounded-full border px-3 py-1 text-xs", form.display_name === p.name ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
                      {p.name}
                    </button>
                  ))}
                </div>
                <Field label="Button label" htmlFor={`${cfg.id}-name`} hint="Shown on the sign-in page, e.g. Okta">
                  <Input id={`${cfg.id}-name`} value={form.display_name} onChange={set("display_name")} maxLength={80} placeholder="Single sign-on" />
                </Field>
                <Field label="Issuer URL" htmlFor={`${cfg.id}-issuer`}>
                  <Input id={`${cfg.id}-issuer`} value={form.issuer} onChange={set("issuer")} placeholder="https://auth.example.com/realms/main" required />
                </Field>
              </>
            )}
            {cfg.id === "microsoft" && (
              <Field label="Directory (tenant) ID" htmlFor="ms-tenant">
                <Input id="ms-tenant" value={form.tenant_id} onChange={set("tenant_id")} placeholder="00000000-0000-0000-0000-000000000000" required />
              </Field>
            )}
            <Field label={cfg.id === "microsoft" ? "Application (client) ID" : "Client ID"} htmlFor={`${cfg.id}-client`}>
              <Input id={`${cfg.id}-client`} value={form.client_id} onChange={set("client_id")} required autoComplete="off" />
            </Field>
            <Field label="Client secret" htmlFor={`${cfg.id}-secret`}
              hint={cfg.secret_hint ? `Stored secret ${cfg.secret_hint}. Leave empty to keep it.` : "Encrypted on the server. Never shown again."}>
              <div className="relative">
                <KeyRound size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
                <Input id={`${cfg.id}-secret`} type="password" className="pl-8" value={form.client_secret} onChange={set("client_secret")}
                  autoComplete="off" placeholder={cfg.secret_hint ? "••••••••" : "Paste the secret"} required={!cfg.secret_hint} />
              </div>
            </Field>
            {cfg.id === "google" && (
              <Field label="Allowed domain (optional)" htmlFor="g-domain" hint="Only accounts from this Google Workspace domain can sign in.">
                <Input id="g-domain" value={form.hosted_domain} onChange={set("hosted_domain")} placeholder="example.com" />
              </Field>
            )}
            {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
            {lines && (
              <ul className="space-y-1.5 rounded-xl bg-surface-2 p-3 text-sm" aria-live="polite">
                {lines.map((l) => <li key={l.id} className="flex gap-2">{LINE_ICON[l.status]}<span className="[overflow-wrap:anywhere]">{l.message}</span></li>)}
              </ul>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="submit" variant="primary" disabled={busy !== null}>{busy === "save" ? "Saving…" : cfg.source === "settings" ? "Save changes" : "Save and connect"}</Button>
              {cfg.connected && <Button type="button" disabled={busy !== null} onClick={() => void test()}>{busy === "test" ? "Testing…" : "Test connection"}</Button>}
              {cfg.source === "settings" && <Button type="button" variant="danger" disabled={busy !== null} onClick={() => void disconnect()}>Disconnect</Button>}
            </div>
          </div>
        </form>
      )}
    </section>
  );
}

export function SsoSettings({ ws }: { ws: string }) {
  const cfg = useApi(() => api.ssoConfig(ws), [ws]);
  const providers = useApi(() => api.authProviders(), []);
  const [rows, setRows] = useState<SsoConfig[] | null>(null);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-accent-soft/50 p-5 text-sm">
        <div className="font-semibold">Let your team sign in with the accounts they already use</div>
        <p className="mt-1 text-muted">Connect a provider below. It appears on the sign-in page straight away, no restart needed. Email and break-glass sign-in keep working if a provider is down.</p>
      </div>
      <AsyncBlock state={cfg}>
        {(initial) => (
          <div className="space-y-3">
            {(rows ?? initial).map((c) => (
              <ProviderCard key={c.id} ws={ws} cfg={c} redirect={providers.data?.redirect_uri ?? "…"} onChange={setRows} />
            ))}
          </div>
        )}
      </AsyncBlock>
    </div>
  );
}
