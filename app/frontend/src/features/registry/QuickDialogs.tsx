"use client";

import { useState } from "react";

import { Dialog, Field, Input, Select } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { api, ApiError } from "@/services/api";
import { RESOURCE_KINDS, type Criticality, type Feature, type FlagsmithCatalog, type Resource, type ResourceKind } from "@/types/api";

import { BackupFields, backupProblem, emptyBackup, toBackupInput } from "./BackupFields";
import { slug } from "./NewFeatureDialog";

export const KIND_LABEL: Record<ResourceKind, string> = {
  service: "Internal service", vendor_api: "Vendor API", ai_provider: "AI provider", data_pipeline: "Data pipeline",
  dataset: "Dataset", database: "Database", cloud_service: "Cloud service", identity_provider: "Identity provider",
  infrastructure: "Infrastructure", third_party_script: "Third-party script",
};

function Footer({ error, saving, onClose, onSave, label }: {
  error: string | null; saving: boolean; onClose: () => void; onSave: () => void; label: string;
}) {
  return <>
    {error && <p role="alert" className="mr-auto self-center text-sm text-unavailable">{error}</p>}
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button variant="primary" onClick={onSave} disabled={saving}>{saving ? "Saving…" : label}</Button>
  </>;
}

/** Add one backup to an existing feature. */
export function AddBackupDialog({ ws, feature, services, catalog, onClose, onSaved }: {
  ws: string; feature: Feature; services: Resource[]; catalog: FlagsmithCatalog | null;
  onClose: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState(emptyBackup(services[0]?.key ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const projects = catalog?.projects ?? [];
  const project = projects.find((p) => p.id === feature.flagsmith_project_id) ?? projects[0] ?? null;

  async function save() {
    const problem = backupProblem(draft);
    if (problem) return setError(problem);
    setSaving(true); setError(null);
    try { await api.addBackup(ws, feature.key, toBackupInput(draft, services)); onSaved(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save. Try again."); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open onClose={onClose} title={`Backup for ${feature.name}`}
      footer={<Footer error={error} saving={saving} onClose={onClose} onSave={save} label="Save backup" />}>
      <p className="mb-4 text-sm text-muted">
        Changes flag <span className="font-mono text-fg">{feature.flagsmith_feature_name}</span>. It runs only during an incident, after a second person approves.
      </p>
      <BackupFields id="ab" draft={draft} onChange={setDraft} services={services} project={project} />
    </Dialog>
  );
}

/** Register a service, vendor or provider that features depend on. */
export function AddServiceDialog({ ws, onClose, onSaved }: { ws: string; onClose: () => void; onSaved: (key: string) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ResourceKind>("vendor_api");
  const [owner, setOwner] = useState("");
  const [crit, setCrit] = useState<Criticality>("high");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const key = slug(name, "-");

  async function save() {
    if (!key) return setError("Give the service a name.");
    setSaving(true); setError(null);
    try {
      await api.createResource(ws, { key, name: name.trim(), kind, owner_team: owner.trim() || null, criticality: crit });
      onSaved(key);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save. Try again."); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open onClose={onClose} title="Add a service"
      footer={<Footer error={error} saving={saving} onClose={onClose} onSave={save} label="Add service" />}>
      <p className="mb-4 text-sm text-muted">Anything your features rely on: your own services, vendors, AI providers, databases. Its health starts as unknown until an alert or check reports in.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="as-name" hint={key ? <>Key: <span className="font-mono">{key}</span></> : undefined}>
          <Input id="as-name" autoFocus value={name} placeholder="e.g. Stripe" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Type" htmlFor="as-kind">
          <Select id="as-kind" value={kind} onChange={(e) => setKind(e.target.value as ResourceKind)}>
            {RESOURCE_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Owner team" htmlFor="as-owner"><Input id="as-owner" value={owner} placeholder="e.g. platform" onChange={(e) => setOwner(e.target.value)} /></Field>
        <Field label="How important is it?" htmlFor="as-crit">
          <Select id="as-crit" value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>
            <option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
