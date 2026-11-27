"use client";

import { useState, type FormEvent } from "react";
import { Bot, CircleCheck, Cloud, Sparkles, type LucideIcon } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Badge } from "@/components/ui/badges";
import { Field, Input } from "@/components/ui/forms";
import { Button, Mono } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { absTime } from "@/lib/format";
import { cx } from "@/lib/cx";
import { api, ApiError, type AssistantConfig, type AssistantProvider } from "@/services/api";

const PRESETS: { label: string; note: string; logo?: string; icon?: LucideIcon; provider: AssistantProvider; base_url: string }[] = [
  { label: "Anthropic", note: "Claude models", logo: "anthropic", provider: "anthropic", base_url: "" },
  { label: "OpenAI", note: "GPT models", icon: Sparkles, provider: "openai_compatible", base_url: "https://api.openai.com/v1" },
  { label: "OpenAI-compatible", note: "Azure OpenAI, gateways", icon: Cloud, provider: "openai_compatible", base_url: "" },
  { label: "Local model", note: "Ollama on your host", logo: "ollama", provider: "openai_compatible", base_url: "http://host.docker.internal:11434/v1" },
];

function presetOf(c: AssistantConfig): number {
  if (c.provider !== "openai_compatible") return 0;
  if (c.base_url?.includes("openai.com")) return 1;
  if (c.base_url?.includes("11434")) return 3;
  return 2;
}

function Editor({ ws, current, onSaved }: { ws: string; current: AssistantConfig; onSaved: () => void }) {
  const initial = presetOf(current);
  const [preset, setPreset] = useState(initial);
  const [baseUrl, setBaseUrl] = useState(current.base_url ?? PRESETS[initial]!.base_url);
  const [model, setModel] = useState(current.model ?? "");
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = PRESETS[preset]!;

  async function run(fn: () => Promise<string>) {
    setBusy(true); setStatus(null);
    try { setStatus({ tone: "ok", text: await fn() }); onSaved(); }
    catch (e) { setStatus({ tone: "err", text: e instanceof ApiError ? e.message : "Request failed" }); }
    finally { setBusy(false); }
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.saveAssistant(ws, { provider: p.provider, model: model.trim(),
        base_url: p.provider === "anthropic" ? null : baseUrl.trim(), ...(key ? { api_key: key } : {}) });
      setKey("");
      return "Saved. The key is encrypted on the server and will not be shown again.";
    });
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <fieldset>
        <legend className="mb-2.5 text-sm font-medium">Provider</legend>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {PRESETS.map((x, i) => (
            <label key={x.label} className={cx("flex cursor-pointer items-center gap-3 rounded-xl border bg-surface p-3 transition-all",
              preset === i ? "border-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "border-border hover:border-border-strong")}>
              <input type="radio" name="ai-provider" className="sr-only" checked={preset === i}
                onChange={() => { setPreset(i); setBaseUrl(x.base_url); }} />
              <BrandTile logo={x.logo} icon={x.icon} size="sm" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{x.label}</span>
                <span className="block truncate text-xs text-subtle">{x.note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Model" htmlFor="ai-model"
          hint={p.provider === "anthropic" ? `Leave empty for ${current.default_models.anthropic}` : "The provider's model or deployment name"}>
          <Input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)} maxLength={120}
            placeholder={p.provider === "anthropic" ? current.default_models.anthropic : "model name"} required={p.provider !== "anthropic"} />
        </Field>
        <Field label="API key" htmlFor="ai-key"
          hint={current.configured ? `Stored key ${current.key_hint}. Leave empty to keep it.` : "Write-only. Sent once to the server and encrypted."}>
          <Input id="ai-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
            placeholder={current.configured ? "••••••••" : "Paste the key"} required={!current.configured && preset !== 3} />
        </Field>
        {p.provider === "openai_compatible" && (
          <Field label="Base URL" htmlFor="ai-base" hint="HTTPS required, except localhost.">
            <Input id="ai-base" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…/v1" required />
          </Field>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Working…" : "Save"}</Button>
        {current.configured && (
          <>
            <Button type="button" disabled={busy} onClick={() => void run(async () => `Connected. Model replied: ${(await api.testAssistant(ws)).reply}`)}>Test connection</Button>
            <Button type="button" variant="danger" disabled={busy} onClick={() => void run(async () => { await api.removeAssistant(ws); return "Removed. The assistant now uses built-in answers."; })}>Remove</Button>
          </>
        )}
        {status && <p role="status" className={status.tone === "ok" ? "text-sm text-healthy" : "text-sm text-unavailable"}>{status.text}</p>}
      </div>
    </form>
  );
}

export function AssistantSettings({ ws }: { ws: string }) {
  const cfg = useApi(() => api.assistant(ws), [ws]);
  return (
    <AsyncBlock state={cfg}>
      {(c) => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1">
            <BrandTile logo={c.configured && c.provider === "anthropic" ? "anthropic" : undefined} icon={Bot} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{c.configured ? (c.provider === "anthropic" ? "Anthropic" : "OpenAI-compatible provider") : "Built-in answers"}</div>
              <div className="text-sm text-muted">
                {c.configured ? <>Model <Mono>{c.model}</Mono>{c.updated_at ? ` · changed ${absTime(c.updated_at)}` : ""}</>
                  : "The Ask button explains each page without an AI provider."}
              </div>
            </div>
            {c.configured ? <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>Connected</Badge> : <Badge tone="unknown">No provider</Badge>}
          </div>
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-1">
            <h3 className="font-semibold">AI provider</h3>
            <p className="mb-5 mt-1 text-sm text-muted">
              Questions and the page description go from the FlagMesh server to the provider. Workspace data is not sent, and the key never reaches the browser.
            </p>
            {c.can_manage ? <Editor ws={ws} current={c} onSaved={cfg.reload} />
              : <p className="text-sm text-subtle">Only workspace admins can change the AI provider.</p>}
          </div>
        </div>
      )}
    </AsyncBlock>
  );
}
