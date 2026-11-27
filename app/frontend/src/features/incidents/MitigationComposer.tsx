"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badges";
import { Field, Textarea } from "@/components/ui/forms";
import { Button, Mono, Panel } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { WhoCan } from "@/features/governance/people";
import { relTime } from "@/lib/format";
import { api, ApiError } from "@/services/api";
import type { BlastRadius, Incident } from "@/types/api";

const ACTION_LABEL = { disable: "Turn feature off", enable: "Turn feature on", set_value: "Switch variation value" };

/**
 * Builds a mitigation from fallbacks the application already implements. The preview shows the
 * exact Flagsmith target and the expected application behaviour before anything is proposed.
 */
export function MitigationComposer({ ws, incident, blast, canPropose, onCreated }: {
  ws: string; incident: Incident; blast: BlastRadius; canPropose: boolean; onCreated: () => void;
}) {
  const options = useMemo(() => blast.features.flatMap((f) =>
    f.fallbacks.map((fb) => ({ feature: f, fb }))), [blast]);
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const triaged = incident.state === "suspected" || incident.state === "confirmed";

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const submit = async (dryRun: boolean) => {
    setBusy(true);
    try {
      await api.proposeMitigation(ws, incident.id, { fallback_action_ids: selected, reason, dry_run: dryRun });
      setSelected([]); setReason(""); setError(null); onCreated();
    } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };

  if (options.length === 0) {
    return (
      <Panel title="Propose mitigation">
        <p className="text-sm text-muted">
          None of the affected features has a declared fallback. FlagMesh can only coordinate behaviour the
          application already implements behind a Flagsmith flag. Add backups on the Features page.
        </p>
      </Panel>
    );
  }

  if (!canPropose) {
    return (
      <Panel title="Backups for this incident">
        <p className="text-sm text-muted">
          {options.length} backup{options.length === 1 ? "" : "s"} can take over for the affected features. <WhoCan ws={ws} perm="action.propose" does="propose them" /> Each step appears below and in the activity log.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Propose mitigation" actions={<Badge tone="accent">requires approval</Badge>}>
      <fieldset disabled={!triaged} className="space-y-3">
        <legend className="sr-only">Fallback actions</legend>
        <ul className="divide-y divide-border rounded-md border border-border">
          {options.map(({ feature, fb }) => (
            <li key={fb.id}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-2/60">
                <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={selected.includes(fb.id)}
                  onChange={() => toggle(fb.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="font-medium">{feature.name}</span>
                    <span className="text-subtle">→</span>
                    <span>{fb.name}</span>
                    {!fb.tested_recently && <Badge tone="unknown">{fb.last_tested_at ? `tested ${relTime(fb.last_tested_at)}` : "never tested"}</Badge>}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {ACTION_LABEL[fb.action_type]} · Flagsmith <Mono>{feature.flagsmith_feature_name ?? "not linked"}</Mono> in{" "}
                    <Mono>{fb.environment_name || fb.environment_key}</Mono>
                  </span>
                  <span className="mt-0.5 block text-xs text-fg">Expected: {fb.expected_behavior}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <Field label="Reason" htmlFor="reason" hint="Recorded with the request and shown to approvers.">
          <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Vendor bulletin confirms credential exposure; switch to secondary provider" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={busy || !selected.length || reason.trim().length < 5} onClick={() => submit(false)}>
            Propose {selected.length || ""} action{selected.length === 1 ? "" : "s"}
          </Button>
          <Button disabled={busy || !selected.length || reason.trim().length < 5} onClick={() => submit(true)}>
            Dry run
          </Button>
          <span className="text-xs text-subtle">
            Proposing reads current Flagsmith state; nothing is written until approval and execution.
          </span>
        </div>
      </fieldset>
      {!triaged && <p className="mt-2 text-xs text-degraded">Available once the incident is suspected or confirmed.</p>}
      {error && <div className="mt-3"><ErrorState error={error} /></div>}
    </Panel>
  );
}
