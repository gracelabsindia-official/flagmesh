"""In-memory Flagsmith Management API served through httpx.MockTransport.

Implements only the endpoints FlagMesh calls, with the response shapes of the real API, so the
production FlagsmithClient code path (HTTP, auth header, parsing) is exercised in tests.
"""

import json
from dataclasses import dataclass, field
from typing import Any

import httpx


@dataclass
class FakeFlagsmith:
    api_key: str = "test-key"
    # env_key -> {"v2": bool, "features": {name: {"id", "feature", "enabled", "value"}}}
    envs: dict[str, dict[str, Any]] = field(default_factory=dict)
    writes: list[dict[str, Any]] = field(default_factory=list)
    fail_next_writes: int = 0
    ignore_writes: bool = False
    down: bool = False
    # Feature Health: a "Webhook" provider exists when health_provider is True; events land here.
    health_provider: bool = False
    health_events: list[dict[str, Any]] = field(default_factory=list)
    _next_id: int = 100

    def add(self, env: str, name: str, enabled: bool, value: Any = None, v2: bool = False) -> None:
        e = self.envs.setdefault(env, {"v2": v2, "features": {}})
        self._next_id += 1
        e["features"][name] = {"id": self._next_id, "feature": self._next_id + 1000,
                               "enabled": enabled, "value": value}

    def state(self, env: str, name: str) -> dict[str, Any]:
        f = self.envs[env]["features"][name]
        return {"enabled": f["enabled"], "value": f["value"]}

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self._handle)

    def _handle(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("flagsmith down")
        parts = [p for p in request.url.path.split("/") if p][2:]  # drop api/v1
        if parts[:1] == ["feature-health"]:
            return self._health_event(request, parts)
        if request.headers.get("authorization") != f"Api-Key {self.api_key}":
            return httpx.Response(401, json={"detail": "Invalid token"})
        if parts and parts[0] == "projects" or parts == ["environments"]:
            return self._catalog(request, parts)
        if len(parts) < 2 or parts[0] != "environments" or parts[1] not in self.envs:
            return httpx.Response(404, json={"detail": "Not found"})
        env = self.envs[parts[1]]
        if len(parts) == 2:
            return httpx.Response(200, json={"api_key": parts[1], "name": parts[1], "project": 1,
                                             "use_v2_feature_versioning": env["v2"]})
        if parts[2] != "featurestates":
            return httpx.Response(404)
        if len(parts) == 3 and request.method == "GET":
            name = request.url.params.get("feature_name")
            rows = [
                {"id": f["id"], "feature": f["feature"], "enabled": f["enabled"],
                 "feature_state_value": f["value"], "identity": None, "feature_segment": None,
                 "updated_at": "2026-11-20T08:00:00Z"}
                for n, f in env["features"].items() if name is None or n == name
            ]
            return httpx.Response(200, json={"count": len(rows), "results": rows})
        if len(parts) == 4 and request.method in ("PUT", "PATCH"):
            fs_id = int(parts[3])
            target = next((f for f in env["features"].values() if f["id"] == fs_id), None)
            if target is None:
                return httpx.Response(404)
            if self.fail_next_writes > 0:
                self.fail_next_writes -= 1
                return httpx.Response(503, json={"detail": "unavailable"})
            body = json.loads(request.content)
            self.writes.append({"method": request.method, "id": fs_id, "body": body})
            if not self.ignore_writes:
                target["enabled"] = body.get("enabled", target["enabled"])
                if "feature_state_value" in body:
                    target["value"] = body["feature_state_value"]
            return httpx.Response(200, json={"id": fs_id})
        return httpx.Response(405)

    # One project (id 1) holding every environment, like the quickstart's "Demo app".
    def _catalog(self, request: httpx.Request, parts: list[str]) -> httpx.Response:
        if parts == ["projects"]:
            return httpx.Response(200, json=[{"id": 1, "name": "Demo app"}])
        if parts == ["environments"]:
            rows = [{"api_key": k, "name": k} for k in self.envs]
            return httpx.Response(200, json={"count": len(rows), "next": None, "results": rows})
        if parts[1:] == ["1", "feature-health", "providers"]:
            if request.method == "POST":
                if json.loads(request.content).get("name") not in ("Webhook", "Grafana"):
                    return httpx.Response(400, json={"name": ["not a valid choice"]})
                self.health_provider = True
            rows = [{"name": "Webhook", "project": 1,
                     "webhook_url": "http://localhost:8000/api/v1/feature-health/tok/sig"}]
            if request.method == "POST":
                return httpx.Response(201, json=rows[0])
            return httpx.Response(200, json=rows if self.health_provider else [])
        if parts[1:] != ["1", "features"]:
            return httpx.Response(404, json={"detail": "Not found"})
        if request.method == "POST":
            body = json.loads(request.content)
            if any(body["name"] in e["features"] for e in self.envs.values()):
                return httpx.Response(400, json={"name": ["already exists"]})
            for env in self.envs:
                self.add(env, body["name"], enabled=body.get("default_enabled", False))
            self.writes.append({"method": "POST", "body": body})
            fid = next(iter(self.envs.values()))["features"][body["name"]]["feature"]
            return httpx.Response(201, json={"id": fid, "name": body["name"],
                                             "description": body.get("description"),
                                             "default_enabled": body.get("default_enabled")})
        flags = {n: f["feature"] for e in self.envs.values() for n, f in e["features"].items()}
        rows = [{"id": i, "name": n, "description": None, "default_enabled": False}
                for n, i in flags.items()]
        return httpx.Response(200, json={"count": len(rows), "next": None, "results": rows})

    def _health_event(self, request: httpx.Request, parts: list[str]) -> httpx.Response:
        # The webhook URL is the credential; Flagsmith ignores (and must not get) the API key.
        if not self.health_provider or parts[1:] != ["tok", "sig"] or request.method != "POST":
            return httpx.Response(404)
        self.health_events.append({"host": request.url.host,
                                   "auth": request.headers.get("authorization"),
                                   **json.loads(request.content)})
        return httpx.Response(200)
