import type { DirectoryProvider } from "@/types/api";

export interface ProviderInfo {
  id: DirectoryProvider; name: string; logo: string; how: string; tagline: string;
  /** Setup in the provider's own admin console, in its own words. */
  steps: string[];
}

export const GOOGLE_SCOPES = "https://www.googleapis.com/auth/admin.directory.group.readonly,https://www.googleapis.com/auth/admin.directory.user.readonly";

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "entra", name: "Microsoft Entra ID", logo: "microsoft", how: "SCIM provisioning",
    tagline: "People and groups pushed from Entra ID. Pairs with Microsoft sign-in.",
    steps: [
      "In the Microsoft Entra admin center open Enterprise applications, New application, Create your own application, and choose “Integrate any other application you don't find in the gallery”. Name it FlagMesh.",
      "Open Provisioning, set Provisioning Mode to Automatic, paste the Tenant URL and Secret Token below, and choose Test Connection.",
      "Under Mappings keep users and groups on. userName comes from userPrincipalName, which is the default.",
      "Under Users and groups assign the groups that use FlagMesh, for example SRE On-call, Platform Engineering and Engineering Leadership.",
      "Set Provisioning Status to On and save. Entra syncs about every 40 minutes; Provision on demand tests one person now.",
      "Back here, give each group a FlagMesh role.",
    ],
  },
  {
    id: "okta", name: "Okta", logo: "okta", how: "SCIM provisioning",
    tagline: "People and pushed groups from Okta. Pairs with Okta sign-in (OIDC).",
    steps: [
      "In the Okta Admin Console open your FlagMesh app integration (or Applications, Create App Integration, OIDC). On General, App Settings, set Provisioning to SCIM and save.",
      "On Provisioning, Integration: SCIM connector base URL is the Tenant URL below, Unique identifier field for users is userName, actions are Push New Users, Push Profile Updates and Push Groups, Authentication Mode is HTTP Header with the token below. Test, then save.",
      "On Provisioning, To App, enable Create Users, Update User Attributes and Deactivate Users.",
      "Assign the groups that use FlagMesh on Assignments, then add the same groups on Push Groups.",
      "Back here, give each group a FlagMesh role.",
    ],
  },
  {
    id: "google", name: "Google Workspace", logo: "google", how: "Group sync",
    tagline: "Members of chosen Google groups, read every 30 minutes. Pairs with Google sign-in.",
    steps: [
      "In the Google Cloud console pick a project, open APIs & Services and enable the Admin SDK API.",
      "Open IAM & Admin, Service accounts, create one (no roles needed), then Keys, Add key, JSON. Paste the file below.",
      "In the Google Admin console open Security, Access and data control, API controls, Manage domain-wide delegation, Add new: the service account's client ID and the two read-only scopes below.",
      "Below, enter a Workspace admin FlagMesh may act as (read-only), and the groups to sync with the role each grants.",
    ],
  },
  {
    id: "scim", name: "Other SCIM 2.0", logo: "custom", how: "SCIM provisioning",
    tagline: "OneLogin, JumpCloud, Rippling, Authentik, Keycloak with a SCIM plugin…",
    steps: [
      "In your identity provider add a SCIM 2.0 app. Base URL is the Tenant URL below; authentication is an OAuth bearer token (the token below).",
      "Match users on userName (usually the work email). FlagMesh supports Users and Groups, PATCH, PUT and filters like userName eq \"…\".",
      "Assign or push the groups that use FlagMesh, then give each group a role here.",
    ],
  },
];

export const providerInfo = (id: string | undefined) => PROVIDERS.find((p) => p.id === id);
