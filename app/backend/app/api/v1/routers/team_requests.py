"""Team requests: ask for a backup, dependency, access or review; the owning role picks it up."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.database.base import get_session
from app.domain.enums import Role
from app.security.rbac import Permission
from app.services import team_requests as svc

router = APIRouter(prefix="/workspaces/{workspace}/requests", tags=["requests"])
# Everyone who can open the workspace can ask; who may act is checked per request kind.
READ = Depends(require(Permission.READ))


class RequestIn(BaseModel):
    kind: Literal["question", "backup", "dependency", "report", "review", "access", "integration",
                  "resource"]
    title: str = Field(min_length=3, max_length=200)
    detail: str | None = Field(default=None, max_length=2000)
    priority: Literal["low", "normal", "high", "urgent"] = "normal"
    incident_id: str | None = Field(default=None, max_length=32)
    subject: str | None = Field(default=None, max_length=120)
    subject_type: Literal["service", "feature", "incident"] | None = None
    subject_key: str | None = Field(default=None, max_length=120)
    topic: str | None = Field(default=None, max_length=40)


class RequestUpdate(BaseModel):
    status: Literal["in_progress", "done", "declined", "withdrawn"]
    resolution: str | None = Field(default=None, max_length=1000)


@router.get("")
def list_requests(state: Literal["open", "closed", "all"] = Query("all"), p: Principal = READ,
                  session: Session = Depends(get_session)) -> list[dict]:
    return svc.listing(session, p.ws, p.user.id, Role(p.role), state)


@router.post("", status_code=201)
def create_request(body: RequestIn, p: Principal = READ,
                   session: Session = Depends(get_session)) -> dict:
    return svc.create(session, p.ws, p.user.id, Role(p.role), **body.model_dump())


@router.patch("/{request_id}")
def update_request(request_id: str, body: RequestUpdate, p: Principal = READ,
                   session: Session = Depends(get_session)) -> dict:
    return svc.update(session, p.ws, p.user.id, Role(p.role), request_id, status=body.status,
                      resolution=body.resolution)
