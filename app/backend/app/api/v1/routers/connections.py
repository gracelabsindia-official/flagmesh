"""Settings → Connections: everything a platform admin wires up, in one place.

Tools FlagMesh reads, alert sources that push into FlagMesh, and Flagsmith's own integrations
(through its Management API). All routes need ``workspace.admin``; every change is audited.
"""

from typing import Any

from fastapi import APIRouter, Depends, Path, Query
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.api.v1.dependencies.flagsmith import workspace_flagsmith
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.database.base import get_session
from app.integrations.flagsmith import integrations as fsi
from app.integrations.flagsmith.client import FlagsmithClient
from app.security.rbac import Permission
from app.services import audit
from app.services import connections as svc

router = APIRouter(prefix="/workspaces/{workspace}/connections", tags=["connections"])
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))
FLAGSMITH = Depends(workspace_flagsmith)
KIND = Path(pattern=r"^(prometheus|alertmanager|grafana|airflow|datahub|flagsmith)$")
SPEC = Path(pattern=r"^[a-z-]{2,32}$")


class ConnectionIn(BaseModel):
    base_url: str = Field(min_length=8, max_length=500)
    token: str | None = Field(default=None, max_length=2000)


class FlagsmithIntegrationIn(BaseModel):
    project_id: int
    environment_key: str | None = Field(default=None, max_length=100)
    config_id: int | None = None
    values: dict[str, Any] = Field(default_factory=dict)


class FeatureHealthIn(BaseModel):
    project_id: int
    name: str = Field(default="Grafana", max_length=40)


@router.get("")
def list_connections(p: Principal = ADMIN, session: Session = Depends(get_session)) -> dict:
    return {"tools": svc.describe(session, p.ws), "intake": svc.intake_status(session, p.ws),
            "workspace": p.workspace.slug}


@router.put("/{kind}")
def save_connection(body: ConnectionIn, kind: str = KIND, p: Principal = ADMIN,
                    session: Session = Depends(get_session),
                    s: Settings = Depends(get_settings)) -> dict:
    row = svc.save(session, s, p.ws, p.actor.id or "", kind, body.base_url, body.token)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="connection.saved",
                 target_type="connection", target_id=kind,
                 details={"base_url": row.base_url, "token_changed": bool(body.token)})
    session.commit()
    return svc._out(kind, row)


@router.delete("/{kind}")
def delete_connection(kind: str = KIND, p: Principal = ADMIN,
                      session: Session = Depends(get_session)) -> dict:
    if svc.remove(session, p.ws, kind):
        audit.record(session, workspace_id=p.ws, actor=p.actor, action="connection.removed",
                     target_type="connection", target_id=kind, details={})
        session.commit()
    return svc._out(kind, None)


@router.post("/{kind}/test")
async def test_connection(kind: str = KIND, p: Principal = ADMIN,
                          session: Session = Depends(get_session),
                          s: Settings = Depends(get_settings)) -> dict:
    out = await run_in_threadpool(svc.test, session, s, p.ws, kind)
    session.commit()
    return out


def _projects(fs: FlagsmithClient) -> list[dict]:
    return [{"id": proj["id"], "name": proj.get("name", str(proj["id"])),
             "environments": [{"key": e["api_key"], "name": e.get("name", e["api_key"])}
                              for e in fs.list_environments(proj["id"])]}
            for proj in fs.list_projects()]


@router.get("/flagsmith")
def flagsmith_integrations(p: Principal = ADMIN, fs: FlagsmithClient = FLAGSMITH,
                           project_id: int | None = Query(default=None),
                           environment_key: str | None = Query(default=None, max_length=100)
                           ) -> dict:
    if not fs.configured:
        return {"configured": False, "projects": [], "integrations": [], "feature_health": None}
    try:
        projects = _projects(fs)
    except AppError as exc:
        return {"configured": True, "error": exc.message, "projects": [], "integrations": [],
                "feature_health": None}
    if not projects:
        return {"configured": True, "projects": [], "integrations": [], "feature_health": None}
    proj = next((x for x in projects if x["id"] == project_id), projects[0])
    keys = [e["key"] for e in proj["environments"]]
    env = environment_key if environment_key in keys else (keys[0] if keys else None)
    return {"configured": True, "projects": projects, "project_id": proj["id"],
            "environment_key": env, "integrations": fsi.describe(fs, proj["id"], env),
            "feature_health": fsi.feature_health(fs, proj["id"])}


@router.put("/flagsmith/{spec_id}")
def save_flagsmith_integration(body: FlagsmithIntegrationIn, spec_id: str = SPEC,
                               p: Principal = ADMIN, fs: FlagsmithClient = FLAGSMITH,
                               session: Session = Depends(get_session)) -> dict:
    row = fsi.save(fs, spec_id, body.project_id, body.environment_key, body.values,
                   body.config_id)
    audit.record(session, workspace_id=p.ws, actor=p.actor,
                 action="flagsmith.integration_saved", target_type="flagsmith_integration",
                 target_id=spec_id, details={"project_id": body.project_id,
                                             "environment_key": body.environment_key,
                                             "fields": sorted(body.values)})
    session.commit()
    return row


@router.delete("/flagsmith/{spec_id}/{config_id}")
def delete_flagsmith_integration(config_id: int, spec_id: str = SPEC,
                                 project_id: int = Query(),
                                 environment_key: str | None = Query(default=None,
                                                                     max_length=100),
                                 p: Principal = ADMIN, fs: FlagsmithClient = FLAGSMITH,
                                 session: Session = Depends(get_session)) -> dict:
    fsi.remove(fs, spec_id, project_id, environment_key, config_id)
    audit.record(session, workspace_id=p.ws, actor=p.actor,
                 action="flagsmith.integration_removed", target_type="flagsmith_integration",
                 target_id=spec_id, details={"project_id": project_id,
                                             "environment_key": environment_key})
    session.commit()
    return {"removed": True}


@router.post("/flagsmith-feature-health")
def add_feature_health(body: FeatureHealthIn, p: Principal = ADMIN,
                       fs: FlagsmithClient = FLAGSMITH,
                       session: Session = Depends(get_session)) -> dict:
    out = fsi.add_feature_health(fs, body.project_id, body.name)
    audit.record(session, workspace_id=p.ws, actor=p.actor,
                 action="flagsmith.feature_health_added", target_type="flagsmith_project",
                 target_id=str(body.project_id), details={"provider": body.name})
    session.commit()
    return out
