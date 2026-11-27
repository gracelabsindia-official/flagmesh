"use client";

import { useState } from "react";
import { ArrowRight, HeartPulse } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Drawer } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { api, type FlagsmithIntegrations, type ToolConnection } from "@/services/api";

import { Block, ToolForm } from "./ConnectionDetail";
import { StatusBadge, type Status } from "./parts";

/**
 * Which Flagsmith account this workspace changes flags in: the server default, or its own
 * (API URL plus organisation API key, encrypted on the server). One card, one drawer.
 */
export function FlagsmithAccount({ ws, tool, fs, onChange }: {
  ws: string; tool?: ToolConnection; fs: FlagsmithIntegrations | null; onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const own = Boolean(tool?.connected);
  const status: Status = fs === null ? "unknown" : fs.error ? "unknown" : fs.configured ? "connected" : "off";
  const projects = fs?.projects.length ?? 0;
  const where = own ? tool?.base_url?.replace(/^https?:\/\//, "") : "the server's account";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="mb-4 flex w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-surface px-4 py-3 text-left shadow-1 transition hover:border-border-strong">
        <BrandTile size="sm" logo="flagsmith" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Flagsmith account</span>
          <span className="block truncate text-xs text-muted">
            {fs === null ? "Checking the account…" : fs.error ? `State unknown: ${fs.error}` : fs.configured ? <>Uses {where} · {projects} project{projects === 1 ? "" : "s"}</> : "Not connected: backups cannot be applied until it is."}
          </span>
        </span>
        <StatusBadge status={status} />
        <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">Change <ArrowRight size={12} aria-hidden /></span>
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Flagsmith account" icon={<BrandTile size="sm" logo="flagsmith" />}
        subtitle="The organisation this workspace reads flags from and applies backups in.">
        <Block title="This workspace uses">
          <p className="text-muted">{own ? <>Its own account at <span className="font-mono text-xs">{tool?.base_url}</span>.</> : "The account set on the FlagMesh server (FLAGMESH_FLAGSMITH_API_KEY). Add an account below to use a different organisation for this workspace only."}</p>
          {fs?.configured && projects > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5">{fs.projects.map((p) => <li key={p.id} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs">{p.name} · {p.environments.length} env</li>)}</ul>
          )}
        </Block>
        {fs?.configured && fs.project_id !== undefined && (
          <Block title="Feature Health in Flagsmith">
            <FeatureHealthSwitch ws={ws} fs={fs} projectId={fs.project_id} onChange={onChange} />
          </Block>
        )}
        {tool && (
          <Block title={own ? "Change account" : "Use another account"}>
            <ToolForm ws={ws} tool={tool} onChange={onChange} />
            <p className="mt-2 text-xs text-subtle">Use the organisation API key from Flagsmith, Organisation settings, API keys. Self-hosted: your API URL ends in /api/v1. Remove it to go back to the server&apos;s account. Every change is in the activity log.</p>
          </Block>
        )}
        {own && <div className="pt-1"><Button variant="ghost" onClick={() => setOpen(false)}>Done</Button></div>}
      </Drawer>
    </>
  );
}

/** FlagMesh marks the flags it changes Unhealthy (backup on) and Healthy (recovered) in Flagsmith
 *  through the project's "Webhook" Feature Health provider. Turning it on creates that provider. */
function FeatureHealthSwitch({ ws, fs, projectId, onChange }: {
  ws: string; fs: FlagsmithIntegrations; projectId: number; onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const health = fs.feature_health;
  const project = fs.projects.find((p) => p.id === projectId)?.name ?? "this project";
  const on = Boolean(health?.flagmesh);
  const turnOn = async () => {
    setBusy(true); setError(null);
    try { await api.addFeatureHealth(ws, projectId, "Webhook"); onChange(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not turn it on"); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <p className="text-muted">When a backup is applied, FlagMesh marks that flag <strong className="text-fg">Unhealthy</strong> in Flagsmith with a link to the incident, and <strong className="text-fg">Healthy</strong> again after recovery. Anyone looking at the flag in Flagsmith sees why it changed.</p>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={health === null || health?.error ? "unknown" : on ? "connected" : "off"} />
        <span className="text-xs text-muted">{health?.error ? `State unknown: ${health.error}` : on ? `On for ${project}` : `Off for ${project}`}</span>
        {!on && !health?.error && (
          <Button size="sm" variant="primary" disabled={busy} onClick={turnOn} className="ml-auto">
            <HeartPulse size={13} aria-hidden /> {busy ? "Turning on…" : "Turn on"}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-unavailable">{error}</p>}
    </div>
  );
}
