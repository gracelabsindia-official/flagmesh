// Static, per-page help used by the assistant. Works with no AI provider configured; when one is
// configured, the matching guide is sent as the page description so answers stay grounded.

export interface PageGuide {
  title: string;
  purpose: string;
  read: string[];
  next: string[];
  faq: [string, string][];
}

export const COMMON_FAQ: [string, string][] = [
  ["What is FlagMesh? What problem does it solve?",
    "When a shared dependency such as an AI vendor, database or payment API degrades, FlagMesh shows which features and Flagsmith flags are affected (the blast radius) and coordinates safe fallback flag changes: dry-run first, human approval, then an audited change in Flagsmith."],
  ["How does FlagMesh relate to Flagsmith?",
    "Flagsmith owns the flags and Feature Health. FlagMesh owns the dependency map, incidents, approvals and audit trail, and changes flags only through Flagsmith's API after approval. It never writes to Flagsmith's database."],
  ["What does UNKNOWN health mean?",
    "UNKNOWN means FlagMesh has no evidence either way, for example no recent signal. It is never treated as healthy."],
  ["Can I approve my own change?",
    "No. A change request needs approval from someone other than the person who proposed it, and the approver's role must allow approvals."],
  ["What is break-glass access?",
    "A break-glass account signs in with an API token, so it still works when the identity provider is down. It is limited to incident command and every use is audited."],
  ["Can the assistant see my data or change flags?",
    "No. The assistant only knows what each page is for. It cannot see the incidents or flags on your screen and it cannot take any action."],
];

export const GUIDES: Record<string, PageGuide> = {
  overview: {
    title: "Command center",
    purpose: "Whether users are affected right now, how fast you get them onto a backup, and which vendors are having a bad day.",
    read: ["The banner says incident, attention, all clear or not set up, with the one button that helps.", "Leadership view: time to backup on DORA's tiers, features with a backup, incidents per day, vendor weather.", "On-call view: what needs you (incidents and approvals) and the live feed."],
    next: ["Open the incident in the banner, or review changes waiting for approval.", "Switch views with Leadership / On-call; your choice is remembered."],
    faq: [["Why is a service UNKNOWN?", "No signal has arrived for it recently. Connect it in Settings, Connections so FlagMesh receives evidence."],
      ["Where does vendor weather come from?", "Each vendor's public status page, fetched by the FlagMesh server every minute. A page that does not answer shows as unknown, never as OK."]],
  },
  insights: {
    title: "Reliability",
    purpose: "Your time to backup, approval and resolve from your own incidents, next to live vendor status, published research and real provider outages.",
    read: ["Your speed: medians over the last 90 days; 'Not enough data' means no incidents yet.", "Vendors, live: public status pages, refreshed every minute.", "Industry benchmarks: each figure links to its source."],
    next: ["Open a source link to check a figure.", "Add backups to features without one to cut time to backup."],
    faq: [["Are these numbers real?", "Yes. Your numbers come from your incidents; vendor numbers come live from public status pages; research figures link to the published report."],
      ["What is time to backup?", "The median time from detecting an incident to the first verified backup applied in Flagsmith."]],
  },
  incidents: {
    title: "Incidents",
    purpose: "Lists incidents caused by degraded dependencies, newest first, and lets you declare a new one.",
    read: ["Each row shows state, severity, affected services and when it started.", "Filter by state to focus on active work."],
    next: ["Declare an incident when a service is degraded and you need a coordinated response.", "Open an incident to see its blast radius and propose mitigations."],
    faq: [["When should I declare an incident?", "When a dependency is degraded or unavailable and features may be affected. Declaring one computes the blast radius and opens the mitigation workflow."],
      ["What are the incident states?", "Alert (a signal arrived), suspected, confirmed, resolved and closed. Mitigations can be proposed only once an incident is suspected or confirmed, and every transition is recorded in the audit log."]],
  },
  incident: {
    title: "Incident workspace",
    purpose: "Everything for one incident: affected services, blast radius, proposed flag changes, approvals and the timeline.",
    read: ["Blast radius lists affected features with the dependency path and confidence.", "Action requests show proposed flag changes and their approval status.", "The timeline records every state change, approval and execution."],
    next: ["Move the incident to the next state as work progresses.", "Propose mitigations from the suggested fallbacks, run a dry-run, then request approval."],
    faq: [["How do I turn off an affected feature?", "Use the mitigation composer: pick the suggested fallback, review the dry-run, and submit it for approval. After approval it is applied in Flagsmith."],
      ["Why is a feature marked low confidence?", "Its dependency path includes an inferred or stale relationship. Confirm the relationship on the Features page to raise confidence."]],
  },
  "blast-radius": {
    title: "What if…",
    purpose: "A what-if tool: choose one or more services and see which features and flags would be affected if they failed.",
    read: ["Each affected feature shows the path from the failed service, the criticality and whether a fallback exists.", "Stale relationships (not confirmed recently) are flagged because they lower confidence."],
    next: ["Check features with no fallback; they are the riskiest.", "Declare an incident from here if the scenario is real."],
    faq: [["How is blast radius computed?", "By walking the registered dependency graph from the selected services to features, up to a configured depth, using only registered relationships."]],
  },
  approvals: {
    title: "Approvals",
    purpose: "The queue of proposed flag changes waiting for an incident commander (or admin) to approve or reject.",
    read: ["Each request shows the flags, environments, the dry-run result and who proposed it."],
    next: ["Review the dry-run before approving.", "Reject with a reason if the change is unsafe."],
    faq: [["Why can't I approve this?", "You proposed it, or your role does not include approvals. Another approver must act."]],
  },
  requests: {
    title: "Requests",
    purpose: "Ask the team for something: a backup for a feature, a missing dependency, access, a tool to connect, or a review after an incident.",
    read: ["Each request goes to the role that owns the work: engineers for backups and dependencies, incident commanders for problem reports and reviews, admins for access and tools.", "For my role shows what you can pick up; Asked by me shows what you're waiting on."],
    next: ["Click New request and pick what you need.", "If it's for your role, pick it up, then mark it done or decline it with a reason."],
    faq: [["Who sees access requests?", "Only the person who asked and admins. Nobody closes their own access request; another admin does."],
      ["Is this tracked?", "Yes. Asking, picking up and closing a request are all in the hash-chained activity log."]],
  },
  features: {
    title: "Features",
    purpose: "Your product features, the Flagsmith flag behind each one, the services it depends on and its backups. New features, flags and backups are created here.",
    read: ["A feature marked 'at risk now' depends on a service that is degraded or down.", "Each backup reads as a sentence: when this service fails, switch the flag like this, and users see this."],
    next: ["Click New feature: name it, pick or create its Flagsmith flag, tick the services it needs, and add a backup.", "Give every critical feature a backup."],
    faq: [["What is a backup?", "A pre-agreed flag change, such as turning off AI summaries or switching to another provider, that keeps a feature safe when a service it depends on fails. It is applied only during an incident and only after a second person approves."],
      ["Can I create a Flagsmith flag here?", "Yes. In New feature choose 'Create a new flag'. FlagMesh creates it in every environment of the Flagsmith project through Flagsmith's API, and records it in the activity log."]],
  },
  services: {
    title: "Services",
    purpose: "Everything your features rely on (your services, vendors, AI providers, databases) and the latest health evidence for each.",
    read: ["Health comes from alerts and Flagsmith Feature Health. With no evidence it stays unknown.", "'Used by' counts the features that depend on the service."],
    next: ["Add every vendor your critical features call.", "Connect alerts on the Integrations page so health updates on its own."],
    faq: [["Can I set a service's health by hand?", "Yes, if your role can manage incidents. It is recorded as a manual report in the activity log."]],
  },
  graph: {
    title: "Dependency map",
    purpose: "A visual map of services and the features that depend on them.",
    read: ["Nodes are services and features; edges are dependencies.", "Colour shows current health; dashed edges are stale or inferred."],
    next: ["Click a node to see its details.", "Use it to spot single points of failure that many features share."],
    faq: [],
  },
  playbooks: {
    title: "Backups by service",
    purpose: "Which fallback to apply for which feature when a given service fails, gathered in one place before an incident happens.",
    read: ["Each entry pairs a feature with its fallback flag change and the services that trigger it."],
    next: ["Review playbooks with feature owners before you need them."],
    faq: [],
  },
  evidence: {
    title: "Health signals",
    purpose: "Raw signals received from monitoring, alerting and Flagsmith Feature Health, with their source and time.",
    read: ["Every health status shown elsewhere in FlagMesh traces back to a signal here."],
    next: ["If a service never has signals, connect its alerts through the intake webhook."],
    faq: [],
  },
  "flag-changes": {
    title: "Recent flag changes",
    purpose: "Every Flagsmith flag's current state in every environment, read live from Flagsmith, with the most recently changed first.",
    read: ["'recent' marks a change in the last 24 hours.", "Only environment defaults are shown, not segment or identity overrides."],
    next: ["When an incident starts, check whether a flag changed just before it."],
    faq: [["Where does this come from?", "Flagsmith's Management API (feature states per environment), using the key on the FlagMesh server. Nothing is copied or stored."]],
  },
  audit: {
    title: "Activity log",
    purpose: "A tamper-evident log of every sign-in, incident change, approval and flag change in this workspace.",
    read: ["Each event records who, what, when and the details.", "Verify the chain to confirm no event was altered or removed."],
    next: ["Use it for post-incident reviews and compliance evidence."],
    faq: [["How is the audit log tamper-evident?", "Each event includes a hash of the previous one, so any edit or deletion breaks the chain and verification fails."]],
  },
  connections: {
    title: "Connections",
    purpose: "The Flagsmith account this workspace uses, and one card per tool: alerts into FlagMesh, health checks, and Flagsmith's own integrations.",
    read: ["Each card's status is what FlagMesh actually saw: connected, receiving, unknown or not connected.", "Open a card to set it up; secrets are stored encrypted and shown masked."],
    next: ["Set the Flagsmith account first if this workspace uses its own.", "Connect the tools that alert on the services your features need."],
    faq: [["Where is the Flagsmith key stored?", "Only on the FlagMesh server, encrypted. It is never sent to the browser."],
      ["Who can change connections?", "Admins. Every change is in the activity log."]],
  },
  access: {
    title: "Team & access",
    purpose: "Who can do what: workspace roles, their permissions and how people sign in.",
    read: ["The role matrix lists every role and permission.", "Sign-in can be SSO (Microsoft, Google, any OIDC provider), email and password, or API token."],
    next: ["Give approvers the Incident commander role.", "Keep at least one break-glass account."],
    faq: [["How do I add someone?", "Invite them with the CLI. If SSO auto-join is enabled for their email domain, they join with the default role on first sign-in."]],
  },
  settings: {
    title: "Settings",
    purpose: "Connections, workspace policy, sign-in, Slack approvals, the AI provider this assistant uses, and appearance.",
    read: ["Policy values such as required approvals are read-only in the UI.", "The assistant section shows which AI provider is configured."],
    next: ["Admins can add an API key for Anthropic or any OpenAI-compatible provider. It is encrypted on the server and never shown again."],
    faq: [["Is my AI key safe?", "It is sent once to the FlagMesh server, encrypted with the server's secret key, and never returned to any browser. Only admins can change or remove it."]],
  },
};

export function guideFor(pathname: string): { id: string; guide: PageGuide } {
  const parts = pathname.split("/").filter(Boolean); // w, ws, slug, id?
  const raw = parts[2] ?? "overview";
  const tab = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("tab");
  const slug = raw === "settings" && !tab ? "connections" : raw === "vendors" ? "insights" : raw;
  const id = slug === "incidents" && parts[3] ? "incident" : slug;
  return { id, guide: GUIDES[id] ?? GUIDES.overview! };
}

export function describe(g: PageGuide): string {
  const lines = [`${g.title}: ${g.purpose}`];
  if (g.read.length) lines.push("How to read it:", ...g.read.map((r) => `- ${r}`));
  if (g.next.length) lines.push("What to do next:", ...g.next.map((r) => `- ${r}`));
  for (const [q, a] of g.faq) lines.push(`Q: ${q}\nA: ${a}`);
  return lines.join("\n");
}

const STOP = new Set("a an the is are do does i my me this that what why how can to of for in on it be with and or page".split(" "));
const words = (s: string) => s.toLowerCase().match(/[a-z]+/g)?.filter((w) => !STOP.has(w) && w.length > 2) ?? [];

/** Offline answer: best-matching FAQ entry for this page or the product, else the page summary. */
export function offlineAnswer(g: PageGuide, question: string): string {
  const q = new Set(words(question));
  let best: [number, string] = [0, ""];
  for (const [fq, fa] of [...g.faq, ...COMMON_FAQ]) {
    const score = words(fq).filter((w) => q.has(w)).length * 2 + words(fa).filter((w) => q.has(w)).length * 0.5;
    if (score > best[0]) best = [score, fa];
  }
  if (best[0] >= 2) return best[1];
  return `${g.purpose}${g.next.length ? ` Next: ${g.next[0]}` : ""}\n\nI can only answer common questions without an AI provider. An admin can add one in Settings.`;
}
