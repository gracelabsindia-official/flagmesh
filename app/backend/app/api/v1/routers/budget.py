"""Budget decisions: leadership (and admins) add or cut a service's monthly budget."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.database.base import get_session
from app.security.rbac import Permission
from app.services import budget as svc

router = APIRouter(prefix="/workspaces/{workspace}/budget", tags=["budget"])


class BudgetIn(BaseModel):
    change: Literal["add", "cut"]
    amount: int = Field(gt=0, le=10_000_000)
    reason: str = Field(min_length=3, max_length=500)
    request_id: str | None = Field(default=None, max_length=32)


@router.get("")
def list_decisions(p: Principal = Depends(require(Permission.READ)),
                   session: Session = Depends(get_session)) -> list[dict]:
    """Every budget decision, newest first, read from the activity log."""
    return svc.decisions(session, p.ws)


@router.post("/{key}", status_code=201)
def decide(key: str, body: BudgetIn, p: Principal = Depends(require(Permission.BUDGET_DECIDE)),
           session: Session = Depends(get_session)) -> dict:
    """Add or cut what this service may spend a month; optionally answers a budget request."""
    return svc.decide(session, p.ws, p.user.id, key, change=body.change, amount=body.amount,
                      reason=body.reason, request_id=body.request_id)
