"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Mono } from "@/components/ui/primitives";

export interface Source {
  id: string; logo?: string; icon?: LucideIcon; name: string; kind: string; about: string; isNew?: boolean;
  steps: (url: ReactNode) => ReactNode[]; example?: string;
}

export const SOURCES: Source[] = [
  { id: "alertmanager", logo: "prometheus", name: "Prometheus Alertmanager", kind: "Alerts", about: "Firing and resolved alerts become incident signals.",
    steps: (u) => [<>Add a webhook receiver pointing at {u}, with the intake secret as a bearer token and <Mono>send_resolved: true</Mono>.</>, <>Label alerts with <Mono>flagmesh_resource</Mono> set to the service key, e.g. <Mono>fireworks-ai</Mono>.</>],
    example: `receivers:\n  - name: flagmesh\n    webhook_configs:\n      - url: https://<flagmesh>/api/v1/intake/alertmanager/<workspace>\n        send_resolved: true\n        http_config:\n          authorization: { credentials: <intake secret> }` },
  { id: "grafana", logo: "grafana", name: "Grafana alerting", kind: "Alerts", about: "Grafana alerting sends straight to FlagMesh. No Alertmanager needed.",
    steps: (u) => [<>Create a Webhook contact point with URL {u}.</>, <>Under Optional settings, set Authorization header to <Mono>Bearer &lt;intake secret&gt;</Mono>.</>, <>Add the label <Mono>flagmesh_resource</Mono> to alert rules.</>] },
  { id: "airflow", logo: "airflow", name: "Apache Airflow", kind: "Data pipelines", isNew: true, about: "A failed DAG or task marks the pipeline as down, so features that need fresh data switch to their backup.",
    steps: (u) => [<>Copy <Mono>contrib/airflow/flagmesh_notifier.py</Mono> into your DAGs folder.</>, <>Set <Mono>FLAGMESH_INTAKE_URL</Mono> to {u} and <Mono>FLAGMESH_INTAKE_TOKEN</Mono> to the intake secret on the workers.</>, <>Add <Mono>on_failure_callback=FlagMeshNotifier()</Mono> and <Mono>on_success_callback</Mono> to the DAG. The service key is the DAG tag <Mono>flagmesh_resource:&lt;key&gt;</Mono> or the DAG id.</>],
    example: `from flagmesh_notifier import FlagMeshNotifier\n\nwith DAG("nightly_embeddings", tags=["flagmesh_resource:embeddings-pipeline"],\n         on_failure_callback=FlagMeshNotifier(),\n         on_success_callback=FlagMeshNotifier()):\n    ...` },
  { id: "datahub", logo: "datahub", name: "DataHub", kind: "Data quality", isNew: true, about: "A raised DataHub incident or a failed assertion marks the dataset as down; resolving it clears the signal.",
    steps: (u) => [<>Install the DataHub Actions framework and copy <Mono>contrib/datahub/</Mono> next to it.</>, <>Run <Mono>datahub actions -c flagmesh_action.yaml</Mono> with <Mono>FLAGMESH_INTAKE_URL</Mono> = {u}.</>, <>Register the dataset in FlagMesh with the key from its name, e.g. <Mono>analytics.orders</Mono> → <Mono>analytics-orders</Mono>, or set <Mono>flagmesh_resource</Mono> on the event.</>] },
  { id: "datadog", logo: "datadog", name: "Datadog", kind: "Monitors", about: "Monitor alerts and recoveries open and update incidents.",
    steps: (u) => [<>In the Webhooks integration, add a webhook with URL {u}.</>, <>Use the payload <Mono>{`{"alert_id":"$ALERT_ID","title":"$EVENT_TITLE","transition":"$ALERT_TRANSITION","priority":"$PRIORITY","tags":"$TAGS","link":"$LINK"}`}</Mono>.</>, <>Add a custom header <Mono>Authorization: Bearer &lt;intake secret&gt;</Mono> and the tag <Mono>flagmesh_resource:&lt;key&gt;</Mono> to monitors.</>] },
  { id: "pagerduty", logo: "pagerduty", name: "PagerDuty", kind: "On-call", about: "Triggered and resolved PagerDuty incidents flow in as signals.",
    steps: (u) => [<>Add a Generic V3 webhook subscription for incident events, URL {u}.</>, <>Add a custom header <Mono>Authorization: Bearer &lt;intake secret&gt;</Mono>.</>, <>Name the PagerDuty service like the service key, or put <Mono>[key]</Mono> in incident titles.</>] },
  { id: "opsgenie", logo: "opsgenie", name: "Opsgenie", kind: "On-call", about: "Created and closed alerts open and resolve signals.",
    steps: (u) => [<>Add a Webhook integration with URL {u}.</>, <>Add header <Mono>Authorization: Bearer &lt;intake secret&gt;</Mono> and enable Create and Close actions.</>, <>Tag alerts <Mono>flagmesh_resource:&lt;key&gt;</Mono>.</>] },
  { id: "incident_io", logo: "incident_io", name: "incident.io", kind: "Incidents", about: "Declared incidents in incident.io show up with their blast radius.",
    steps: (u) => [<>Add a webhook endpoint with URL {u}<Mono>?token=&lt;intake secret&gt;</Mono>.</>, <>Subscribe to incident created and updated events.</>, <>Add a custom field <Mono>flagmesh_resource</Mono>, or put <Mono>[key]</Mono> in the incident name.</>] },
  { id: "webhook", logo: "webhook", name: "Signed webhook", kind: "Anything else", about: "Status pages, vendor bulletins or your own scripts, signed with HMAC.",
    steps: (u) => [<>POST JSON to {u} with <Mono>resource_key</Mono>, <Mono>status</Mono> and <Mono>fingerprint</Mono>.</>, <>Sign <Mono>timestamp.body</Mono> with HMAC-SHA256 and send <Mono>X-FlagMesh-Timestamp</Mono> and <Mono>X-FlagMesh-Signature</Mono>.</>] },
];
