// Logos in public/integrations (sources in README.txt there), by vendor id and by signal source.
// Order matters for substring matching: longer, more specific ids first.
const VENDORS = [
  "googlegemini", "googlemaps", "bigquery", "openai", "anthropic", "cohere", "perplexity", "elevenlabs", "deepgram",
  "huggingface", "replicate", "nvidia", "pinecone", "twilio", "mailgun", "sendgrid", "resend", "brevo", "cloudflare",
  "vercel", "digitalocean", "netlify", "heroku", "render", "flyio", "fastly", "akamai", "aws", "gcp", "supabase",
  "mongodb", "elastic", "planetscale", "upstash", "confluent", "kafka", "postgresql", "postgres", "mysql", "redis",
  "rabbitmq", "snowflake", "databricks", "algolia", "github", "gitlab", "npm", "docker", "kubernetes", "terraform",
  "hashicorp", "circleci", "atlassian", "jira", "linear", "postman", "sentry", "posthog", "mixpanel", "amplitude",
  "segment", "heap", "rudderstack", "discord", "slack", "zoom", "notion", "figma", "miro", "canva", "asana",
  "dropbox", "cloudinary", "contentful", "mapbox", "hubspot", "salesforce", "zendesk", "intercom", "shopify",
  "stripe", "paypal", "square", "reddit", "twitch", "vimeo", "zapier", "clerk", "okta", "auth0", "flagsmith",
  "backstage", "opslevel", "datadog", "grafana", "prometheus", "pagerduty", "opsgenie", "newrelic", "dynatrace",
  "airflow", "datahub", "ollama", "microsoft", "google",
] as const;
const ALIAS: Record<string, string> = { postgres: "postgresql", "fireworks-ai": "", "google-cloud": "gcp", azure: "microsoft", s3: "aws", openai_api: "openai" };
const HAVE = new Set<string>(VENDORS);

export const vendorLogo = (id: string): string | undefined => {
  const a = ALIAS[id];
  if (a !== undefined) return a || undefined;
  return HAVE.has(id) ? id : undefined;
};

export const SOURCE_LOGO: Record<string, string> = {
  alertmanager: "prometheus", prometheus: "prometheus", grafana: "grafana", datadog: "datadog",
  pagerduty: "pagerduty", opsgenie: "opsgenie", incident_io: "incident_io", airflow: "airflow",
  datahub: "datahub", webhook: "webhook", slack: "slack",
};

/** A logo for a registered service whose key or name mentions a known vendor. */
export function logoForResource(key: string, name = ""): string | undefined {
  const exact = vendorLogo(key);
  if (exact) return exact;
  const hay = `${key} ${name}`.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const words = ` ${hay} ${hay.replace(/ /g, "")} `;
  for (const v of VENDORS) if (words.includes(` ${v} `) || hay.split(" ").some((w) => w.startsWith(v) && v.length > 3)) return vendorLogo(v);
  if (hay.includes("azure")) return "microsoft";
  if (/\bgoogle\b/.test(hay)) return "google";
  return undefined;
}

/** Two letters for a tile when there is no logo: "Billing API" -> "BA", "orders-db" -> "OD". */
export function initials(name: string): string {
  const parts = name.replace(/\(.*?\)/g, "").split(/[\s_.-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "?";
}
