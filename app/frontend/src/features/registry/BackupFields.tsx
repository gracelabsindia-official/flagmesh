"use client";

import { Field, Input, Select, Textarea } from "@/components/ui/forms";
import type { BackupInput, FallbackType, FlagsmithProject, Resource } from "@/types/api";

/** Editable state of one backup plan. `value` is raw text; it is parsed on submit. */
export interface BackupDraft {
  service: string; env: string; envName: string; action: FallbackType; value: string; behavior: string;
}

export const emptyBackup = (service = ""): BackupDraft =>
  ({ service, env: "", envName: "", action: "disable", value: "", behavior: "" });

const ACTIONS: { id: FallbackType; label: string }[] = [
  { id: "disable", label: "Turn the flag off" },
  { id: "enable", label: "Turn the flag on" },
  { id: "set_value", label: "Change its value" },
];

/** Numbers, booleans, JSON stay typed; anything else is a string. */
function parseValue(raw: string): unknown {
  const t = raw.trim();
  try { return JSON.parse(t); } catch { return t; }
}

export function backupProblem(d: BackupDraft): string | null {
  if (!d.env.trim()) return "Choose the environment the backup applies to.";
  if (d.action === "set_value" && !d.value.trim()) return "Enter the value to switch to.";
  if (d.behavior.trim().length < 10) return "Describe what users see once the backup is on (10+ characters).";
  return null;
}

export function toBackupInput(d: BackupDraft, services: Resource[]): BackupInput {
  const svc = services.find((s) => s.key === d.service);
  const verb = d.action === "disable" ? "Turn off" : d.action === "enable" ? "Turn on" : `Set to ${d.value.trim()}`;
  return {
    name: svc ? `${verb} when ${svc.name} fails` : verb,
    environment_key: d.env.trim(),
    environment_name: d.envName,
    action_type: d.action,
    target_value: d.action === "set_value" ? parseValue(d.value) : null,
    expected_behavior: d.behavior.trim(),
    mitigates_resource_key: d.service || null,
  };
}

/**
 * "When <service> fails, in <environment>, <turn off | turn on | set value>, and users see …".
 * Environments come from Flagsmith when connected; otherwise the environment key is typed.
 */
export function BackupFields({ id, draft, onChange, services, project }: {
  id: string; draft: BackupDraft; onChange: (d: BackupDraft) => void;
  services: Resource[]; project: FlagsmithProject | null;
}) {
  const set = (patch: Partial<BackupDraft>) => onChange({ ...draft, ...patch });
  const envs = project?.environments ?? [];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="When this service fails" htmlFor={`${id}-svc`} hint={services.length ? undefined : "Add services first to tie the backup to one."}>
        <Select id={`${id}-svc`} value={draft.service} onChange={(e) => set({ service: e.target.value })}>
          <option value="">Any of its services</option>
          {services.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="In environment" htmlFor={`${id}-env`} hint={envs.length ? undefined : "The Flagsmith environment key."}>
        {envs.length ? (
          <Select id={`${id}-env`} value={draft.env} required
            onChange={(e) => set({ env: e.target.value, envName: envs.find((x) => x.key === e.target.value)?.name ?? "" })}>
            <option value="">Choose…</option>
            {envs.map((e) => <option key={e.key} value={e.key}>{e.name}</option>)}
          </Select>
        ) : (
          <Input id={`${id}-env`} value={draft.env} required placeholder="e.g. 7whjA83VUz3tPJWV" onChange={(e) => set({ env: e.target.value, envName: "" })} />
        )}
      </Field>
      <Field label="Switch the flag to" htmlFor={`${id}-act`}>
        <Select id={`${id}-act`} value={draft.action} onChange={(e) => set({ action: e.target.value as FallbackType })}>
          {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </Select>
      </Field>
      {draft.action === "set_value" ? (
        <Field label="New value" htmlFor={`${id}-val`} hint="Text, a number, true/false or JSON.">
          <Input id={`${id}-val`} value={draft.value} placeholder="e.g. openai" onChange={(e) => set({ value: e.target.value })} />
        </Field>
      ) : <div className="hidden sm:block" />}
      <div className="sm:col-span-2">
        <Field label="What users see while the backup is on" htmlFor={`${id}-beh`}>
          <Textarea id={`${id}-beh`} value={draft.behavior} className="min-h-16" placeholder="e.g. Summaries come from the backup AI provider; slightly slower."
            onChange={(e) => set({ behavior: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}
