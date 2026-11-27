"use client";

import { useState, type ReactNode } from "react";
import { Copy, ExternalLink, PlugZap, Trash2 } from "lucide-react";

import { Field, Input } from "@/components/ui/forms";
import { Button, Mono } from "@/components/ui/primitives";
import { absTime, relTime } from "@/lib/format";
import { api, ApiError, type FlagsmithIntegration, type IntakeSource, type ToolConnection } from "@/services/api";

import type { Source } from "./sources";

const err = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

export function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-subtle">{title}</h3>{aside}
      </div>
      {children}
    </section>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2.5">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">{i + 1}</span>
          <span className="min-w-0 text-muted">{s}</span>
        </li>
      ))}
    </ol>
  );
}

const TOKEN_HINT: Record<string, string> = {
  prometheus: "Bearer token, if your Prometheus needs one", alertmanager: "Bearer token, if needed",
  grafana: "Service account token", airflow: "user:password (Airflow 2) or a JWT (Airflow 3)", datahub: "Personal access token",
  flagsmith: "Organisation API key",
};

/** Save a URL and token for a tool FlagMesh reads, then test it with one read-only call. */
export function ToolForm({ ws, tool, onChange }: { ws: string; tool: ToolConnection; onChange: () => void }) {
  const [url, setUrl] = useState(tool.base_url ?? "");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy("save"); setMsg(null);
    try { await api.saveConnection(ws, tool.kind, { base_url: url, ...(token ? { token } : {}) }); setToken(""); setMsg({ ok: true, text: "Saved. Test it to confirm FlagMesh can reach it." }); onChange(); }
    catch (e) { setMsg({ ok: false, text: err(e) }); } finally { setBusy(null); }
  };
  const test = async () => {
    setBusy("test"); setMsg(null);
    try {
      const r = await api.testConnection(ws, tool.kind);
      const s = r.sample as Record<string, unknown> | null;
      const extra = s && typeof s.firing === "number" ? ` · ${s.firing} alerts firing, ${String(s.mapped)} labelled for FlagMesh`
        : s && Array.isArray(s.failed_runs) ? ` · ${(s.failed_runs as unknown[]).length} recent failed DAG runs`
        : s && Array.isArray(s.projects) ? ` · ${[...((s.organisations as string[] | undefined) ?? []), ...(s.projects as string[])].slice(0, 4).join(", ")}` : "";
      setMsg({ ok: Boolean(r.last_check_ok), text: `${r.last_check_detail ?? ""}${r.latency_ms !== null ? ` · ${r.latency_ms} ms` : ""}${extra}` });
      onChange();
    } catch (e) { setMsg({ ok: false, text: err(e) }); } finally { setBusy(null); }
  };
  const remove = async () => { await api.removeConnection(ws, tool.kind); setUrl(""); setMsg(null); onChange(); };
  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <Field label={`${tool.name} URL`} htmlFor={`u-${tool.kind}`} hint="Reached from the FlagMesh server, not your browser.">
        <Input id={`u-${tool.kind}`} value={url} placeholder={tool.placeholder} onChange={(e) => setUrl(e.target.value)} />
      </Field>
      <Field label="Token" htmlFor={`t-${tool.kind}`} hint={tool.token_hint ? `Saved (${tool.token_hint}). Leave empty to keep it.` : TOKEN_HINT[tool.kind]}>
        <Input id={`t-${tool.kind}`} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" disabled={busy !== null || url.length < 8} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</Button>
        {tool.connected && <Button size="sm" disabled={busy !== null} onClick={test}><PlugZap size={14} aria-hidden /> {busy === "test" ? "Testing…" : "Test"}</Button>}
        {tool.connected && <Button size="sm" variant="ghost" onClick={remove}><Trash2 size={14} aria-hidden /> Remove</Button>}
      </div>
      {msg ? <p role="status" className={msg.ok ? "text-xs text-healthy" : "text-xs text-unavailable"}>{msg.text}</p>
        : tool.connected && <p className="text-xs text-subtle">{tool.last_check_at ? <>{tool.last_check_detail} · checked {relTime(tool.last_check_at)}</> : "Not tested yet, so its health is unknown."}</p>}
    </div>
  );
}

export function SourceSetup({ ws, src, seen }: { ws: string; src: Source; seen?: IntakeSource }) {
  const url = <Mono>{`/api/v1/intake/${src.id}/${ws}`}</Mono>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-subtle">
        {seen?.last_received_at ? <>Last signal <span title={absTime(seen.last_received_at)}>{relTime(seen.last_received_at)}</span> · {seen.signals_30d} in 30 days</> : "No signal received yet."}
      </p>
      <Steps items={src.steps(url)} />
      {src.example && <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-3 font-mono text-xs leading-relaxed">{src.example}</pre>}
      <p className="rounded-lg bg-surface-2 p-3 text-xs text-muted">Use the workspace intake secret. Alerts for services that aren&apos;t registered come back as ignored, never guessed.</p>
    </div>
  );
}

/** Flagsmith's own integration, saved through its Management API. */
export function FlagsmithForm({ ws, item, ctx, onChange }: {
  ws: string; item: FlagsmithIntegration; ctx: { project: number; env: string | null }; onChange: () => void;
}) {
  const config = item.configs[0];
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const env = item.scope === "environment" ? ctx.env : null;
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api.saveFlagsmithIntegration(ws, item.id, { project_id: ctx.project, environment_key: env, config_id: (config?.id as number | undefined) ?? null, values });
      setValues({}); setMsg({ ok: true, text: "Saved in Flagsmith and recorded in the activity log." }); onChange();
    } catch (e) { setMsg({ ok: false, text: err(e) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!config) return;
    await api.removeFlagsmithIntegration(ws, item.id, config.id as number, ctx.project, env); onChange();
  };
  if (!item.writable) return <p className="text-muted">Connect this one inside Flagsmith (it uses OAuth). FlagMesh shows whether it is on.</p>;
  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      {item.fields.map((f) => {
        const id = `${item.id}-${f.name}`;
        const saved = config?.[f.name];
        if (f.kind === "bool") {
          return (
            <label key={f.name} className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(values[f.name] ?? saved ?? f.name === "enabled")} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))} /> {f.label}
            </label>
          );
        }
        return (
          <Field key={f.name} label={`${f.label}${f.required ? "" : " (optional)"}`} htmlFor={id} hint={f.secret && saved ? `Saved (${String(saved)}). Leave empty to keep it.` : undefined}>
            <Input id={id} type={f.secret ? "password" : "text"} autoComplete="off" placeholder={f.placeholder}
              defaultValue={!f.secret && saved ? String(saved) : ""} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          </Field>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : config ? "Save changes" : "Connect in Flagsmith"}</Button>
        {config && <Button size="sm" variant="ghost" onClick={remove}><Trash2 size={14} aria-hidden /> Remove</Button>}
        <a href={item.docs} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-subtle hover:text-accent">Flagsmith docs <ExternalLink size={11} aria-hidden /></a>
      </div>
      {msg && <p role="status" className={msg.ok ? "text-xs text-healthy" : "text-xs text-unavailable"}>{msg.text}</p>}
    </div>
  );
}

export function FeatureHealthForm({ ws, projectId, providers, onChange }: {
  ws: string; projectId: number; providers: { name: string; webhook_hint: string | null }[]; onChange: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try { const r = await api.addFeatureHealth(ws, projectId, "Grafana"); setUrl(r.webhook_url); onChange(); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {providers.map((p) => <p key={p.name} className="text-xs text-subtle">Provider {p.name} · webhook {p.webhook_hint ?? "set"}</p>)}
      {!providers.some((p) => p.name === "Grafana") && <Button size="sm" variant="primary" disabled={busy} onClick={add}>{busy ? "Adding…" : "Add a Grafana / Prometheus provider"}</Button>}
      {url && (
        <div className="space-y-2">
          <p className="text-xs font-medium">Copy this webhook URL now. It is shown once.</p>
          <div className="flex items-center gap-2">
            <Mono className="min-w-0 flex-1 truncate">{url}</Mono>
            <Button size="sm" onClick={() => navigator.clipboard?.writeText(url)} aria-label="Copy webhook URL"><Copy size={13} aria-hidden /></Button>
          </div>
          <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-3 font-mono text-xs">{`receivers:\n  - name: flagsmith\n    webhook_configs:\n      - url: <the URL above>\n        send_resolved: true`}</pre>
        </div>
      )}
    </div>
  );
}
