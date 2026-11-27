import {
  Activity, BarChart3, Boxes, Cable, CheckSquare, FileClock, FileSearch, Flag, Gauge, Globe2, History,
  FileBarChart, ListChecks, MessageSquarePlus, Network, Radar, Server, Settings, Siren, Users, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  slug: string; label: string; icon: LucideIcon; group: string;
  /** Short line under the label in the Ctrl+K palette. */
  hint?: string;
  /** Kept out of the sidebar to keep it short; still reachable with Ctrl+K and from pages. */
  hidden?: boolean;
  /** Only offered to roles with this permission (mirrors rbac.py; the server enforces it). */
  needs?: string;
  /** Only shown in these roles' sidebars, to keep each role's view focused (still reachable by URL). */
  roles?: string[];
}

const BUILDERS = ["admin", "commander", "engineer"];

/** Sidebar and palette items for a role. Before /me loads, only items everyone gets. */
export function navFor(role: string | undefined, perms: string[] | undefined): NavItem[] {
  return NAV.filter((n) => (!n.needs || perms?.includes(n.needs)) && (!n.roles || (role !== undefined && n.roles.includes(role))));
}

// Read top to bottom like the job: see, respond, protect, then run the platform.
export const NAV: NavItem[] = [
  { slug: "overview", label: "Command center", icon: Gauge, group: "See", hint: "What needs you now, for leaders, on-call and engineers" },
  { slug: "insights", label: "Reliability", icon: BarChart3, group: "See", hint: "Your speed against DORA, live vendor status and outage costs" },
  { slug: "reports", label: "Reports & alerts", icon: FileBarChart, group: "See", hint: "One-click reports to share, and alerts on Slack, email or Teams" },
  { slug: "incidents", label: "Incidents", icon: Siren, group: "Respond", hint: "Open and past incidents, and the backups applied" },
  { slug: "approvals", label: "Approvals", icon: CheckSquare, group: "Respond", needs: "action.propose", hint: "Backups waiting for a second person" },
  { slug: "requests", label: "Requests", icon: MessageSquarePlus, group: "Respond", hint: "Ask for a backup, a dependency, access or a review" },
  { slug: "features", label: "Features", icon: Flag, group: "Protect", hint: "What users see, its dependencies and its backup" },
  { slug: "services", label: "Services", icon: Server, group: "Protect", hint: "What your features depend on, and its health" },
  { slug: "graph", roles: BUILDERS, label: "Dependency map", icon: Network, group: "Protect", hint: "Features, services and vendors, and what breaks what" },
  { slug: "settings", label: "Settings", icon: Settings, group: "Platform", needs: "workspace.admin", hint: "Workspace, safety rules, connected tools and appearance" },
  { slug: "access", label: "Team & access", icon: Users, group: "Platform", needs: "workspace.admin", hint: "The team directory and what each role can do" },
  { slug: "audit", label: "Activity log", icon: FileClock, group: "Platform", hint: "Every change, hash-chained" },
  { slug: "connections", label: "Connections", icon: Cable, group: "Platform", hidden: true, needs: "workspace.admin", hint: "Prometheus, Grafana, Airflow, DataHub and Flagsmith's own integrations" },
  { slug: "outages", label: "Live outages", icon: Radar, group: "See", hidden: true, hint: "Outages worldwide right now: status pages, clouds, internet, news" },
  { slug: "vendors", label: "Vendor status", icon: Globe2, group: "See", hidden: true, hint: "Live status pages of the services you depend on" },
  { slug: "blast-radius", label: "What if…", icon: Activity, group: "Protect", hidden: true, hint: "Pick a service and see what would break" },
  { slug: "flag-changes", label: "Recent flag changes", icon: History, group: "Protect", hidden: true, hint: "Flagsmith flags and when they last changed" },
  { slug: "playbooks", label: "Backups by service", icon: ListChecks, group: "Protect", hidden: true, hint: "The backup plan for each service" },
  { slug: "evidence", label: "Health signals", icon: FileSearch, group: "Respond", hidden: true, hint: "Alerts and checks FlagMesh received" },
];
