// Types mirroring the FlagMesh API v1 schemas (app/backend/app/schemas). Keep in sync.

export type Health = "unknown" | "healthy" | "degraded" | "unavailable" | "compromised";
export type Criticality = "low" | "medium" | "high" | "critical";
export type Confidence = "inferred" | "declared" | "verified";
export type IncidentState = "alert" | "suspected" | "confirmed" | "resolved" | "closed";
export type IncidentCategory =
  | "unknown" | "availability" | "security" | "misconfiguration" | "data_quality";
export type Severity = "info" | "low" | "medium" | "high" | "critical";
export type FallbackType = "disable" | "enable" | "set_value";
export type RequestKind = "mitigation" | "recovery";
export type RequestStatus =
  | "proposed" | "approved" | "rejected" | "queued" | "executing"
  | "succeeded" | "failed" | "cancelled" | "dry_run_complete";
export type ItemResult = "pending" | "applied" | "verified" | "failed" | "skipped";

export const RESOURCE_KINDS = [
  "service", "vendor_api", "ai_provider", "data_pipeline", "dataset", "database",
  "cloud_service", "identity_provider", "infrastructure", "third_party_script",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export interface Me {
  user: { id: string; email: string; display_name: string; break_glass: boolean };
  workspace: { slug: string; name: string; required_approvals: number; read_only?: boolean };
  role: string;
  permissions: string[];
  integrations: { flagsmith: { configured: boolean; ui_url?: string } };
}

export interface Feature {
  id: string; key: string; name: string; description: string;
  flagsmith_project_id: number | null; flagsmith_feature_name: string | null;
  owner_team: string | null; criticality: Criticality; created_at: string;
  /** What one hour of this feature being down costs, set by the team; null = not set. */
  hour_cost: number | null;
}

export interface Resource {
  id: string; key: string; name: string; kind: ResourceKind; owner_team: string | null;
  criticality: Criticality; external_ref: string | null; health: Health;
  health_source: string | null; health_observed_at: string | null;
  /** What it costs a month (vendor bill or run cost), set by the team; null = not set. */
  monthly_cost: number | null;
}

export interface Fallback {
  id: string; feature_id: string; name: string; environment_key: string;
  environment_name: string; action_type: FallbackType; target_value: unknown;
  expected_behavior: string; mitigates_resource_id: string | null;
  last_tested_at: string | null; test_evidence_url: string | null;
}

export interface FlagsmithFlag { id: number; name: string; description: string | null; default_enabled: boolean }
export interface FlagsmithState { flag: string; enabled: boolean; value: unknown; updated_at: string | null }
export interface FlagsmithEnvironment { key: string; name: string; states: FlagsmithState[] }
export interface FlagsmithProject {
  id: number; name: string; environments: FlagsmithEnvironment[]; flags: FlagsmithFlag[];
}
export interface FlagsmithCatalog { configured: boolean; projects: FlagsmithProject[]; error: string | null }

export interface BackupInput {
  name: string; environment_key: string; environment_name: string; action_type: FallbackType;
  target_value: unknown; expected_behavior: string; mitigates_resource_key: string | null;
}
export interface FeatureInput {
  key: string; name: string; description: string; flagsmith_project_id: number | null;
  flagsmith_feature_name: string | null; owner_team: string | null; criticality: Criticality;
}
export interface ResourceInput {
  key: string; name: string; kind: ResourceKind; owner_team: string | null; criticality: Criticality;
}

export interface GraphNode {
  id: string; kind: string; key: string; name: string; owner_team: string | null;
  criticality: string; health: Health | null;
}
export interface GraphEdge {
  id: string; source: string; target: string; confidence: Confidence; provenance: string;
  stale: boolean; evidence_url: string | null;
}
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

export interface Signal {
  id: string; source: string; fingerprint: string; resource_key: string | null;
  status: "firing" | "resolved"; severity: Severity; summary: string;
  evidence_url: string | null; starts_at: string; last_received_at: string; receive_count: number;
}

export interface Incident {
  id: string; title: string; summary: string; state: IncidentState;
  category: IncidentCategory; severity: Severity; source: string; started_at: string;
  detected_at: string; resolved_at: string | null; resource_keys: string[];
}
export interface IncidentDetail extends Incident { signals: Signal[] }

export interface PathStep { kind: string; key: string; name: string }
export interface FallbackOption {
  id: string; name: string; environment_key: string; environment_name: string;
  action_type: FallbackType; expected_behavior: string;
  mitigates_affected_resource: boolean; last_tested_at: string | null; tested_recently: boolean;
}
export interface AffectedFeature {
  id: string; key: string; name: string; owner_team: string | null; criticality: Criticality;
  flagsmith_feature_name: string | null; depth: number; path: PathStep[];
  path_confidence: Confidence; fallbacks: FallbackOption[];
}
export interface AffectedResource {
  id: string; key: string; name: string; kind: string; owner_team: string | null;
  health: Health; depth: number; direct: boolean;
}
export interface BlastRadius {
  origin_resources: string[]; resources: AffectedResource[]; features: AffectedFeature[];
  gaps: {
    unmapped_features: string[]; unowned_resources: string[]; stale_edges: string[];
    features_without_fallback: string[]; features_without_flagsmith_link: string[];
  };
  coverage_note: string; max_depth: number; truncated: boolean;
}

export interface FeatureStateSnapshot { enabled?: boolean; value?: unknown; set_value?: boolean }
export interface ActionItem {
  id: string; position: number; feature_id: string; fallback_action_id: string | null;
  environment_key: string; flagsmith_feature_name: string;
  prior_state: FeatureStateSnapshot | null; target_state: FeatureStateSnapshot;
  expected_behavior: string; result: ItemResult;
  observed_state: FeatureStateSnapshot | null; error: string | null;
}
export interface Approval {
  user_id: string; decision: "approve" | "reject"; comment: string; created_at: string;
}
export interface ActionRequest {
  id: string; incident_id: string; kind: RequestKind; status: RequestStatus; reason: string;
  requested_by: string; required_approvals: number; dry_run: boolean;
  reverses_request_id: string | null; created_at: string; completed_at: string | null;
  failure_reason: string | null; items: ActionItem[]; approvals: Approval[];
}

export interface AuditEvent {
  seq: number; at: string; actor_type: string; actor_id: string | null; action: string;
  target_type: string; target_id: string | null; incident_id: string | null;
  outcome: "success" | "failure" | "info"; details: Record<string, unknown>;
  correlation_id: string | null; hash: string;
}

export interface Member {
  id: string; display_name: string; role: string; break_glass: boolean; you: boolean;
  /** Admins see everyone's; other roles only their own. */
  email?: string; added_at?: string | null;
  /** "manual" (added in FlagMesh) or "directory" (synced from Entra ID, Okta or Google). */
  source?: "manual" | "directory";
  /** Admins only: how they sign in ("password", "sso:google", "token") and when they last did. */
  sign_in?: string[]; last_login_at?: string | null;
}
export interface MemberSecret { kind: "password" | "token"; value: string }
export interface MemberAdded { member: Member; secret: MemberSecret | null; existing_account: boolean }
export type SignInMethod = "password" | "sso" | "token";

export type DirectoryProvider = "entra" | "okta" | "scim" | "google";
export interface DirectoryGroupInfo { id: string; name: string; role: string | null; members: number }
export interface DirectoryState {
  connected: boolean; scim_url: string;
  /** Only in the response that creates or rotates it. */
  token?: string;
  provider?: DirectoryProvider; provider_name?: string; token_prefix?: string | null;
  google_client_email?: string | null; default_role?: string | null;
  people?: number; with_access?: number; groups?: DirectoryGroupInfo[];
  connected_at?: string | null; last_sync_at?: string | null; last_sync_ok?: boolean | null; last_sync_detail?: string | null;
}

export type TeamRequestKind = "question" | "backup" | "dependency" | "report" | "review" | "access" | "integration" | "resource";
export type TeamRequestStatus = "open" | "in_progress" | "done" | "declined" | "withdrawn";
export type Priority = "low" | "normal" | "high" | "urgent";
export interface TeamRequest {
  id: string; kind: TeamRequestKind; kind_label: string; title: string; detail: string | null;
  priority: Priority; status: TeamRequestStatus; owner_role: string; created_by: string;
  assignee_id: string | null; incident_id: string | null; subject: string | null;
  subject_type: SubjectType | null; subject_key: string | null; topic: string | null;
  resolution: string | null; created_at: string; updated_at: string; closed_at: string | null;
  mine: boolean; can_work: boolean; can_close: boolean; can_withdraw: boolean;
}
export interface TeamRequestInput {
  kind: TeamRequestKind; title: string; detail?: string; priority: Priority; incident_id?: string; subject?: string;
  subject_type?: SubjectType; subject_key?: string; topic?: string;
}
export type SubjectType = "service" | "feature" | "incident";

export type AlertChannel = "slack" | "email" | "teams";
export interface AlertSubscription {
  id: string; channel: AlertChannel; target: string; events: string[]; min_severity: "critical" | "high" | "medium" | "all";
  enabled: boolean; last_sent_at: string | null; last_error: string | null; created_at: string;
}
export interface AlertsState {
  capabilities: { email: boolean; email_note: string | null; local_inbox: boolean; slack: boolean; slack_team: string | null;
    teams: boolean; shared_channels: boolean; my_email: string; events: { id: string; label: string }[] };
  subscriptions: AlertSubscription[];
  deliveries: { id: string; event: string; at: string; ok: boolean; summary: string; error: string | null; channel: AlertChannel; target: string }[];
}

export type ReportTemplate = "exec_brief" | "post_incident" | "monthly" | "vendor_risk";
export type ReportSection =
  | { type: "kpis"; items: { label: string; value: string; note?: string }[] }
  | { type: "text"; title: string; body: string }
  | { type: "table"; title: string; columns: string[]; rows: string[][]; empty?: string }
  | { type: "timeline"; title: string; items: { at: string; text: string; who: string }[] }
  | { type: "bars"; title: string; items: { label: string; value: number; max: number; note?: string }[] }
  | { type: "weekly"; title: string; weeks: { week_start: string; incidents: number; minutes_affected: number; minutes_protected: number }[] };
export interface ReportSnapshot {
  template: ReportTemplate; template_name: string; title: string; workspace: string; period: string;
  generated_at: string; generated_by: string; sections: ReportSection[]; footnote: string; expires_at?: string;
}
export interface ReportSummary {
  id: string; template: ReportTemplate; title: string; params: { incident_id?: string; days?: number };
  created_by: string; created_at: string; shared: boolean; share_token: string | null; share_expires_at: string | null; views: number;
  snapshot?: ReportSnapshot;
}
export interface ReportsState {
  templates: { id: ReportTemplate; name: string; needs: "incident" | "window"; about: string }[];
  reports: ReportSummary[];
}

export interface ImportRow { key?: string; name?: string; criticality?: string; owner_team?: string | null; flag?: string | null; project_id?: number | string | null; depends_on?: string[] | string; hour_cost?: number | string | null; kind?: string; lifecycle?: string | null }
export interface FeatureImportResult { created: string[]; skipped: { key: string; why: string }[]; unmapped: { feature: string; service: string }[]; services?: string[]; ignored?: number }
export interface CatalogPreview { features: ImportRow[]; services: ImportRow[]; ignored: number }
