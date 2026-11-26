"""Flagsmith Management API adapter.

Only documented endpoints are used (verified against api.flagsmith.com OpenAPI, Nov 2026):
- GET   /environments/{api_key}/                                   (environment metadata)
- GET   /environments/{api_key}/featurestates/?feature_name=...     (environment-default state)
- PATCH /environments/{api_key}/featurestates/{id}/  {"enabled"}    (toggle)
- PUT   /environments/{api_key}/featurestates/{id}/  {"enabled","feature_state_value","feature"}
- GET   /projects/                                                 (flag catalogue)
- GET   /environments/?project={id}
- GET   /projects/{id}/features/
- GET   /environments/{api_key}/featurestates/                      (all states, for live view)
- POST  /projects/{id}/features/  {"name","description","default_enabled"}   (create a flag)
- GET   /projects/{id}/feature-health/providers/                    (Feature Health webhook)
Authentication: `Authorization: Api-Key <organisation key>`. Feature Health events go to the
provider's webhook URL, which needs no key.

Environments with v2 feature versioning reject direct feature-state writes; v0.1 detects
this and refuses rather than attempting an unsupported write.
"""

from dataclasses import dataclass
from typing import Any

import httpx

from app.core.errors import AppError, UpstreamError


class FlagsmithNotConfigured(AppError):
    status_code = 503
    code = "flagsmith_not_configured"


class UnsupportedEnvironment(AppError):
    status_code = 422
    code = "flagsmith_unsupported_environment"


@dataclass(frozen=True)
class FeatureState:
    id: int
    feature_id: int
    enabled: bool
    value: Any

    def as_state(self) -> dict[str, Any]:
        return {"enabled": self.enabled, "value": self.value}


class FlagsmithClient:
    def __init__(self, base_url: str, api_key: str | None, timeout: float = 10.0,
                 transport: httpx.BaseTransport | None = None) -> None:
        self._api_key = api_key
        self._client = httpx.Client(
            base_url=base_url.rstrip("/"),
            timeout=timeout,
            transport=transport,
            headers={"Authorization": f"Api-Key {api_key}"} if api_key else {},
        )

    @property
    def configured(self) -> bool:
        return bool(self._api_key)

    def close(self) -> None:
        self._client.close()

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        if not self.configured:
            raise FlagsmithNotConfigured(
                "FLAGMESH_FLAGSMITH_API_KEY is not set on the FlagMesh server"
            )
        try:
            response = self._client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise UpstreamError(f"Flagsmith request failed: {exc.__class__.__name__}") from exc
        if response.status_code >= 400:
            raise UpstreamError(
                f"Flagsmith returned HTTP {response.status_code}",
                details={"path": path, "body": response.text[:500]},
            )
        return response.json() if response.content else None

    def ensure_supported_environment(self, environment_key: str) -> dict[str, Any]:
        env = self._request("GET", f"/environments/{environment_key}/")
        if env.get("use_v2_feature_versioning"):
            raise UnsupportedEnvironment(
                "Environment uses v2 feature versioning, which FlagMesh v0.1 does not write to",
                details={"environment": environment_key},
            )
        return env

    def get_feature_state(self, environment_key: str, feature_name: str) -> FeatureState:
        data = self._request(
            "GET",
            f"/environments/{environment_key}/featurestates/",
            params={"feature_name": feature_name},
        )
        results = data.get("results", data) if isinstance(data, dict) else data
        # Environment-default state only: identity and segment overrides are excluded.
        matches = [
            r for r in results
            if r.get("identity") is None and r.get("feature_segment") is None
        ]
        if not matches:
            raise UpstreamError(
                "Feature not found in Flagsmith environment",
                details={"environment": environment_key, "feature": feature_name},
            )
        row = matches[0]
        feature = row.get("feature")
        feature_id = feature["id"] if isinstance(feature, dict) else feature
        return FeatureState(
            id=row["id"],
            feature_id=feature_id,
            enabled=bool(row.get("enabled")),
            value=row.get("feature_state_value"),
        )

    def _all(self, path: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Follows DRF pagination (results/next) up to 20 pages; plain lists pass through."""
        out: list[dict[str, Any]] = []
        params = dict(params or {}, page_size=100)
        for page in range(1, 21):
            data = self._request("GET", path, params={**params, "page": page})
            if isinstance(data, list):
                return data
            out.extend(data.get("results", []))
            if not data.get("next"):
                break
        return out

    def call(self, method: str, path: str, **kwargs: Any) -> Any:
        """Management API call for integration settings (see ``integrations.py``)."""
        return self._request(method, path, **kwargs)

    def list_projects(self) -> list[dict[str, Any]]:
        return self._all("/projects/")

    def list_environments(self, project_id: int) -> list[dict[str, Any]]:
        return self._all("/environments/", {"project": project_id})

    def list_flags(self, project_id: int) -> list[dict[str, Any]]:
        return self._all(f"/projects/{project_id}/features/")

    def list_states(self, environment_key: str) -> list[dict[str, Any]]:
        """Environment-default state of every flag (identity and segment overrides excluded)."""
        rows = self._all(f"/environments/{environment_key}/featurestates/")
        return [r for r in rows if r.get("identity") is None and r.get("feature_segment") is None]

    def create_flag(self, project_id: int, name: str, description: str,
                    default_enabled: bool) -> dict[str, Any]:
        """Creates a flag in every environment of the project, with the given default state."""
        body = {"name": name, "description": description, "default_enabled": default_enabled}
        return self._request("POST", f"/projects/{project_id}/features/", json=body)

    def set_feature_state(
        self, environment_key: str, state: FeatureState, enabled: bool, value: Any = None,
        set_value: bool = False,
    ) -> None:
        path = f"/environments/{environment_key}/featurestates/{state.id}/"
        if set_value:
            body = {"feature": state.feature_id, "enabled": enabled, "feature_state_value": value}
            self._request("PUT", path, json=body)
        else:
            self._request("PATCH", path, json={"enabled": enabled})


    # --- Feature Health ---------------------------------------------------------------------

    def feature_health_webhook(self, project_id: int) -> str | None:
        """Webhook URL of the project's "Webhook" Feature Health provider, or None.

        Flagsmith builds the URL from the host it was called on (often localhost), so the path
        is re-based onto the API URL this client already reaches.
        """
        try:
            rows = self._request("GET", f"/projects/{project_id}/feature-health/providers/")
        except UpstreamError as exc:
            if "HTTP 404" in exc.message:  # a Flagsmith without Feature Health
                return None
            raise
        rows = rows.get("results", []) if isinstance(rows, dict) else (rows or [])
        url = next((r.get("webhook_url") for r in rows if r.get("name") == "Webhook"), None)
        if not url or "/feature-health/" not in url:
            return None
        base = str(self._client.base_url).rstrip("/")
        return f"{base}/feature-health/{url.split('/feature-health/', 1)[1]}"

    def send_feature_health(self, webhook_url: str, payload: dict[str, Any]) -> None:
        """POST an event to a Feature Health webhook. The URL is the credential: no API key."""
        request = self._client.build_request("POST", webhook_url, json=payload)
        request.headers.pop("Authorization", None)
        try:
            response = self._client.send(request)
        except httpx.HTTPError as exc:
            raise UpstreamError(f"Feature Health webhook failed: {exc.__class__.__name__}") from exc
        if response.status_code >= 400:
            raise UpstreamError(f"Feature Health webhook returned HTTP {response.status_code}")


def feature_health_event(feature_name: str, status: str, environment_name: str | None,
                         reason_text: str, reason_url: str | None) -> dict[str, Any]:
    """Flagsmith's Webhook provider schema: feature, status (healthy|unhealthy), optional
    environment (by name) and reason {text_blocks, url_blocks}. Checked against Flagsmith
    2.287.0 (`features/feature_health/providers/webhook/types.py`)."""
    payload: dict[str, Any] = {
        "feature": feature_name,
        "status": status,
        "reason": {"text_blocks": [{"title": "FlagMesh", "text": reason_text}], "url_blocks": []},
    }
    if environment_name:
        payload["environment"] = environment_name
    if reason_url:
        payload["reason"]["url_blocks"].append({"title": "FlagMesh incident", "url": reason_url})
    return payload
