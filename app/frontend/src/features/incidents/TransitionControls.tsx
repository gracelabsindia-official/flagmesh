"use client";

import { useState } from "react";

import { Dialog, Field, Select, Textarea } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { api, ApiError } from "@/services/api";
import type { Incident, IncidentCategory, IncidentState } from "@/types/api";

// Mirrors ALLOWED_TRANSITIONS in app/backend/app/domain/enums.py; the backend enforces it.
const NEXT: Record<IncidentState, IncidentState[]> = {
  alert: ["suspected", "confirmed", "closed"],
  suspected: ["confirmed", "closed"],
  confirmed: ["resolved"],
  resolved: ["confirmed", "closed"],
  closed: [],
};
const LABEL: Record<IncidentState, string> = {
  alert: "Alert", suspected: "Mark suspected", confirmed: "Confirm", resolved: "Resolve", closed: "Close",
};

/** Incident commanders and admins (canManage) get every move; people who can propose backups
 *  (canTriage) can only mark a new alert suspected. Mirrors routers/incidents.py. */
export function TransitionControls({ ws, incident, canManage, canTriage, onDone }: {
  ws: string; incident: Incident; canManage: boolean; canTriage: boolean; onDone: () => void;
}) {
  const [target, setTarget] = useState<IncidentState | null>(null);
  const [category, setCategory] = useState<IncidentCategory>(incident.category);
  const [note, setNote] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const moves: IncidentState[] = canManage ? NEXT[incident.state]
    : canTriage && incident.state === "alert" ? ["suspected"] : [];
  if (moves.length === 0) return null;

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api.transition(ws, incident.id, { state: target, category, note });
      setTarget(null); setNote(""); setError(null); onDone();
    } catch (e) {
      setError(e as ApiError);
    } finally { setBusy(false); }
  };

  return (
    <>
      {moves.map((s) => (
        <Button key={s} size="sm" variant={s === "confirmed" || moves.length === 1 ? "primary" : "secondary"} onClick={() => setTarget(s)}>
          {LABEL[s]}
        </Button>
      ))}
      <Dialog open={target !== null} onClose={() => setTarget(null)} title={`${target ? LABEL[target] : ""} incident`}
        footer={<>
          <Button onClick={() => setTarget(null)}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>{busy ? "Saving…" : "Record transition"}</Button>
        </>}>
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Moves the incident from <b>{incident.state}</b> to <b>{target}</b>. The change is recorded in the audit log with your identity.
            {target === "resolved" && " Resolving does not restore any features; recovery is a separate, approved action."}
          </p>
          <Field label="Category" htmlFor="cat">
            <Select id="cat" value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
              {["unknown", "availability", "security", "misconfiguration", "data_quality"].map((c) => (
                <option key={c} value={c}>{c.replace("_", " ")}</option>
              ))}
            </Select>
          </Field>
          <Field label="Note" htmlFor="note" hint="Why this change? Visible in the timeline.">
            <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && <ErrorState error={error} />}
        </div>
      </Dialog>
    </>
  );
}
