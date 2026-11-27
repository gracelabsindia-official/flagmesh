"use client";

import { useState, type ReactNode } from "react";

import { HealthBadge } from "@/components/ui/badges";
import { Dialog, Field, Input, Select } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { cx } from "@/lib/cx";
import { api, ApiError } from "@/services/api";
import type { Criticality, FlagsmithCatalog, Resource } from "@/types/api";

import { BackupFields, backupProblem, emptyBackup, toBackupInput } from "./BackupFields";

type FlagMode = "existing" | "new" | "none";

export const slug = (s: string, sep = "_") =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^${sep}+|${sep}+$`, "g"), "").slice(0, 100);

const CRIT: { id: Criticality; label: string }[] = [
  { id: "critical", label: "Critical: the business stops without it" },
  { id: "high", label: "High: customers notice right away" },
  { id: "medium", label: "Medium" },
  { id: "low", label: "Low" },
];

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{n}</span>
        <div><h3 className="text-sm font-semibold">{title}</h3>{hint && <p className="text-xs text-subtle">{hint}</p>}</div>
      </div>
      <div className="pl-7">{children}</div>
    </section>
  );
}

function Choice({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={checked} onClick={onClick}
      className={cx("rounded-lg border px-3 py-1.5 text-sm transition-colors",
        checked ? "border-accent bg-accent-soft font-medium text-fg" : "border-border text-muted hover:border-border-strong hover:text-fg")}>
      {children}
    </button>
  );
}

/** Register a feature in one go: its Flagsmith flag (existing or new), its services and a backup. */
export function NewFeatureDialog({ ws, open, onClose, onSaved, services, catalog, onCatalogChange }: {
  ws: string; open: boolean; onClose: () => void; onSaved: (key: string) => void;
  services: Resource[]; catalog: FlagsmithCatalog | null; onCatalogChange: () => void;
}) {
  const projects = catalog?.projects ?? [];
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyEdited, setKeyEdited] = useState(false);
  const [owner, setOwner] = useState("");
  const [crit, setCrit] = useState<Criticality>("high");
  const [mode, setMode] = useState<FlagMode>(projects.length ? "existing" : "none");
  const [projectId, setProjectId] = useState<number | null>(projects[0]?.id ?? null);
  const [flag, setFlag] = useState("");
  const [newOn, setNewOn] = useState(true);
  const [deps, setDeps] = useState<string[]>([]);
  const [withBackup, setWithBackup] = useState(true);
  const [backup, setBackup] = useState(emptyBackup());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const project = projects.find((p) => p.id === projectId) ?? null;
  const featureKey = keyEdited ? key : slug(name);
  const newFlagName = slug(name) || "new_flag";

  function toggleDep(k: string) {
    setDeps((d) => d.includes(k) ? d.filter((x) => x !== k) : [...d, k]);
    if (!backup.service) setBackup((b) => ({ ...b, service: k }));
  }

  async function save() {
    setError(null);
    if (!name.trim() || !/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(featureKey)) return setError("Give the feature a name (the key must start with a letter or digit).");
    if (mode === "existing" && !flag) return setError("Pick the Flagsmith flag, or choose “Not linked yet”.");
    if (withBackup && mode === "none") return setError("A backup switches a flag, so link or create one first, or untick the backup.");
    const problem = withBackup ? backupProblem(backup) : null;
    if (problem) return setError(problem);
    setSaving(true);
    try {
      let flagName = mode === "existing" ? flag : null;
      if (mode === "new" && projectId !== null) {
        const created = await api.createFlag(ws, { project_id: projectId, name: newFlagName, description: name.trim(), default_enabled: newOn });
        flagName = created.name;
        // If the next step fails, a retry links the flag that now exists instead of creating it twice.
        setMode("existing"); setFlag(created.name); onCatalogChange();
      }
      await api.setupFeature(ws, {
        feature: {
          key: featureKey, name: name.trim(), description: "", owner_team: owner.trim() || null, criticality: crit,
          flagsmith_project_id: flagName ? projectId : null, flagsmith_feature_name: flagName,
        },
        depends_on: deps,
        backups: withBackup ? [toBackupInput(backup, services)] : [],
      });
      onSaved(featureKey);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="New feature" wide
      footer={<>
        {error && <p role="alert" className="mr-auto self-center text-sm text-unavailable">{error}</p>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save feature"}</Button>
      </>}>
      <div className="space-y-6">
        <Section n={1} title="The feature" hint="Something your users rely on, like checkout or AI summaries.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="nf-name">
              <Input id="nf-name" autoFocus value={name} placeholder="e.g. AI summaries" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Key" htmlFor="nf-key" hint="Filled in from the name. Lowercase, used in the API.">
              <Input id="nf-key" value={featureKey} className="font-mono" onChange={(e) => { setKey(e.target.value); setKeyEdited(true); }} />
            </Field>
            <Field label="Owner team" htmlFor="nf-owner">
              <Input id="nf-owner" value={owner} placeholder="e.g. payments" onChange={(e) => setOwner(e.target.value)} />
            </Field>
            <Field label="How important is it?" htmlFor="nf-crit">
              <Select id="nf-crit" value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>
                {CRIT.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </Select>
            </Field>
          </div>
          <div className="mt-4 space-y-2">
            <p className="text-xs font-medium text-muted">Its flag in Flagsmith</p>
            <div role="radiogroup" aria-label="Flag" className="flex flex-wrap gap-2">
              <Choice checked={mode === "existing"} onClick={() => setMode("existing")}>Use an existing flag</Choice>
              <Choice checked={mode === "new"} onClick={() => setMode("new")}>Create a new flag</Choice>
              <Choice checked={mode === "none"} onClick={() => setMode("none")}>Not linked yet</Choice>
            </div>
            {mode !== "none" && !catalog?.configured && <p className="text-sm text-degraded">Flagsmith is not connected on this server, so flags can&apos;t be listed or created. Choose “Not linked yet”.</p>}
            {mode !== "none" && catalog?.error && <p className="text-sm text-degraded">Couldn&apos;t reach Flagsmith: {catalog.error}</p>}
            {mode !== "none" && projects.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {projects.length > 1 && (
                  <Field label="Flagsmith project" htmlFor="nf-proj">
                    <Select id="nf-proj" value={projectId ?? ""} onChange={(e) => { setProjectId(Number(e.target.value)); setFlag(""); }}>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  </Field>
                )}
                {mode === "existing" ? (
                  <Field label="Flag" htmlFor="nf-flag">
                    <Select id="nf-flag" value={flag} onChange={(e) => setFlag(e.target.value)}>
                      <option value="">Choose a flag…</option>
                      {project?.flags.map((f) => <option key={f.id} value={f.name}>{f.name}</option>)}
                    </Select>
                  </Field>
                ) : (
                  <Field label="New flag" htmlFor="nf-on" hint={<>Created in every environment of <b>{project?.name}</b> as <span className="font-mono">{newFlagName}</span>.</>}>
                    <label className="flex h-8 items-center gap-2 text-sm">
                      <input id="nf-on" type="checkbox" checked={newOn} onChange={(e) => setNewOn(e.target.checked)} className="accent-[var(--accent)]" />
                      Start with the flag on
                    </label>
                  </Field>
                )}
              </div>
            )}
          </div>
        </Section>

        <Section n={2} title="What it depends on" hint="Tick every service that would break this feature if it went down.">
          {services.length === 0 ? <p className="text-sm text-muted">No services yet. Add them on the Services page; you can link them later.</p> : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {services.map((s) => (
                <li key={s.key}>
                  <label className={cx("flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
                    deps.includes(s.key) ? "border-accent bg-accent-soft" : "border-border hover:border-border-strong")}>
                    <input type="checkbox" checked={deps.includes(s.key)} onChange={() => toggleDep(s.key)} className="accent-[var(--accent)]" />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <HealthBadge health={s.health} />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section n={3} title="Its backup" hint="The flag change that keeps users safe when a service fails. Applied only after a second person approves.">
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withBackup} onChange={(e) => setWithBackup(e.target.checked)} className="accent-[var(--accent)]" />
            Add a backup now
          </label>
          {withBackup && <BackupFields id="nf-b" draft={backup} onChange={setBackup} project={project}
            services={deps.length ? services.filter((s) => deps.includes(s.key)) : services} />}
        </Section>
      </div>
    </Dialog>
  );
}
