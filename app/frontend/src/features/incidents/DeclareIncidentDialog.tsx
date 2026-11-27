"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Dialog, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { api, ApiError } from "@/services/api";
import type { Health, IncidentCategory, IncidentState, Severity } from "@/types/api";

export function DeclareIncidentDialog({ ws, open, onClose, onCreated }: {
  ws: string; open: boolean; onClose: () => void; onCreated: () => void;
}) {
  const router = useRouter();
  const resources = useApi(() => (open ? api.resources(ws) : Promise.resolve([])), [ws, open]);
  const [form, setForm] = useState({
    title: "", summary: "", resource: "", severity: "high" as Severity,
    category: "unknown" as IncidentCategory, state: "suspected" as IncidentState, health: "" as Health | "",
  });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    try {
      const inc = await api.declareIncident(ws, {
        title: form.title, summary: form.summary, resource_keys: [form.resource], severity: form.severity,
        category: form.category, state: form.state, ...(form.health ? { resource_health: form.health } : {}),
      });
      onCreated(); onClose();
      router.push(`/w/${ws}/incidents/${inc.id}`);
    } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Declare incident"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={busy || form.title.length < 3 || !form.resource} onClick={submit}>Declare</Button>
      </>}>
      <div className="space-y-3">
        <p className="text-sm text-muted">Use this for verified information from outside FlagMesh, such as a vendor security bulletin or a status page.</p>
        <Field label="Title" htmlFor="t"><Input id="t" value={form.title} onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="Affected resource" htmlFor="r">
          <Select id="r" value={form.resource} onChange={(e) => set("resource", e.target.value)}>
            <option value="">Select…</option>
            {resources.data?.map((r) => <option key={r.id} value={r.key}>{r.key} ({r.kind.replace(/_/g, " ")})</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Initial state" htmlFor="st">
            <Select id="st" value={form.state} onChange={(e) => set("state", e.target.value as IncidentState)}>
              <option value="alert">alert</option><option value="suspected">suspected</option><option value="confirmed">confirmed</option>
            </Select>
          </Field>
          <Field label="Severity" htmlFor="sv">
            <Select id="sv" value={form.severity} onChange={(e) => set("severity", e.target.value as Severity)}>
              {["info", "low", "medium", "high", "critical"].map((s) => <option key={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Category" htmlFor="ct">
            <Select id="ct" value={form.category} onChange={(e) => set("category", e.target.value as IncidentCategory)}>
              {["unknown", "availability", "security", "misconfiguration", "data_quality"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
            </Select>
          </Field>
          <Field label="Set resource health" htmlFor="h" hint="Optional observed state">
            <Select id="h" value={form.health} onChange={(e) => set("health", e.target.value as Health | "")}>
              <option value="">leave unchanged</option>
              {["degraded", "unavailable", "compromised"].map((s) => <option key={s}>{s}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Summary and evidence link" htmlFor="sm"><Textarea id="sm" value={form.summary} onChange={(e) => set("summary", e.target.value)} /></Field>
        {error && <ErrorState error={error} />}
      </div>
    </Dialog>
  );
}
