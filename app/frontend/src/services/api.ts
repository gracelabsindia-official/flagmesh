// Typed client for the FlagMesh API via the same-origin /api/fm proxy.
// UI components call these functions through hooks; they never call fetch directly.
import type {
  ActionRequest, AuditEvent, BackupInput, BlastRadius, Fallback, Feature, FeatureInput,
  FlagsmithCatalog, FlagsmithFlag, Graph, Health, Incident, IncidentCategory, IncidentDetail,
  DirectoryProvider, DirectoryState, IncidentState, Me, Member, MemberAdded, MemberSecret, Resource, ResourceInput, Severity, Signal, SignInMethod,
  TeamRequest, TeamRequestInput, TeamRequestStatus, ImportRow, FeatureImportResult, CatalogPreview,
  AlertChannel, AlertsState, AlertSubscription, ReportsState, ReportSummary, ReportTemplate,
} from "@/types/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = null,
    public correlationId: string | null = null,
  ) {
    super(message);
  }
}

async function request<T>(ws: string | null, path: string, init?: RequestInit): Promise<T> {
  const url = ws ? `/api/fm/workspaces/${ws}${path}` : `/api/fm${path}`;
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "error", e.message ?? res.statusText, e.details,
      e.correlation_id ?? res.headers.get("x-correlation-id"));
  }
  return data as T;
}

const post = <T>(ws: string, path: string, body: unknown) =>
  request<T>(ws, path, { method: "POST", body: JSON.stringify(body) });

/** Audit events fetched per request; a full batch means older ones may exist. */
export const AUDIT_BATCH = 300;

export const api = {
  me: (ws: string) => request<Me>(ws, "/me"),
  teamRequests: (ws: string, state: "open" | "closed" | "all" = "all") => request<TeamRequest[]>(ws, `/requests?state=${state}`),
  createTeamRequest: (ws: string, body: TeamRequestInput) => post<TeamRequest>(ws, "/requests", body),
  updateTeamRequest: (ws: string, id: string, status: Exclude<TeamRequestStatus, "open">, resolution?: string) =>
    request<TeamRequest>(ws, `/requests/${id}`, { method: "PATCH", body: JSON.stringify({ status, resolution }) }),
  members: (ws: string) => request<Member[]>(ws, "/members"),
  uptime: (ws: string, hours = 24) => request<UptimeReport>(ws, `/insights/uptime?hours=${hours}`),
  alerts: (ws: string) => request<AlertsState>(ws, "/alerts"),
  subscribe: (ws: string, body: { channel: AlertChannel; target?: string; events: string[]; min_severity: string }) =>
    post<AlertSubscription>(ws, "/alerts", body),
  changeAlert: (ws: string, id: string, body: Partial<Pick<AlertSubscription, "enabled" | "events" | "min_severity">>) =>
    request<AlertSubscription>(ws, `/alerts/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  removeAlert: (ws: string, id: string) => request<null>(ws, `/alerts/${id}`, { method: "DELETE" }),
  testAlert: (ws: string, id: string) => post<{ ok: boolean; error: string | null }>(ws, `/alerts/${id}/test`, {}),
  reports: (ws: string) => request<ReportsState>(ws, "/reports"),
  report: (ws: string, id: string) => request<ReportSummary>(ws, `/reports/${id}`),
  generateReport: (ws: string, body: { template: ReportTemplate; incident_id?: string; days?: number; notes?: string }) =>
    post<ReportSummary>(ws, "/reports", body),
  shareReport: (ws: string, id: string, days: number) => post<ReportSummary>(ws, `/reports/${id}/share`, { days }),
  unshareReport: (ws: string, id: string) => request<ReportSummary>(ws, `/reports/${id}/share`, { method: "DELETE" }),
  sendReport: (ws: string, id: string, channel: "email" | "slack", to: string[]) =>
    post<ReportSummary & { sent_to: string[]; link: string }>(ws, `/reports/${id}/send`, { channel, to }),
  business: (ws: string, days = 90) => request<BusinessReport>(ws, `/insights/business?days=${days}`),
  setHourCost: (ws: string, hour_cost: number | null) =>
    request<{ hour_cost: number | null }>(ws, "/insights/hour-cost", { method: "PUT", body: JSON.stringify({ hour_cost }) }),
  addMember: (ws: string, body: { email: string; display_name?: string; role: string; sign_in: SignInMethod }) =>
    post<MemberAdded>(ws, "/members", body),
  setMemberRole: (ws: string, id: string, role: string) =>
    request<Member>(ws, `/members/${id}`, { method: "PUT", body: JSON.stringify({ role }) }),
  resetMemberPassword: (ws: string, id: string) => post<MemberSecret>(ws, `/members/${id}/password`, {}),
  removeMember: (ws: string, id: string) => request<null>(ws, `/members/${id}`, { method: "DELETE" }),
  directory: (ws: string) => request<DirectoryState>(ws, "/directory"),
  connectDirectory: (ws: string, provider: Exclude<DirectoryProvider, "google">) => post<DirectoryState>(ws, "/directory", { provider }),
  connectGoogle: (ws: string, body: { service_account_json?: string; admin_email: string; groups: { email: string; role: string | null }[] }) =>
    request<DirectoryState>(ws, "/directory/google", { method: "PUT", body: JSON.stringify(body) }),
  rotateDirectoryToken: (ws: string) => post<DirectoryState>(ws, "/directory/token", {}),
  syncDirectory: (ws: string) => post<DirectoryState>(ws, "/directory/sync", {}),
  setGroupRole: (ws: string, groupId: string, role: string | null) =>
    request<DirectoryState>(ws, `/directory/groups/${groupId}`, { method: "PUT", body: JSON.stringify({ role }) }),
  setDirectoryDefaultRole: (ws: string, role: string | null) =>
    request<DirectoryState>(ws, "/directory/default-role", { method: "PUT", body: JSON.stringify({ role }) }),
  disconnectDirectory: (ws: string) => request<null>(ws, "/directory", { method: "DELETE" }),
  outageFeed: (ws: string) => request<OutageFeed>(ws, "/insights/outage-feed"),
  workspaces: () => request<WorkspaceSummary[]>(null, "/workspaces"),
  createWorkspace: (body: { name: string; slug: string }) =>
    request<WorkspaceSummary>(null, "/workspaces", { method: "POST", body: JSON.stringify(body) }),
  features: (ws: string) => request<Feature[]>(ws, "/features?limit=200"),
  resources: (ws: string) => request<Resource[]>(ws, "/resources?limit=200"),
  fallbacks: (ws: string) => request<Fallback[]>(ws, "/fallbacks"),
  graph: (ws: string) => request<Graph>(ws, "/graph"),
  flagsmithCatalog: (ws: string) => request<FlagsmithCatalog>(ws, "/flagsmith/catalog"),
  createFlag: (ws: string, body: { project_id: number; name: string; description: string; default_enabled: boolean }) =>
    post<FlagsmithFlag>(ws, "/flagsmith/flags", body),
  setupFeature: (ws: string, body: { feature: FeatureInput; depends_on: string[]; backups: BackupInput[] }) =>
    post<{ feature: Feature; dependencies: number; backups: number }>(ws, "/features/setup", body),
  createResource: (ws: string, body: ResourceInput) => post<Resource>(ws, "/resources", body),
  addDependency: (ws: string, featureKey: string, serviceKey: string) =>
    post<unknown>(ws, "/dependencies", { source_kind: "feature", source_key: featureKey, target_key: serviceKey }),
  catalog: (ws: string) => request<{ id: string; name: string; use: string; kind: string; added: boolean }[]>(ws, "/catalog"),
  addFromCatalog: (ws: string, vendors: string[], criticality: string) => post<{ created: string[] }>(ws, "/catalog", { vendors, criticality }),
  importResources: (ws: string, rows: Record<string, string>[]) =>
    post<{ created: string[]; skipped: { key: string; why: string }[] }>(ws, "/resources/import", { rows }),
  importFeatures: (ws: string, rows: ImportRow[]) => post<FeatureImportResult>(ws, "/features/import", { rows }),
  previewBackstage: (ws: string, yaml: string) => post<CatalogPreview>(ws, "/import/backstage/preview", { yaml }),
  importBackstage: (ws: string, yaml: string) => post<FeatureImportResult>(ws, "/import/backstage", { yaml }),
  setServiceCost: (ws: string, key: string, amount: number | null) =>
    request<Resource>(ws, `/resources/${encodeURIComponent(key)}/cost`, { method: "PUT", body: JSON.stringify({ amount }) }),
  setFeatureCost: (ws: string, key: string, amount: number | null) =>
    request<Feature>(ws, `/features/${encodeURIComponent(key)}/cost`, { method: "PUT", body: JSON.stringify({ amount }) }),
  addBackup: (ws: string, featureKey: string, body: BackupInput) =>
    post<Fallback>(ws, "/fallbacks", { ...body, feature_key: featureKey }),
  setHealth: (ws: string, resourceKey: string, health: Health) =>
    request<Resource>(ws, `/resources/${encodeURIComponent(resourceKey)}/health`, { method: "PUT", body: JSON.stringify({ health, source: "manual" }) }),
  signals: (ws: string) => request<Signal[]>(ws, "/signals?limit=200"),
  incidents: (ws: string, state?: IncidentState) =>
    request<Incident[]>(ws, `/incidents?limit=200${state ? `&state=${state}` : ""}`),
  incident: (ws: string, id: string) => request<IncidentDetail>(ws, `/incidents/${id}`),
  incidentBlastRadius: (ws: string, id: string) =>
    request<BlastRadius>(ws, `/incidents/${id}/blast-radius`),
  blastRadius: (ws: string, resources: string[]) =>
    request<BlastRadius>(ws, `/blast-radius?${resources.map((r) => `resource=${encodeURIComponent(r)}`).join("&")}`),
  declareIncident: (ws: string, body: {
    title: string; summary: string; resource_keys: string[]; severity: Severity;
    category: IncidentCategory; state: IncidentState; resource_health?: Health;
  }) => post<Incident>(ws, "/incidents", body),
  transition: (ws: string, id: string, body: { state: IncidentState; category?: IncidentCategory; note?: string }) =>
    post<Incident>(ws, `/incidents/${id}/transition`, body),
  actionRequests: (ws: string, opts: { incidentId?: string; status?: string } = {}) => {
    const q = new URLSearchParams();
    if (opts.incidentId) q.set("incident_id", opts.incidentId);
    if (opts.status) q.set("status", opts.status);
    return request<ActionRequest[]>(ws, `/action-requests?${q}`);
  },
  proposeMitigation: (ws: string, incidentId: string, body: { fallback_action_ids: string[]; reason: string; dry_run: boolean }) =>
    post<ActionRequest>(ws, `/incidents/${incidentId}/mitigations`, body),
  proposeRecovery: (ws: string, requestId: string, reason: string) =>
    post<ActionRequest>(ws, `/action-requests/${requestId}/recovery`, { reason }),
  decide: (ws: string, requestId: string, decision: "approve" | "reject", comment: string) =>
    post<ActionRequest>(ws, `/action-requests/${requestId}/decisions`, { decision, comment }),
  cancel: (ws: string, requestId: string) => post<ActionRequest>(ws, `/action-requests/${requestId}/cancel`, {}),
  audit: (ws: string, incidentId?: string, beforeSeq?: number) =>
    request<AuditEvent[]>(ws, `/audit?limit=${AUDIT_BATCH}${incidentId ? `&incident_id=${incidentId}` : ""}${beforeSeq ? `&before_seq=${beforeSeq}` : ""}`),
  auditVerify: (ws: string) => request<{ ok: boolean; first_bad_seq: number | null }>(ws, "/audit/verify"),
  authProviders: () => request<{ password: boolean; redirect_uri: string; providers: { id: string; name: string; configured: boolean }[] }>(null, "/auth/providers"),
  ssoConfig: (ws: string) => request<SsoConfig[]>(ws, "/sso"),
  saveSso: (ws: string, provider: string, body: SsoConfigInput) =>
    request<SsoConfig[]>(ws, `/sso/${provider}`, { method: "PUT", body: JSON.stringify(body) }),
  removeSso: (ws: string, provider: string) => request<SsoConfig[]>(ws, `/sso/${provider}`, { method: "DELETE" }),
  checkSso: (ws: string, provider: string) => post<{ id: string; status: "ok" | "warn" | "fail"; message: string }[]>(ws, `/sso/${provider}/check`, {}),
  slack: (ws: string) => request<SlackConfig>(ws, "/slack"),
  saveSlack: (ws: string, body: { channel_id: string; bot_token?: string; signing_secret?: string }) =>
    request<SlackConfig>(ws, "/slack", { method: "PUT", body: JSON.stringify(body) }),
  removeSlack: (ws: string) => request<SlackConfig>(ws, "/slack", { method: "DELETE" }),
  slackMe: (ws: string) => request<{ connected: boolean; joined: boolean | null; invite_url: string | null }>(ws, "/slack/me"),
  budgetDecisions: (ws: string) => request<BudgetDecision[]>(ws, "/budget"),
  decideBudget: (ws: string, key: string, body: { change: "add" | "cut"; amount: number; reason: string; request_id?: string }) =>
    request<BudgetDecision>(ws, `/budget/${encodeURIComponent(key)}`, { method: "POST", body: JSON.stringify(body) }),
  assistant: (ws: string) => request<AssistantConfig>(ws, "/assistant"),
  saveAssistant: (ws: string, body: { provider: AssistantProvider; model: string; base_url: string | null; api_key?: string }) =>
    request<AssistantConfig>(ws, "/assistant", { method: "PUT", body: JSON.stringify(body) }),
  removeAssistant: (ws: string) => request<null>(ws, "/assistant", { method: "DELETE" }),
  testAssistant: (ws: string) => post<{ ok: boolean; reply: string }>(ws, "/assistant/test", {}),
  ask: (ws: string, body: { page: string; page_context: string; question: string; history: ChatTurn[] }) =>
    post<{ answer: string }>(ws, "/assistant/ask", body),
  benchmarks: (ws: string) => request<Benchmarks>(ws, "/insights/benchmarks"),
  vendorStatus: (ws: string) => request<{ vendors: VendorStatus[] }>(ws, "/insights/vendor-status"),
  connections: (ws: string) => request<Connections>(ws, "/connections"),
  saveConnection: (ws: string, kind: string, body: { base_url: string; token?: string }) =>
    request<ToolConnection>(ws, `/connections/${kind}`, { method: "PUT", body: JSON.stringify(body) }),
  removeConnection: (ws: string, kind: string) => request<ToolConnection>(ws, `/connections/${kind}`, { method: "DELETE" }),
  testConnection: (ws: string, kind: string) => post<ToolConnection & { latency_ms: number | null; sample: Record<string, unknown> | null }>(ws, `/connections/${kind}/test`, {}),
  flagsmithIntegrations: (ws: string, projectId?: number, envKey?: string) => {
    const q = new URLSearchParams();
    if (projectId) q.set("project_id", String(projectId));
    if (envKey) q.set("environment_key", envKey);
    return request<FlagsmithIntegrations>(ws, `/connections/flagsmith?${q}`);
  },
  saveFlagsmithIntegration: (ws: string, spec: string, body: { project_id: number; environment_key?: string | null; config_id?: number | null; values: Record<string, unknown> }) =>
    request<Record<string, unknown>>(ws, `/connections/flagsmith/${spec}`, { method: "PUT", body: JSON.stringify(body) }),
  removeFlagsmithIntegration: (ws: string, spec: string, configId: number, projectId: number, envKey?: string | null) =>
    request<{ removed: boolean }>(ws, `/connections/flagsmith/${spec}/${configId}?project_id=${projectId}${envKey ? `&environment_key=${envKey}` : ""}`, { method: "DELETE" }),
  addFeatureHealth: (ws: string, projectId: number, name = "Grafana") =>
    post<{ name: string; webhook_url: string | null }>(ws, "/connections/flagsmith-feature-health", { project_id: projectId, name }),
};

export interface Stat { median_minutes: number | null; n: number }
export interface Benchmarks {
  yours: {
    window_days: number; incidents: number; open_incidents: number; features: number;
    time_to_backup: Stat & { dora_tier: string | null; dora_top_share: number | null }; time_to_approve: Stat; time_to_resolve: Stat;
    backup_change_failure_rate: { value: number | null; n: number };
  };
  published: { id: string; metric: string; explain: string; value?: string; source: string; url: string;
    tiers?: { label: string; value: string; max_minutes?: number }[] }[];
  postmortems: { id: string; vendor: string; date: string; minutes: number; what: string; url: string }[];
  vendors_live: { pooled_n: number; pooled_median_minutes: number | null; pooled_within_hour: number | null;
    vendors: { id: string; name: string; n: number; median_minutes: number | null; within_hour: number | null; error: string | null }[] };
}
export interface VendorStatus {
  id: string; name: string; use: string; page: string; indicator: "none" | "minor" | "major" | "critical" | "maintenance" | "unknown";
  description: string; error: string | null; fetched_at: string | null;
  degraded: { name: string; status: string }[];
  incidents: { name: string; impact: string; status: string; started_at: string | null; url: string | null }[];
}
export interface OutageItem {
  id: string; source: string; source_name: string; kind: "vendor" | "cloud" | "internet" | "news"; vendor: string; vendor_id: string;
  title: string; impact: string | null; status: string | null; ongoing: boolean; started_at: string | null; updated_at: string | null;
  url: string; detail: string; mine: string | null;
}
export interface OutageSource { id: string; name: string; kind: string; home: string; ok: boolean | null; error: string | null; items: number; checked_at: string | null; every_s: number }
export interface OutageFeed { generated_at: string; items: OutageItem[]; sources: OutageSource[] }
export interface WorkspaceSummary { slug: string; name: string; role: string; flagsmith: "own account" | "server default" }
export interface ToolConnection {
  kind: string; name: string; placeholder: string; connected: boolean; base_url: string | null; token_hint: string | null;
  last_check_at: string | null; last_check_ok: boolean | null; last_check_detail: string | null; updated_at: string | null;
}
export interface IntakeSource { source: string; intake_path: string; last_received_at: string | null; signals_30d: number }
export interface Connections { tools: ToolConnection[]; intake: IntakeSource[]; workspace: string }
export interface FlagsmithField { name: string; label: string; secret: boolean; required: boolean; kind: "text" | "url" | "bool"; placeholder: string }
export interface FlagsmithIntegration {
  id: string; name: string; scope: "project" | "environment"; category: string; does: string; docs: string; writable: boolean;
  fields: FlagsmithField[]; configs: Record<string, unknown>[]; state: "connected" | "off" | "unknown"; error: string | null;
}
export interface FlagsmithIntegrations {
  configured: boolean; error?: string; project_id?: number; environment_key?: string | null;
  projects: { id: number; name: string; environments: { key: string; name: string }[] }[];
  integrations: FlagsmithIntegration[];
  feature_health: { state: "connected" | "off" | "unknown"; error: string | null; flagmesh?: boolean; providers: { name: string; webhook_hint: string | null }[] } | null;
}

export type AssistantProvider = "anthropic" | "openai_compatible";
export interface SlackConfig {
  connected: boolean; channel_id: string | null; team_name: string | null; token_hint: string | null;
  request_url: string; manifest: Record<string, unknown>;
}
export interface SsoConfig {
  id: "microsoft" | "google" | "oidc"; name: string; source: "settings" | "environment" | null; connected: boolean;
  display_name: string | null; tenant_id: string | null; issuer: string | null; client_id: string | null;
  hosted_domain: string | null; secret_hint: string | null; updated_at: string | null;
}
export interface SsoConfigInput {
  client_id: string; client_secret?: string; tenant_id?: string; issuer?: string; hosted_domain?: string; display_name?: string;
}
export interface ChatTurn { role: "user" | "assistant"; content: string }
export interface AssistantConfig {
  configured: boolean; can_manage: boolean; provider?: AssistantProvider; model?: string;
  base_url?: string | null; key_hint?: string; updated_at?: string;
  default_models: Record<AssistantProvider, string>;
}

/** Leadership business view (app/backend/app/services/business.py). Money is null until an admin sets an hour cost. */
export interface BusinessTotals {
  incidents: number; open: number; backed_up: number; minutes_affected: number; minutes_protected: number;
  cost_affected: number | null; cost_protected: number | null; availability: number | null;
}
export interface BusinessReport {
  window_days: number; hour_cost: number | null;
  totals: BusinessTotals; previous: BusinessTotals;
  response: { detect: number | null; approve: number | null; backup: number | null; resolve: number | null;
    dora_tier: string | null; dora_top_share: number | null; change_failure_rate: number | null };
  by_severity: Record<string, number>; by_source: Record<string, number>;
  weekly: { week_start: string; incidents: number; minutes_affected: number; minutes_protected: number;
    critical: number; high: number; other: number }[];
  top_incidents: { id: string; title: string; severity: string; source: string; detected_at: string; open: boolean;
    minutes_affected: number; minutes_protected: number; backed_up: boolean; cost_affected: number | null }[];
  readiness: { features: number; with_backup: number; backups: number; backups_tested: number; tested_days: number;
    by_criticality: { criticality: string; features: number; with_backup: number }[] };
  concentration: { key: string; name: string; kind: string; health: string; features: number; unprotected: number; critical: number }[];
}

/** Per-service health history (app/backend/app/services/business.py uptime). */
export interface UptimeReport {
  hours: number; buckets: number; start: string;
  services: { key: string; name: string; kind: string; health: string; slots: string[]; changes: number; healthy_share: number | null }[];
}

/** One leadership decision to add or cut what a service may spend a month (from the activity log). */
export interface BudgetDecision {
  key: string; name: string; change: "add" | "cut"; amount: number; before: number; after: number;
  reason: string; request_id: string | null; at?: string; actor_id?: string;
}
