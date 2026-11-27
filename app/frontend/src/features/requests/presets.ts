import type { SubjectType, TeamRequestKind } from "@/types/api";

// Ready-made requests so nobody has to write one from scratch. `{x}` is replaced with what the
// request is about. "custom" lets people type their own.
export interface Preset { id: string; text: string; priority?: "high" | "urgent" }

const Q_SERVICE: Preset[] = [
  { id: "why_no_backup", text: "Why don't we have a backup for {x}?", priority: "high" },
  { id: "cost_down", text: "What does it cost us when {x} goes down?" },
  { id: "reduce_dependency", text: "Can we depend less on {x}?" },
  { id: "vendor_reliable", text: "Is {x} reliable enough for what we use it for?" },
  { id: "day_plan", text: "What is our plan if {x} is down for a whole day?" },
  { id: "spend", text: "Why are we spending this much on {x}?" },
];
const Q_FEATURE: Preset[] = [
  { id: "why_no_backup", text: "Why doesn't {x} have a backup?", priority: "high" },
  { id: "user_impact", text: "What do users see if {x} fails?" },
  { id: "owner", text: "Who owns {x}, and who is on call for it?" },
  { id: "tested", text: "When was the backup for {x} last tested?" },
];
const Q_INCIDENT: Preset[] = [
  { id: "customer_impact", text: "How many customers did this affect, and for how long?", priority: "high" },
  { id: "why_slow", text: "Why did it take this long to get users on a backup?" },
  { id: "write_up", text: "Send me a write-up of this incident" },
  { id: "prevent", text: "What are we doing so this doesn't happen again?" },
  { id: "tell_customers", text: "Should we tell customers? Draft a status update" },
  { id: "cost", text: "What did this incident cost us?" },
];
const Q_GENERAL: Preset[] = [
  { id: "readiness", text: "Which critical features still have no backup?" },
  { id: "biggest_risk", text: "Which vendor is our biggest single point of failure?" },
  { id: "budget", text: "What would it take to get every critical feature a backup?" },
];

export const PRESETS: Record<TeamRequestKind, Preset[]> = {
  question: Q_GENERAL,
  backup: [
    { id: "add_backup", text: "Add a backup for {x}", priority: "high" },
    { id: "fix_backup", text: "The backup for {x} is wrong" },
    { id: "test_backup", text: "Rehearse the backup for {x}" },
  ],
  dependency: [
    { id: "map", text: "Map what {x} depends on" },
    { id: "unknown_service", text: "{x} uses a service FlagMesh doesn't know about" },
  ],
  report: [
    { id: "broken", text: "Users can't use {x}", priority: "urgent" },
    { id: "slow", text: "{x} is slow for users", priority: "high" },
    { id: "errors", text: "{x} is showing errors" },
  ],
  review: [
    { id: "write_up", text: "Write up this incident" },
    { id: "follow_ups", text: "Agree follow-up actions for this incident" },
    { id: "response_time", text: "Review how fast we responded" },
  ],
  access: [
    { id: "role_up", text: "I need incident commander access" },
    { id: "engineer", text: "I need engineer access" },
    { id: "remove", text: "Remove someone's access" },
  ],
  integration: [
    { id: "slack", text: "Connect Slack for approvals" },
    { id: "teams", text: "Connect Microsoft Teams" },
    { id: "monitoring", text: "Connect our monitoring (Datadog, Grafana, PagerDuty)" },
    { id: "directory", text: "Sync our directory (Entra, Google, Okta)" },
  ],
  resource: [
    { id: "second_vendor", text: "A second provider so {x} has a backup", priority: "high" },
    { id: "budget", text: "Budget for a backup of {x}" },
    { id: "account", text: "An account or API key with a backup vendor for {x}" },
    { id: "capacity", text: "More capacity for {x}" },
    { id: "tool", text: "A tool or licence we need" },
  ],
};

export function presetsFor(kind: TeamRequestKind, about: SubjectType | null): Preset[] {
  if (kind === "question") return about === "service" ? Q_SERVICE : about === "feature" ? Q_FEATURE : about === "incident" ? Q_INCIDENT : Q_GENERAL;
  return PRESETS[kind];
}

/** What each kind can be about; the first is the default. */
export const ABOUT: Record<TeamRequestKind, (SubjectType | null)[]> = {
  question: ["service", "feature", "incident", null],
  backup: ["feature", "service"],
  dependency: ["feature", "service"],
  report: ["feature", "service", null],
  review: ["incident"],
  access: [null],
  integration: [null],
  resource: ["service", "feature", null],
};

export const fill = (text: string, label: string | null) => text.replace("{x}", label || "this");
