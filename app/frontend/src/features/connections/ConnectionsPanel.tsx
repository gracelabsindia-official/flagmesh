"use client";

import { useState, type ReactNode } from "react";
import { ArrowRight, KeyRound, Workflow } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { Select } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { NotInYourRole, WhoCan } from "@/features/governance/people";
import { cx } from "@/lib/cx";
import { api, type FlagsmithIntegration, type FlagsmithIntegrations, type ToolConnection } from "@/services/api";

import { Block, FeatureHealthForm, FlagsmithForm, SourceSetup, ToolForm } from "./ConnectionDetail";
import { FlagsmithAccount } from "./FlagsmithAccount";
import { StatusBadge, type Status } from "./parts";
import { SOURCES } from "./sources";

type Group = "all" | "data" | "monitoring" | "analytics" | "team";
const GROUPS: { id: Group; label: string }[] = [
  { id: "all", label: "All" }, { id: "data", label: "Data pipelines" }, { id: "monitoring", label: "Monitoring and alerts" },
  { id: "analytics", label: "Analytics" }, { id: "team", label: "Team" },
];

/** One card per tool. Each tool can have up to four parts, all set up from the same drawer. */
interface Tool {
  id: string; name: string; logo?: string; group: Exclude<Group, "all">; blurb: string; isNew?: boolean;
  reads?: string[];      // FlagMesh calls the tool (URL + token)
  alerts?: string[];     // the tool sends alerts to FlagMesh
  flagsmith?: string;    // Flagsmith sends flag changes to the tool (its own integration)
  health?: boolean;      // the tool's alerts mark flags unhealthy in Flagsmith (Feature Health)
  tab?: string;          // set up on another Settings tab
}

const CATALOG: Tool[] = [
  { id: "airflow", name: "Apache Airflow", logo: "airflow", group: "data", isNew: true, reads: ["airflow"], alerts: ["airflow"], blurb: "Failed DAGs mark the pipeline down; features fed by it switch to their backup." },
  { id: "datahub", name: "DataHub", logo: "datahub", group: "data", isNew: true, reads: ["datahub"], alerts: ["datahub"], blurb: "Dataset incidents and failed assertions mark the data down." },
  { id: "prometheus", name: "Prometheus", logo: "prometheus", group: "monitoring", reads: ["prometheus", "alertmanager"], alerts: ["alertmanager"], health: true, blurb: "Alerts open incidents and mark flags unhealthy in Flagsmith." },
  { id: "grafana", name: "Grafana", logo: "grafana", group: "monitoring", reads: ["grafana"], alerts: ["grafana"], flagsmith: "grafana", blurb: "Alerts open incidents; flag changes show as annotations." },
  { id: "datadog", name: "Datadog", logo: "datadog", group: "monitoring", alerts: ["datadog"], flagsmith: "datadog", blurb: "Monitors open incidents; flag changes go to the event stream." },
  { id: "new-relic", name: "New Relic", logo: "newrelic", group: "monitoring", flagsmith: "new-relic", blurb: "Flag changes become deployment markers." },
  { id: "dynatrace", name: "Dynatrace", logo: "dynatrace", group: "monitoring", flagsmith: "dynatrace", blurb: "Flag changes become events on matching entities." },
  { id: "sentry", name: "Sentry", logo: "sentry", group: "monitoring", flagsmith: "sentry", blurb: "Flag changes appear in Sentry's change tracking." },
  { id: "pagerduty", name: "PagerDuty", logo: "pagerduty", group: "monitoring", alerts: ["pagerduty"], blurb: "Triggered incidents open incidents in FlagMesh." },
  { id: "opsgenie", name: "Opsgenie", logo: "opsgenie", group: "monitoring", alerts: ["opsgenie"], blurb: "Created alerts open incidents in FlagMesh." },
  { id: "incident_io", name: "incident.io", logo: "incident_io", group: "monitoring", alerts: ["incident_io"], blurb: "Declared incidents open incidents in FlagMesh." },
  { id: "webhooks", name: "Webhooks", logo: "webhook", group: "monitoring", alerts: ["webhook"], flagsmith: "webhooks", blurb: "Signed alerts in from anything; flag changes out to any URL." },
  { id: "amplitude", name: "Amplitude", logo: "amplitude", group: "analytics", flagsmith: "amplitude", blurb: "Flag values on every user, for experiment analysis." },
  { id: "segment", name: "Segment", logo: "segment", group: "analytics", flagsmith: "segment", blurb: "Flag values sent as user traits." },
  { id: "mixpanel", name: "Mixpanel", logo: "mixpanel", group: "analytics", flagsmith: "mixpanel", blurb: "Flag values on every user profile." },
  { id: "heap", name: "Heap", logo: "heap", group: "analytics", flagsmith: "heap", blurb: "Flag values as user properties." },
  { id: "rudderstack", name: "RudderStack", logo: "rudderstack", group: "analytics", flagsmith: "rudderstack", blurb: "Flag values sent as user traits." },
  { id: "slack", name: "Slack", logo: "slack", group: "team", flagsmith: "slack", tab: "slack", blurb: "Approve backups from a channel; flag change messages." },
  { id: "sso", name: "Single sign-on", logo: "microsoft", group: "team", tab: "sign-in", blurb: "Entra ID, Google, Okta or any OIDC provider." },
];

const RANK: Status[] = ["failing", "connected", "received", "unknown", "ready", "quiet", "off", "loading"];
const worst = (xs: Status[]) => (xs.length ? RANK.find((r) => xs.includes(r))! : "off");

function Tile({ t, status, parts, onOpen }: { t: Tool; status: Status; parts: string[]; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-left shadow-1 transition-all hover:-translate-y-px hover:border-border-strong hover:shadow-2">
      <div className="flex items-center gap-2.5">
        <BrandTile size="sm" logo={t.logo} icon={t.logo ? undefined : KeyRound} />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.name}</span>
        {t.isNew && <span className="rounded-sm bg-accent px-1 text-[10px] font-semibold uppercase text-accent-fg">New</span>}
      </div>
      <p className="line-clamp-1 text-xs text-muted" title={t.blurb}>{t.blurb}</p>
      <div className="mt-auto flex items-center justify-between gap-2">
        <StatusBadge status={status} />
        <span className="truncate text-[11px] text-subtle" title={parts.join(" · ")}>{parts.length} part{parts.length === 1 ? "" : "s"}</span>
      </div>
    </button>
  );
}

export function ConnectionsPanel({ ws, openTab }: { ws: string; openTab?: (tab: string) => void }) {
  const me = useApi(() => api.me(ws), [ws]);
  const admin = me.data?.permissions.includes("workspace.admin");
  const conns = useApi(() => (admin ? api.connections(ws) : Promise.resolve(null)), [ws, admin]);
  const [sel, setSel] = useState<{ project?: number; env?: string }>({});
  const fs = useApi(() => (admin ? api.flagsmithIntegrations(ws, sel.project, sel.env) : Promise.resolve(null)), [ws, admin, sel.project, sel.env]);
  const providers = useApi(() => api.authProviders(), []);
  const [group, setGroup] = useState<Group>("all");
  const [open, setOpen] = useState<string | null>(null);

  if (me.data && !admin) {
    return (
      <NotInYourRole title="Connections are set up for you">
        <WhoCan ws={ws} perm="workspace.admin" does="connect Prometheus, Airflow, DataHub and Flagsmith" />
      </NotInYourRole>
    );
  }

  const fsd: FlagsmithIntegrations | null = fs.data ?? null;
  const tool = (k: string) => conns.data?.tools.find((x) => x.kind === k);
  const seen = (s: string) => conns.data?.intake.find((i) => i.source === s);
  const fsItem = (id?: string): FlagsmithIntegration | undefined => (id ? fsd?.integrations.find((i) => i.id === id) : undefined);
  const sso = providers.data?.providers.filter((p) => p.configured).length ?? 0;

  const statusOf = (t: Tool): Status => {
    const parts: Status[] = [];
    if (t.reads || t.alerts) {
      if (!conns.data) return "loading";
      const ts = (t.reads ?? []).map(tool).filter(Boolean) as ToolConnection[];
      if (ts.some((x) => x.last_check_ok === false)) parts.push("failing");
      else if (ts.some((x) => x.connected && x.last_check_ok)) parts.push("connected");
      else if (ts.some((x) => x.connected)) parts.push("unknown");
      if ((t.alerts ?? []).some((s) => seen(s)?.last_received_at)) parts.push("received");
    }
    const f = fsItem(t.flagsmith);
    if (f) parts.push(f.state === "connected" ? "connected" : f.state === "off" ? "off" : "unknown");
    if (t.health && fsd?.feature_health) parts.push(fsd.feature_health.state === "connected" ? "connected" : fsd.feature_health.state === "off" ? "off" : "unknown");
    if (t.id === "sso") return providers.data ? (sso ? "connected" : "off") : "loading";
    if (t.id === "slack" && !parts.includes("connected")) return "ready";
    const hit = parts.filter((p) => p !== "off");
    return hit.length ? worst(hit) : "off";
  };
  const partsOf = (t: Tool) => [
    t.alerts && "Alerts in", t.reads && "Health checks", t.flagsmith && fsItem(t.flagsmith) && "Flag changes out", t.health && "Flag health", t.tab && "Settings",
  ].filter(Boolean) as string[];

  // A tool that only works through Flagsmith needs a Flagsmith connection to show.
  const tools = CATALOG.filter((t) => t.reads || t.alerts || t.tab || fsItem(t.flagsmith));
  const shown = tools.filter((t) => group === "all" || t.group === group);
  const current = tools.find((t) => t.id === open) ?? null;
  const live = tools.filter((t) => ["connected", "received"].includes(statusOf(t))).length;
  const ctx = { project: fsd?.project_id ?? 0, env: fsd?.environment_key ?? null };
  const project = fsd?.projects.find((p) => p.id === fsd.project_id);

  const picker = fsd?.configured && project ? (
    <div className="mb-3 grid gap-2 sm:grid-cols-2">
      <Select aria-label="Flagsmith project" value={fsd.project_id} onChange={(e) => setSel({ project: Number(e.target.value) })}>
        {fsd.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <Select aria-label="Flagsmith environment" value={fsd.environment_key ?? ""} onChange={(e) => setSel((s) => ({ ...s, env: e.target.value }))}>
        {project.environments.map((e) => <option key={e.key} value={e.key}>{e.name}</option>)}
      </Select>
    </div>
  ) : null;

  let body: ReactNode = null;
  if (current) {
    const f = fsItem(current.flagsmith);
    body = (
      <>
        {current.group === "data" && (
          <Block title="How it works">
            <ol className="grid gap-2 sm:grid-cols-2">
              {["The pipeline or dataset breaks", "FlagMesh opens an incident on it", "Features fed by it switch to backups after approval", "Flagsmith Feature Health marks those flags unhealthy"].map((s, i) => (
                <li key={s} className="flex gap-2 rounded-lg bg-surface-2 p-2.5 text-xs"><span className="font-semibold text-accent">{i + 1}</span>{s}</li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-subtle">Also works without FlagMesh, straight into Flagsmith Feature Health. Code in <span className="font-mono">contrib/</span>.</p>
          </Block>
        )}
        {current.alerts?.map((s) => {
          const src = SOURCES.find((x) => x.id === s);
          return src ? <Block key={s} title="1 · Alerts into FlagMesh"><SourceSetup ws={ws} src={src} seen={seen(s)} /></Block> : null;
        })}
        {current.reads?.map((k) => {
          const t = tool(k);
          return t ? <Block key={k} title={`2 · FlagMesh checks ${t.name}`}><ToolForm ws={ws} tool={t} onChange={conns.reload} /></Block> : null;
        })}
        {f && (
          <Block title={`3 · Flagsmith sends flag changes · per ${f.scope}`}>
            {picker}
            {f.error && <p className="mb-2 text-xs text-subtle">State unknown: {f.error}</p>}
            <FlagsmithForm ws={ws} item={f} ctx={ctx} onChange={fs.reload} />
          </Block>
        )}
        {current.health && fsd?.configured && (
          <Block title="3 · Mark flags unhealthy in Flagsmith">
            <p className="mb-3 text-muted">Alerts labelled <span className="font-mono text-xs">flagsmith_feature</span> mark that flag unhealthy inside Flagsmith. FlagMesh also posts there when it applies a backup.</p>
            <FeatureHealthForm ws={ws} projectId={ctx.project} providers={fsd.feature_health?.providers ?? []} onChange={fs.reload} />
          </Block>
        )}
        {current.tab && (
          <Button variant="primary" onClick={() => { setOpen(null); openTab?.(current.tab!); }}>Open {current.name} settings <ArrowRight size={14} aria-hidden /></Button>
        )}
      </>
    );
  }

  return (
    <div>
      {conns.data && <FlagsmithAccount ws={ws} tool={tool("flagsmith")} fs={fsd} onChange={() => { conns.reload(); fs.reload(); }} />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
          {GROUPS.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={group === g.id} onClick={() => setGroup(g.id)}
              className={cx("h-8 rounded-full border px-3 text-xs font-medium transition-colors",
                group === g.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:border-border-strong hover:text-fg")}>
              {g.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-subtle lg:ml-auto">
          <span className="tnum font-semibold text-fg">{live}</span> of {tools.length} live
          {fs.data && !fsd?.configured && <> · Flagsmith&apos;s own integrations appear once its account is connected</>}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {shown.map((t) => <Tile key={t.id} t={t} status={statusOf(t)} parts={partsOf(t)} onOpen={() => setOpen(t.id)} />)}
      </div>
      <Drawer open={Boolean(current)} onClose={() => setOpen(null)} title={current?.name ?? ""}
        icon={current ? <BrandTile logo={current.logo} icon={Workflow} /> : undefined}
        subtitle={current ? <span className="inline-flex flex-wrap items-center gap-2">{current.blurb} <StatusBadge status={statusOf(current)} /></span> : undefined}>
        {body}
      </Drawer>
    </div>
  );
}
