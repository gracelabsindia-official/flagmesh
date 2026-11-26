"""Flagsmith flag catalogue: projects, environments, flags and their live states; create a flag.

Lets people pick an existing flag (and the environment for a backup) instead of typing names,
create the flag in Flagsmith when the feature is new, and see what every flag is set to right
now and when it last changed. The org API key stays on the server.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.api.v1.dependencies.flagsmith import workspace_flagsmith
from app.core.errors import AppError
from app.database.base import get_session
from app.integrations.flagsmith.client import FlagsmithClient
from app.schemas.registry import (
    FlagCreateIn,
    FlagsmithCatalog,
    FlagsmithEnvironment,
    FlagsmithFlag,
    FlagsmithProject,
    FlagsmithState,
)
from app.security.rbac import Permission
from app.services import audit

router = APIRouter(prefix="/workspaces/{workspace}/flagsmith", tags=["flagsmith"])
FLAGSMITH = Depends(workspace_flagsmith)


@router.get("/catalog", response_model=FlagsmithCatalog)
def catalog(p: Principal = Depends(require(Permission.READ)),
            flagsmith: FlagsmithClient = FLAGSMITH) -> FlagsmithCatalog:
    if not flagsmith.configured:
        return FlagsmithCatalog(configured=False)
    try:
        projects = [_project(flagsmith, proj) for proj in flagsmith.list_projects()]
    except AppError as exc:
        # Shown in the UI; the forms fall back to typing names by hand.
        return FlagsmithCatalog(configured=True, error=exc.message)
    return FlagsmithCatalog(configured=True, projects=projects)


def _project(flagsmith: FlagsmithClient, proj: dict) -> FlagsmithProject:
    flags = [FlagsmithFlag.model_validate(f) for f in flagsmith.list_flags(proj["id"])]
    names = {f.id: f.name for f in flags}
    environments = []
    for env in flagsmith.list_environments(proj["id"]):
        states = []
        for row in flagsmith.list_states(env["api_key"]):
            feature = row.get("feature")
            fid = feature["id"] if isinstance(feature, dict) else feature
            if fid in names:
                states.append(FlagsmithState(
                    flag=names[fid], enabled=bool(row.get("enabled")),
                    value=row.get("feature_state_value"), updated_at=row.get("updated_at")))
        environments.append(FlagsmithEnvironment(key=env["api_key"], name=env["name"],
                                                 states=states))
    return FlagsmithProject(id=proj["id"], name=proj["name"], environments=environments,
                            flags=flags)


@router.post("/flags", response_model=FlagsmithFlag, status_code=201)
def create_flag(body: FlagCreateIn, p: Principal = Depends(require(Permission.REGISTRY_WRITE)),
                session: Session = Depends(get_session),
                flagsmith: FlagsmithClient = FLAGSMITH) -> FlagsmithFlag:
    created = flagsmith.create_flag(body.project_id, body.name, body.description,
                                    body.default_enabled)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="flagsmith.flag_created",
                 target_type="flagsmith_flag", target_id=str(created.get("id")),
                 details={"project_id": body.project_id, "name": body.name,
                          "default_enabled": body.default_enabled})
    session.commit()
    return FlagsmithFlag.model_validate(created)
