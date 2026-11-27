"""Demo: a data pipeline breaks a feature, through the real Airflow and DataHub intake routes.

    python scripts/demo_data_pipeline.py setup     # register pipeline, dataset, feature and backup
    python scripts/demo_data_pipeline.py break     # Airflow DAG fails + DataHub raises an incident
    python scripts/demo_data_pipeline.py recover   # DAG succeeds + DataHub incident resolved

The feature is "Personalised recommendations" (Flagsmith flag ``personalised_recommendations``).
It needs the ``embeddings-pipeline`` Airflow DAG and the ``analytics.orders`` dataset. Its backup
turns the flag off so the app shows popular items. It is part of the example app; the Airflow and
DataHub signals it sends are the real payloads of the contrib/ plugins.

Payloads are the ones ``contrib/airflow/flagmesh_notifier.py`` and
``contrib/datahub/flagmesh_action.py`` send. Credentials come from .flagmesh/credentials.txt
(quickstart). Standard library only.
"""

import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "http://127.0.0.1:8080/api/v1"  # localhost can take seconds to resolve on Windows
WS = "demo"
FLAG = "personalised_recommendations"
DATASET_URN = "urn:li:dataset:(urn:li:dataPlatform:snowflake,analytics.orders,PROD)"


def creds() -> dict[str, str]:
    path = ROOT / ".flagmesh" / "credentials.txt"
    if not path.exists():
        sys.exit("Run `python scripts/quickstart.py up` first.")
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" in line and not line.startswith("#"):
            k, v = line.split(":", 1)
            out[k.strip()] = v.strip()
    return out


def call(method: str, path: str, body: dict | None = None, token: str | None = None,
         ok_codes: tuple[int, ...] = ()) -> dict | None:
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json",
                                          **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            text = r.read().decode()
            return json.loads(text) if text else None
    except urllib.error.HTTPError as exc:
        if exc.code in ok_codes:
            return None
        sys.exit(f"{method} {path} failed: HTTP {exc.code} {exc.read().decode()[:300]}")


def setup(c: dict[str, str]) -> None:
    t = c["owner_token"]
    ws = f"/workspaces/{WS}"
    for key, name, kind, ref in [
        ("embeddings-pipeline", "Nightly embeddings (Airflow DAG)", "data_pipeline",
         "airflow:nightly_embeddings"),
        ("analytics-orders", "analytics.orders (Snowflake, in DataHub)", "dataset", DATASET_URN),
    ]:
        call("POST", f"{ws}/resources", {"key": key, "name": name, "kind": kind,
                                         "owner_team": "data-platform", "criticality": "high",
                                         "external_ref": ref}, t, ok_codes=(400, 409))
    catalog = call("GET", f"{ws}/flagsmith/catalog", token=t) or {}
    projects = catalog.get("projects") or []
    if not projects:
        sys.exit("Flagsmith is not connected; run quickstart first.")
    proj = projects[0]
    if not any(f["name"] == FLAG for f in proj.get("flags", [])):
        call("POST", f"{ws}/flagsmith/flags", {"project_id": proj["id"], "name": FLAG,
             "description": "Personalised recommendations", "default_enabled": True},
             t)
    env = next(e for e in proj["environments"] if e["name"].lower().startswith("prod"))
    call("POST", f"{ws}/features/setup", {
        "feature": {"key": "recommendations", "name": "Personalised recommendations",
                    "description": "Needs fresh embeddings and order history.",
                    "flagsmith_project_id": proj["id"], "flagsmith_feature_name": FLAG,
                    "owner_team": "growth", "criticality": "high"},
        "depends_on": ["embeddings-pipeline", "analytics-orders"],
        "backups": [{"name": "Show popular items instead", "environment_key": env["key"],
                     "environment_name": env["name"], "action_type": "disable",
                     "expected_behavior": "Recommendations fall back to the popular-items list; "
                                          "no calls to the personalisation model."}],
    }, t, ok_codes=(400, 409))
    print("Registered: embeddings-pipeline, analytics-orders, feature 'recommendations' + backup")


def signal(c: dict[str, str], vendor: str, body: dict) -> None:
    out = call("POST", f"/intake/{vendor}/{WS}", body, c["intake_secret"]) or {}
    print(f"{vendor}: accepted {out.get('accepted')} · incidents {out.get('incidents')} · "
          f"ignored {out.get('ignored')}")


def airflow(state: str) -> dict:
    return {"dag_id": "nightly_embeddings", "task_id": "embed_products", "run_id": "scheduled__demo",
            "state": state, "tags": ["flagmesh_resource:embeddings-pipeline"],
            "exception": "Timed out reading analytics.orders after 3 retries" if state == "failed"
            else None, "log_url": "http://localhost:8080/airflow-demo-log"}


def datahub(op: str) -> dict:
    """A DataHub incident as ``FlagMeshAction`` forwards it (built from the incidentInfo change)."""
    return {"entityUrn": "urn:li:incident:flagmesh-demo-orders",
            "category": "INCIDENT", "operation": op, "parameters": {
                "entities": [DATASET_URN],
                "title": "Freshness assertion failed: no new orders for 26 hours"}}


def main() -> None:
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    c = creds()
    if step == "setup":
        setup(c)
    elif step == "break":
        signal(c, "airflow", airflow("failed"))
        signal(c, "datahub", datahub("ACTIVE"))
        print("Open http://localhost:3000/w/demo/incidents to see the data incident.")
    elif step == "recover":
        signal(c, "airflow", airflow("success"))
        signal(c, "datahub", datahub("RESOLVED"))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
