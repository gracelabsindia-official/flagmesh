"use client";

import { useState, type FormEvent } from "react";
import { Check, CircleCheck, Copy, KeyRound } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Badge } from "@/components/ui/badges";
import { Field, Input } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { CopyField } from "@/features/settings/SsoSettings";
import { useApi } from "@/hooks/useApi";
import { api, ApiError, type SlackConfig } from "@/services/api";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{n}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="font-medium">{title}</div>
        <div className="text-sm text-muted">{children}</div>
      </div>
    </li>
  );
}

function CopyManifest({ manifest }: { manifest: Record<string, unknown> }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="sm" type="button" onClick={() => {
      void navigator.clipboard.writeText(JSON.stringify(manifest, null, 2)).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
    }}>
      {done ? <><Check size={14} aria-hidden /> Copied</> : <><Copy size={14} aria-hidden /> Copy app manifest</>}
    </Button>
  );
}

function SlackForm({ ws, initial }: { ws: string; initial: SlackConfig }) {
  const [cfg, setCfg] = useState(initial);
  const [form, setForm] = useState({ channel_id: initial.channel_id ?? "", bot_token: "", signing_secret: "" });
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy("save"); setError(null); setSaved(false);
    const body: { channel_id: string; bot_token?: string; signing_secret?: string } = { channel_id: form.channel_id };
    if (form.bot_token) body.bot_token = form.bot_token;
    if (form.signing_secret) body.signing_secret = form.signing_secret;
    try {
      setCfg(await api.saveSlack(ws, body));
      setForm((f) => ({ ...f, bot_token: "", signing_secret: "" }));
      setSaved(true);
    } catch (err) { setError(err instanceof ApiError ? err.message : "Could not connect to Slack"); }
    finally { setBusy(null); }
  }
  async function disconnect() {
    setBusy("remove"); setError(null);
    try { setCfg(await api.removeSlack(ws)); setSaved(false); } catch (err) { setError(err instanceof ApiError ? err.message : "Could not disconnect"); }
    finally { setBusy(null); }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface shadow-1">
      <div className="flex flex-wrap items-center gap-4 p-5">
        <BrandTile logo="slack" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Slack</div>
          <div className="text-sm text-muted">
            {cfg.connected ? `Connected to ${cfg.team_name ?? "Slack"}, channel ${cfg.channel_id}.` : "Approve or reject changes without leaving Slack."}
          </div>
        </div>
        {cfg.connected
          ? <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>Connected</Badge>
          : <Badge tone="unknown">Not connected</Badge>}
      </div>
      <form onSubmit={save} className="grid gap-6 border-t border-border p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <ol className="space-y-5">
          <Step n={1} title="Create the Slack app">
            <p>In Slack&apos;s app settings choose <b>Create New App</b>, then <b>From a manifest</b>, and paste this. It already has the right permissions and button address.</p>
            <CopyManifest manifest={cfg.manifest} />
          </Step>
          <Step n={2} title="Install it and copy two values">
            <p>Install the app to your workspace. Copy the <b>Bot User OAuth Token</b> (OAuth &amp; Permissions) and the <b>Signing Secret</b> (Basic Information).</p>
          </Step>
          <Step n={3} title="Invite it to your incident channel">
            <p>In the channel, type <code className="font-mono text-xs">/invite @FlagMesh</code>. The channel ID is at the bottom of the channel details.</p>
          </Step>
          <Step n={4} title="Slack must be able to reach FlagMesh">
            <p>Button clicks are sent here. It has to be reachable from the internet over HTTPS.</p>
            <CopyField value={cfg.request_url} />
          </Step>
        </ol>
        <div className="space-y-3.5">
          <Field label="Channel ID" htmlFor="slack-channel" hint="Looks like C0123456789">
            <Input id="slack-channel" value={form.channel_id} onChange={set("channel_id")} required autoComplete="off" placeholder="C0123456789" />
          </Field>
          {(["bot_token", "signing_secret"] as const).map((k) => (
            <Field key={k} label={k === "bot_token" ? "Bot token" : "Signing secret"} htmlFor={`slack-${k}`}
              hint={cfg.connected ? "Leave empty to keep the saved value." : "Encrypted on the server. Never shown again."}>
              <div className="relative">
                <KeyRound size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
                <Input id={`slack-${k}`} type="password" className="pl-8" value={form[k]} onChange={set(k)} autoComplete="off"
                  required={!cfg.connected} placeholder={cfg.connected ? (k === "bot_token" ? `Saved ${cfg.token_hint ?? ""}` : "Saved") : k === "bot_token" ? "xoxb-…" : "Paste the secret"} />
              </div>
            </Field>
          ))}
          <p className="rounded-xl bg-surface-2 p-3 text-sm text-muted">
            People approve with the Slack account that uses the same email as their FlagMesh account. The usual rules still apply: the right role, never their own request, and every click is recorded.
          </p>
          {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
          {saved && <p role="status" className="rounded-lg bg-healthy-soft px-3 py-2 text-sm text-healthy">Connected. New approval requests will appear in the channel.</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" variant="primary" disabled={busy !== null}>{busy === "save" ? "Checking with Slack…" : cfg.connected ? "Save changes" : "Connect Slack"}</Button>
            {cfg.connected && <Button type="button" variant="danger" disabled={busy !== null} onClick={() => void disconnect()}>Disconnect</Button>}
          </div>
        </div>
      </form>
    </section>
  );
}

export function SlackSettings({ ws }: { ws: string }) {
  const state = useApi(() => api.slack(ws), [ws]);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-accent-soft/50 p-5 text-sm">
        <div className="font-semibold">Approve changes where your team already talks</div>
        <p className="mt-1 text-muted">When someone asks to switch on a backup plan, FlagMesh posts it to your Slack channel with Approve and Reject buttons. The message updates when anyone decides, in Slack or here.</p>
      </div>
      <AsyncBlock state={state}>{(cfg) => <SlackForm ws={ws} initial={cfg} />}</AsyncBlock>
    </div>
  );
}
