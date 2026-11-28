"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight, ExternalLink, Flag, HelpCircle, Plus, ShieldAlert, ShieldCheck, Upload } from "lucide-react";

import { Badge, CriticalityBadge, HealthBadge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Drawer } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { SearchBox } from "@/components/ui/filters";
import { Select } from "@/components/ui/forms";
import { Button, Mono, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import { logoForResource } from "@/lib/logos";
import { api } from "@/services/api";
import type { Fallback, Feature, FlagsmithCatalog, FlagsmithEnvironment, Health, Resource } from "@/types/api";

import { AskDialog, type AskPreset } from "../requests/AskDialog";
import { ImportFeatures } from "./ImportFeatures";
import { CostField, FeatureExposure, usd } from "./Money";
import { AskedFor, openFor, RequestBackup, RequestResource, WaitingBanner } from "./Nudge";
import { NewFeatureDialog } from "./NewFeatureDialog";
import { AddBackupDialog } from "./QuickDialogs";
import { AddDependency } from "./AddDependency";

const BAD: Health[] = ["compromised", "unavailable", "degraded"];
type View = "all" | "risk" | "bare" | "safe";
const VIEWS: { id: View; label: string; test: (r: Row) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "risk", label: "At risk now", test: (r) => r.atRisk },
  { id: "bare", label: "No backup", test: (r) => !r.backups.length },
  { id: "safe", label: "Protected", test: (r) => !r.atRisk && r.backups.length > 0 },
];

/** `stack`: everything underneath, vendors first (Summarizer -> Fireworks), for the logos. */
interface Row { f: Feature; deps: Resource[]; stack: Resource[]; backups: Fallback[]; atRisk: boolean }

/** Environments of the Flagsmith project that holds this feature's flag. */
function projectFor(f: Feature, catalog: FlagsmithCatalog | null) {
  if (!f.flagsmith_feature_name || !catalog) return undefined;
  return catalog.projects.find((p) => p.id === f.flagsmith_project_id)
    ?? catalog.projects.find((p) => p.flags.some((x) => x.name === f.flagsmith_feature_name));
}

/** The flag's page in Flagsmith's own UI, per environment; undefined when the address is unknown. */
type FsLink = ((envKey: string) => string) | undefined;
function fsLinkFor(f: Feature, catalog: FlagsmithCatalog | null, ui?: string): FsLink {
  const p = projectFor(f, catalog);
  const flag = f.flagsmith_feature_name;
  if (!ui || !p || !flag) return undefined;
  return (env) => `${ui}/project/${p.id}/environment/${env}/features?search=${encodeURIComponent(flag)}`;
}

const show = (v: unknown) => (typeof v === "string" ? `"${v}"` : JSON.stringify(v));

/** "Production: ON "fireworks" · changed 8h ago", straight from Flagsmith. */
function LiveState({ f, envs, link }: { f: Feature; envs: FlagsmithEnvironment[]; link: FsLink }) {
  const rows = envs.map((e) => ({ e, s: e.states.find((x) => x.flag === f.flagsmith_feature_name) })).filter((r) => r.s);
  if (!rows.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-subtle">Live in Flagsmith:</span>
      {rows.map(({ e, s }) => (
        <a key={e.key} href={link?.(e.key)} target="_blank" rel="noreferrer" title={link ? `Open ${e.name} in Flagsmith` : undefined}
          className={cx("inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2/60 px-2 py-0.5", link && "hover:border-accent")}>
          {e.name}
          <b className={s!.enabled ? "text-healthy" : "text-muted"}>{s!.enabled ? "ON" : "OFF"}</b>
          {s!.value !== null && s!.value !== undefined && s!.value !== "" && <span className="font-mono">{show(s!.value)}</span>}
          {s!.updated_at && <span className="text-subtle">· changed {relTime(s!.updated_at)}</span>}
          {link && <ExternalLink size={10} aria-hidden className="text-subtle" />}
        </a>
      ))}
    </div>
  );
}

/** "When Fireworks fails → set the flag to "openai" in Production." */
function BackupLine({ b, services, flag, envs }: { b: Fallback; services: Resource[]; flag: string | null; envs: FlagsmithEnvironment[] }) {
  const svc = services.find((s) => s.id === b.mitigates_resource_id);
  const now = envs.find((e) => e.key === b.environment_key)?.states.find((x) => x.flag === flag);
  const change = b.action_type === "disable" ? "turn it off" : b.action_type === "enable" ? "turn it on"
    : <>set it to <Mono>{JSON.stringify(b.target_value)}</Mono></>;
  return (
    <li className="rounded-lg bg-surface-2/70 px-3 py-2 text-sm">
      <p>
        <span className="text-muted">When</span> {svc ? <b className="font-medium">{svc.name}</b> : "a dependency"} <span className="text-muted">fails</span>
        <ArrowRight size={13} className="mx-1 inline text-subtle" aria-hidden />
        {flag ? <Mono>{flag}</Mono> : "the flag"}: {change}
        <span className="text-muted"> in {b.environment_name || <Mono>{b.environment_key}</Mono>}</span>
        {now && <span className="ml-1 text-xs text-subtle">(now {now.enabled ? "ON" : "OFF"}{b.action_type === "set_value" && now.value != null ? ` ${show(now.value)}` : ""})</span>}
      </p>
      <p className="mt-0.5 text-xs text-subtle">Users see: {b.expected_behavior}</p>
    </li>
  );
}

function Verdict({ row }: { row: Row }) {
  if (row.atRisk) return <Badge tone="unavailable" icon={<ShieldAlert size={12} aria-hidden />}>At risk now</Badge>;
  if (!row.backups.length) return <Badge tone="degraded" icon={<ShieldAlert size={12} aria-hidden />}>No backup</Badge>;
  return <Badge tone="healthy" icon={<ShieldCheck size={12} aria-hidden />}>Protected</Badge>;
}

const DOT: Record<Health, string> = { healthy: "bg-healthy", degraded: "bg-degraded", unavailable: "bg-unavailable", compromised: "bg-compromised", unknown: "bg-unknown" };

/** One feature as a card: what it is, whether it is safe, and what it leans on. Click for the detail. */
function FeatureTile({ row, asked, onOpen }: { row: Row; asked: boolean; onOpen: () => void }) {
  const { f, deps, stack, backups } = row;
  return (
    <li>
      <button type="button" onClick={onOpen}
        className="flex h-full w-full flex-col rounded-2xl border border-border bg-surface p-4 text-left shadow-1 transition-all hover:-translate-y-px hover:border-border-strong hover:shadow-2">
        <div className="flex items-start justify-between gap-2">
          {deps.length ? (
            <span className="flex -space-x-2" aria-hidden>
              {stack.slice(0, 4).map((d) => <BrandTile key={d.id} size="sm" logo={logoForResource(d.key, d.name)} name={d.name} className="ring-2 ring-surface" />)}
            </span>
          ) : (
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-surface-2 text-subtle"><Flag size={16} aria-hidden /></span>
          )}
          <span className="flex flex-col items-end gap-1"><Verdict row={row} />{asked && <Badge tone="accent">Requested</Badge>}</span>
        </div>
        <h3 className="mt-3 truncate font-semibold">{f.name}</h3>
        <p className="truncate font-mono text-xs text-subtle">{f.flagsmith_feature_name ?? "no flag linked"}</p>
        <div className="mt-3 flex min-h-6 flex-wrap items-center gap-1.5">
          {deps.length === 0 ? <span className="text-xs text-unknown">Nothing declared</span> : deps.slice(0, 2).map((d) => (
            <span key={d.id} className="inline-flex max-w-[9rem] items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
              <span className={cx("size-1.5 shrink-0 rounded-full", DOT[d.health])} aria-hidden /><span className="truncate">{d.name}</span>
              <span className="sr-only">({d.health})</span>
            </span>
          ))}
          {deps.length > 2 && <span className="text-xs text-subtle">+{deps.length - 2}</span>}
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs text-subtle">
          <CriticalityBadge value={f.criticality} />
          {f.hour_cost != null && <span className="tnum font-medium text-fg" title="What an hour down costs">{usd(f.hour_cost)}/h</span>}
          <span>{backups.length} backup{backups.length === 1 ? "" : "s"}</span>
        </div>
      </button>
    </li>
  );
}

function FeatureDetail({ row, services, envs, link, extra }: { row: Row; services: Resource[]; envs: FlagsmithEnvironment[]; link: FsLink; extra?: ReactNode }) {
  const { f, deps, backups } = row;
  return (
    <div className="space-y-6">
      {extra}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        <span className="font-mono">{f.key}</span>
        <span className="inline-flex items-center gap-1"><Flag size={11} aria-hidden />{f.flagsmith_feature_name ? <span className="font-mono">{f.flagsmith_feature_name}</span> : <span className="text-degraded">no flag linked</span>}</span>
        {link && envs[0] && <a className="inline-flex items-center gap-1 font-medium text-accent hover:underline" href={link(envs[0].key)} target="_blank" rel="noreferrer">Open in Flagsmith <ExternalLink size={11} aria-hidden /></a>}
        <span>{f.owner_team ? `Owned by ${f.owner_team}` : <span className="text-degraded">No owner</span>}</span>
      </div>
      <section>
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">Depends on</h3>
        {deps.length === 0 ? <Badge tone="unknown">Nothing declared</Badge> : (
          <ul className="relative space-y-2 border-l-2 border-border pl-4">
            {deps.map((d) => (
              <li key={d.id} className="relative flex items-center justify-between gap-2 rounded-lg bg-surface-2/70 px-3 py-2">
                <span aria-hidden className="absolute -left-4 top-1/2 h-0.5 w-4 bg-border" />
                <span className="flex min-w-0 items-center gap-2.5"><BrandTile size="sm" logo={logoForResource(d.key, d.name)} name={d.name} />
                  <span className="min-w-0"><span className="block truncate font-medium">{d.name}</span><span className="text-xs text-subtle">{d.kind.replace(/_/g, " ")}</span></span></span>
                <HealthBadge health={d.health} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">Backups</h3>
        {backups.length === 0 ? (
          <p className="rounded-lg bg-degraded-soft p-3 text-degraded">No backup yet. If a dependency fails, there is nothing safe to switch to.</p>
        ) : (
          <ul className="space-y-1.5">{backups.map((b) => <BackupLine key={b.id} b={b} services={services} flag={f.flagsmith_feature_name} envs={envs} />)}</ul>
        )}
      </section>
      <LiveState f={f} envs={envs} link={link} />
    </div>
  );
}

export function FeaturesPage({ ws }: { ws: string }) {
  const data = useApi(async () => {
    const [features, resources, graph, fallbacks, me] = await Promise.all([
      api.features(ws), api.resources(ws), api.graph(ws), api.fallbacks(ws), api.me(ws)]);
    return { features, resources, graph, fallbacks, me };
  }, [ws]);
  const canWrite = !!data.data?.me.permissions.includes("registry.write");
  const canCost = !!data.data?.me.permissions.includes("cost.write");
  const reqs = useApi(() => api.teamRequests(ws, "open"), [ws], { pollMs: 30000 });
  const [importing, setImporting] = useState(false);
  const [preset, setPreset] = useState<AskPreset | null>(null);
  const catalog = useApi(() => api.flagsmithCatalog(ws), [ws], { pollMs: 60000 });
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("all");
  const [crit, setCrit] = useState("all");
  const [asking, setAsking] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [backupFor, setBackupFor] = useState<Row | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => {
    if (!data.data) return [];
    const { features, resources, graph, fallbacks } = data.data;
    const byId = new Map(resources.map((r) => [r.id, r]));
    return features.map((f) => {
      const deps = graph.edges.filter((e) => e.source === f.id).map((e) => byId.get(e.target)).filter((r): r is Resource => !!r);
      const under = deps.flatMap((d) => graph.edges.filter((e) => e.source === d.id).map((e) => byId.get(e.target))).filter((r): r is Resource => !!r);
      const stack = [...new Map([...under, ...deps].map((r) => [r.id, r])).values()]
        .sort((a, b) => Number(!logoForResource(a.key, a.name)) - Number(!logoForResource(b.key, b.name)));
      return { f, deps, stack, backups: fallbacks.filter((b) => b.feature_id === f.id), atRisk: deps.some((d) => BAD.includes(d.health)) };
    }).sort((a, b) => Number(b.atRisk) - Number(a.atRisk));
  }, [data.data]);

  const test = VIEWS.find((v) => v.id === view)!.test;
  const shown = rows.filter((r) => test(r) && (crit === "all" || r.f.criticality === crit)
    && [r.f.name, r.f.key, r.f.owner_team ?? "", r.f.flagsmith_feature_name ?? ""].some((s) => s.toLowerCase().includes(q.toLowerCase())));
  const covered = rows.filter((r) => r.backups.length > 0).length;
  const pager = usePager(shown, 12);
  const opened = rows.find((r) => r.f.id === openId) ?? null;

  return (
    <div>
      <PageHeader title="Features"
        help="What your users rely on, the services each one needs, and the backup flag change that keeps it safe when one of them fails."
        actions={canWrite ? <>
          <Button onClick={() => setImporting(true)}><Upload size={15} aria-hidden /> Import</Button>
          <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New feature</Button>
        </> : <>
          <Button onClick={() => setAsking("")}><HelpCircle size={15} aria-hidden /> Ask</Button>
          <Button variant="primary" onClick={() => setPreset({ kind: "backup", about: "feature" })}><ShieldCheck size={15} aria-hidden /> Request a backup</Button>
        </>} />
      {canWrite && <WaitingBanner ws={ws} reqs={reqs.data} kinds={["backup", "dependency"]} type="feature" />}
      {data.data && data.data.features.length > 0 && (canCost || data.data.features.some((f) => f.hour_cost != null)) && <FeatureExposure features={data.data.features} fallbacks={data.data.fallbacks} />}
      {rows.length > 0 && (
        <div className="mb-4 space-y-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${covered} of ${rows.length} features have a backup`}>
              <span className="bg-healthy" style={{ width: `${(covered / rows.length) * 100}%` }} />
              <span className="bg-degraded" style={{ width: `${((rows.length - covered) / rows.length) * 100}%` }} />
            </span>
            <span className="shrink-0 text-muted"><b className="text-fg">{covered}</b> of {rows.length} have a backup</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}
                className={cx("h-8 rounded-full border px-3 text-xs font-medium", view === v.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:bg-surface-2")}>
                {v.label} <span className="tnum text-subtle">{rows.filter(v.test).length}</span>
              </button>
            ))}
            <Select aria-label="Criticality" className="w-40!" value={crit} onChange={(e) => setCrit(e.target.value)}>
              <option value="all">Any criticality</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </Select>
            <SearchBox value={q} onChange={setQ} placeholder="Search features" />
          </div>
        </div>
      )}
      <AsyncBlock state={data} isEmpty={(d) => d.features.length === 0}
        empty={<EmptyState title="No features yet"
          action={canWrite ? <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> Add your first feature</Button> : undefined}>
          Add a feature, tick the services it needs, and give it a backup. That&apos;s all FlagMesh needs to protect it.
        </EmptyState>}>
        {(d) => (
          <>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {pager.slice.map((row) => <FeatureTile key={row.f.id} row={row} asked={openFor(reqs.data, "feature", row.f.key, "backup").length > 0} onOpen={() => setOpenId(row.f.id)} />)}
            </ul>
            {shown.length === 0 && <p className="py-8 text-center text-sm text-muted">No features match these filters.</p>}
            <Pager {...pager} noun="features" />
            <Drawer open={Boolean(opened)} onClose={() => setOpenId(null)} title={opened?.f.name ?? ""}
              subtitle={opened ? <span className="inline-flex flex-wrap items-center gap-2"><Verdict row={opened} /><CriticalityBadge value={opened.f.criticality} /></span> : undefined}
              footer={opened ? <div className="flex w-full flex-wrap justify-end gap-2">
                <Button onClick={() => setAsking(opened.f.key)}><HelpCircle size={14} aria-hidden /> Ask</Button>
                {canWrite && <RequestResource type="feature" k={opened.f.key} onAsk={setPreset} />}
                {canWrite && opened.f.flagsmith_feature_name && <Button variant="primary" onClick={() => setBackupFor(opened)}><Plus size={14} aria-hidden /> Add backup</Button>}
                {!canWrite && <RequestBackup type="feature" k={opened.f.key} reqs={reqs.data} onAsk={setPreset} kind={opened.backups.length ? "dependency" : "backup"} />}
              </div> : undefined}>
              {opened && <FeatureDetail row={opened} services={d.resources} envs={projectFor(opened.f, catalog.data)?.environments ?? []}
                link={fsLinkFor(opened.f, catalog.data, data.data?.me.integrations.flagsmith.ui_url)}
                extra={<>
                  {canWrite && <AskedFor ws={ws} type="feature" k={opened.f.key} reqs={reqs.data} />}
                  {canWrite && <AddDependency ws={ws} featureKey={opened.f.key} services={d.resources} linked={opened.deps.map((x) => x.id)} onAdded={data.reload} />}
                  <CostField key={opened.f.id} label="An hour down costs" unit="/ hour" value={opened.f.hour_cost} canEdit={canCost}
                    onSave={async (v) => { await api.setFeatureCost(ws, opened.f.key, v); data.reload(); }} />
                </>} />}
            </Drawer>
          </>
        )}
      </AsyncBlock>

      <AskDialog ws={ws} open={asking !== null} onClose={() => setAsking(null)} onDone={() => setAsking(null)}
        preset={{ kind: canWrite ? "backup" : "question", about: "feature", key: asking || undefined }} />
      <AskDialog ws={ws} open={preset !== null} onClose={() => setPreset(null)} onDone={() => { setPreset(null); reqs.reload(); }} preset={preset ?? undefined} />
      {importing && data.data && <ImportFeatures ws={ws} features={data.data.features} catalog={catalog.data ?? null} onClose={() => setImporting(false)} onDone={data.reload} />}
      {creating && data.data && (
        <NewFeatureDialog ws={ws} open onClose={() => setCreating(false)} services={data.data.resources}
          catalog={catalog.data ?? null} onCatalogChange={catalog.reload}
          onSaved={() => { setCreating(false); data.reload(); }} />
      )}
      {backupFor && data.data && (
        <AddBackupDialog ws={ws} feature={backupFor.f} catalog={catalog.data ?? null}
          services={backupFor.deps.length ? backupFor.deps : data.data.resources}
          onClose={() => setBackupFor(null)} onSaved={() => { setBackupFor(null); data.reload(); }} />
      )}
    </div>
  );
}
