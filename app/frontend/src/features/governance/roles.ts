// The four roles in plain words. Permissions mirror app/backend/app/security/rbac.py; the backend
// decides. `home` only shapes which Command center views a role sees (all of it is readable data).

export type RoleId = "admin" | "commander" | "engineer" | "leadership";
export type Perm = "read" | "registry.write" | "incident.declare" | "incident.manage" | "action.propose" | "action.approve" | "workspace.admin" | "report.share" | "alert.channel" | "cost.write" | "budget.decide";
export type HomeView = "leadership" | "oncall";

export interface RoleInfo {
  id: RoleId; name: string; plural: string; summary: string; who: string;
  home: HomeView[]; perms: Perm[]; can: string[]; cannot: string[];
}

const ALL: Perm[] = ["read", "registry.write", "incident.declare", "incident.manage", "action.propose", "action.approve", "workspace.admin", "report.share", "alert.channel", "cost.write", "budget.decide"];

export const ROLES: RoleInfo[] = [
  {
    id: "admin", name: "Admin", plural: "Admins", summary: "Runs the workspace", who: "Platform and engineering leads",
    home: ["leadership", "oncall"], perms: ALL,
    can: ["Everything incident commanders and engineers do", "Add people, change roles, reset passwords", "Connect tools, Flagsmith, sign-in, Slack and the AI assistant"],
    cannot: ["Approve their own backup"],
  },
  {
    id: "commander", name: "Incident commander", plural: "Incident commanders", summary: "Runs incidents and signs off", who: "On-call leads and incident commanders",
    home: ["oncall"], perms: ["read", "incident.declare", "incident.manage", "action.propose", "action.approve", "report.share", "alert.channel"],
    can: ["Open, confirm and resolve incidents", "Approve other people's backups, in the app or in Slack", "Report a service's status by hand", "Generate every report and share it outside FlagMesh"],
    cannot: ["Edit features, services or costs", "Change settings or members", "Approve their own backup"],
  },
  {
    id: "engineer", name: "Engineer", plural: "Engineers", summary: "Builds the safety net, raises the alarm", who: "Feature and service owners",
    home: ["oncall"], perms: ["read", "registry.write", "incident.declare", "action.propose", "cost.write"],
    can: ["Add and import features, services and backups", "Set what services and features cost", "Request a vendor, budget or capacity", "Raise an incident and propose backups", "Map what depends on what", "Generate post-incident and vendor risk reports"],
    cannot: ["Approve backups", "Confirm or resolve incidents", "Change settings or members", "Share reports outside FlagMesh or alert shared channels"],
  },
  {
    id: "leadership", name: "Leadership", plural: "Leadership", summary: "Sees the business impact", who: "Executives, product and business owners",
    home: ["leadership"], perms: ["read", "report.share", "alert.channel", "cost.write", "budget.decide"],
    can: ["See outage cost, risk, readiness and speed", "Set what services and features cost; add or cut budgets and answer budget requests", "Raise requests: a review, a backup, access", "Read incidents and the activity log", "Generate executive, reliability and vendor reports and share them"],
    cannot: ["Change flags, incidents or settings"],
  },
];

export const roleInfo = (id: string | undefined) => ROLES.find((r) => r.id === id);
export const roleName = (id: string | undefined) => roleInfo(id)?.name ?? "No role";
export const homeViews = (id: string | undefined): HomeView[] => roleInfo(id)?.home ?? ["oncall"];
export const rolesWith = (perm: Perm) => ROLES.filter((r) => r.perms.includes(perm));

/** "A", "A and B", "A, B and C". */
export function joinWords(words: string[]): string {
  if (words.length < 2) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
