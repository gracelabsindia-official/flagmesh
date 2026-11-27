"use client";

import { Cable, HandCoins, HelpCircle, KeyRound, Search, ShieldPlus, Siren, Waypoints, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Dialog, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { ApiError, api } from "@/services/api";
import type { Priority, SubjectType, TeamRequestKind } from "@/types/api";

import { ABOUT, fill, presetsFor } from "./presets";

// Mirrors KINDS in app/backend/app/services/team_requests.py; the server decides who acts.
export const KINDS: { id: TeamRequestKind; label: string; owner: string; hint: string; icon: LucideIcon }[] = [
  { id: "question", label: "Ask about something", owner: "Incident commanders", hint: "A service, feature or incident: why, how much, what next.", icon: HelpCircle },
  { id: "backup", label: "Add or change a backup", owner: "Engineers", hint: "A feature has no backup, or the backup is wrong.", icon: ShieldPlus },
  { id: "dependency", label: "Map a dependency", owner: "Engineers", hint: "A feature depends on something FlagMesh doesn't know.", icon: Waypoints },
  { id: "report", label: "Report a problem", owner: "Incident commanders", hint: "Something looks broken and there's no incident yet.", icon: Siren },
  { id: "review", label: "Review an incident", owner: "Incident commanders", hint: "A write-up or follow-ups after an incident.", icon: Search },
  { id: "access", label: "Access or role", owner: "Admins", hint: "Only you and admins see it.", icon: KeyRound },
  { id: "integration", label: "Connect a tool", owner: "Admins", hint: "Slack, Teams, monitoring, a directory.", icon: Cable },
  { id: "resource", label: "Request a vendor or budget", owner: "Leadership", hint: "A second provider, an account, budget or capacity a backup needs.", icon: HandCoins },
];
const ABOUT_LABEL: Record<SubjectType, string> = { service: "A service", feature: "A feature", incident: "An incident" };
const PRIORITIES: Priority[] = ["low", "normal", "high", "urgent"];

export interface AskPreset { kind?: TeamRequestKind; about?: SubjectType; key?: string; topic?: string }

/** New request: pick what, what it's about from a list, and a ready-made question (or type your own). */
export function AskDialog(props: { ws: string; open: boolean; onClose: () => void; onDone: () => void; preset?: AskPreset }) {
  // Mounted only while open, so every time it opens it starts from the preset.
  return props.open ? <AskForm {...props} /> : null;
}

function AskForm({ ws, open, onClose, onDone, preset }: {
  ws: string; open: boolean; onClose: () => void; onDone: () => void; preset?: AskPreset;
}) {
  const [kind, setKind] = useState<TeamRequestKind>(preset?.kind ?? "question");
  const [about, setAbout] = useState<SubjectType | null>(preset?.about ?? ABOUT[preset?.kind ?? "question"][0] ?? null);
  const [key, setKey] = useState(preset?.key ?? "");
  const [topic, setTopic] = useState(preset?.topic ?? "");
  const [custom, setCustom] = useState("");
  const [detail, setDetail] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const services = useApi(() => (open && about === "service" ? api.resources(ws) : Promise.resolve(null)), [ws, open, about]);
  const features = useApi(() => (open && about === "feature" ? api.features(ws) : Promise.resolve(null)), [ws, open, about]);
  const incidents = useApi(() => (open && about === "incident" ? api.incidents(ws) : Promise.resolve(null)), [ws, open, about]);
  const options = useMemo(() => {
    if (about === "service") return (services.data ?? []).map((r) => ({ key: r.key, label: r.name }));
    if (about === "feature") return (features.data ?? []).map((f) => ({ key: f.key, label: f.name }));
    if (about === "incident") return (incidents.data ?? []).slice(0, 50).map((i) => ({ key: i.id, label: i.title }));
    return [];
  }, [about, services.data, features.data, incidents.data]);
  const label = options.find((o) => o.key === key)?.label ?? null;
  const presets = presetsFor(kind, about);
  const chosen = presets.find((p) => p.id === topic);
  const title = topic === "custom" ? custom.trim() : chosen ? fill(chosen.text, label) : "";
  const ready = title.length >= 3 && (about === null || Boolean(key));

  const pickKind = (k: TeamRequestKind) => { setKind(k); setAbout(ABOUT[k][0] ?? null); setKey(""); setTopic(""); };
  const pickTopic = (id: string) => {
    setTopic(id);
    const p = presets.find((x) => x.id === id);
    if (p?.priority) setPriority(p.priority);
  };
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.createTeamRequest(ws, {
        kind, title, detail: detail.trim() || undefined, priority, topic: topic || undefined,
        ...(about && key ? { subject_type: about, subject_key: key, subject: label ?? undefined } : {}),
      });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the request. Try again.");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Ask the team" wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !ready} onClick={submit}>Send</Button></>}>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-muted">1. What do you need?</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {KINDS.map((k) => (
              <label key={k.id} className={cx("flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
                kind === k.id ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}>
                <input type="radio" name="ask-kind" value={k.id} checked={kind === k.id} onChange={() => pickKind(k.id)} className="sr-only" />
                <k.icon size={15} aria-hidden className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0"><span className="block font-medium text-fg">{k.label}</span><span className="block text-xs text-muted">{k.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        {ABOUT[kind].some((a) => a !== null) && (
          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-end">
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-muted">2. About</legend>
              <div className="flex flex-wrap gap-1.5">
                {ABOUT[kind].map((a) => (
                  <button key={a ?? "none"} type="button" aria-pressed={about === a} onClick={() => { setAbout(a); setKey(""); setTopic(""); }}
                    className={cx("h-8 rounded-full border px-3 text-xs font-medium", about === a ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:bg-surface-2")}>
                    {a ? ABOUT_LABEL[a] : "Nothing specific"}
                  </button>
                ))}
              </div>
            </fieldset>
            {about && (
              <Field label={`Which ${about}?`} htmlFor="ask-subject">
                <Select id="ask-subject" value={key} onChange={(e) => setKey(e.target.value)}>
                  <option value="">{options.length ? `Pick a ${about}…` : "Loading…"}</option>
                  {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </Select>
              </Field>
            )}
          </div>
        )}

        <Field label={`${ABOUT[kind].some((a) => a !== null) ? "3" : "2"}. Your question or request`} htmlFor="ask-topic">
          <Select id="ask-topic" value={topic} onChange={(e) => pickTopic(e.target.value)}>
            <option value="">Pick one…</option>
            {presets.map((p) => <option key={p.id} value={p.id}>{fill(p.text, label)}</option>)}
            <option value="custom">Something else (type it)</option>
          </Select>
        </Field>
        {topic === "custom" && (
          <Field label="In your words" htmlFor="ask-custom"><Input id="ask-custom" autoFocus value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} placeholder="Why are we paying for two inference vendors?" /></Field>
        )}

        <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-muted">Priority</legend>
            <div className="flex gap-1">
              {PRIORITIES.map((p) => (
                <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}
                  className={cx("h-8 rounded-md border px-2.5 text-xs capitalize", priority === p ? (p === "urgent" ? "border-unavailable bg-unavailable-soft text-unavailable" : p === "high" ? "border-degraded bg-degraded-soft text-degraded" : "border-accent bg-accent-soft text-accent") : "border-border text-muted hover:bg-surface-2")}>
                  {p}
                </button>
              ))}
            </div>
          </fieldset>
          <Field label="Anything to add? (optional)" htmlFor="ask-detail"><Textarea id="ask-detail" rows={2} value={detail} maxLength={2000} onChange={(e) => setDetail(e.target.value)} placeholder="Context, a deadline, who should be in the loop" /></Field>
        </div>
        {title && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm"><span className="text-muted">Sends: </span><span className="font-medium">{title}</span> <span className="text-xs text-subtle">· to {KINDS.find((k) => k.id === kind)?.owner.toLowerCase()}</span></p>}
        {error && <p role="alert" className="rounded-lg bg-unavailable-soft px-3 py-2 text-sm text-unavailable">{error}</p>}
      </div>
    </Dialog>
  );
}
