"""Budget decisions: leadership adds or cuts what a service may spend a month.

A decision changes the service's monthly cost (the number the Services and Leadership views
total), can answer an engineer's "vendor, budget or capacity" request in the same step, and is
recorded in the activity log with the amount, the before and after, and the reason. The list of
decisions is read back from the log, so there is one record of who decided what.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import AppError, Conflict, NotFound
from app.database.models import AuditEvent, Resource, TeamRequest
from app.repositories import registry as repo
from app.services import audit
from app.services.audit import Actor

ACTION = "budget.decided"


def decide(session: Session, ws_id: str, user_id: str, key: str, *, change: str, amount: int,
           reason: str, request_id: str | None = None) -> dict:
    if change not in ("add", "cut"):
        raise AppError("A budget decision adds or cuts.")
    r: Resource = repo.resource_by_key(session, ws_id, key)
    before = r.monthly_cost or 0
    if change == "cut" and amount > before:
        raise AppError(f"{r.name} costs ${before:,} a month; you can cut at most that.")
    after = before + amount if change == "add" else before - amount
    req = None
    if request_id:
        req = session.get(TeamRequest, request_id)
        if req is None or req.workspace_id != ws_id or req.kind != "resource":
            raise NotFound("That budget request is not in this workspace")
        if req.status not in ("open", "in_progress"):
            raise Conflict("That request is already closed.")
    r.monthly_cost = after
    sign = "+" if change == "add" else "-"
    note = reason.strip()
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id), action=ACTION,
                 target_type="resource", target_id=r.id,
                 details={"key": r.key, "name": r.name, "change": change, "amount": amount,
                          "before": before, "after": after, "reason": note,
                          "request_id": request_id})
    if req is not None:
        req.status, req.closed_at = "done", utcnow()
        req.assignee_id = req.assignee_id or user_id
        req.resolution = f"Budget {sign}${amount:,}/month for {r.name}: {note}"[:1000]
        audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                     action="request.done", target_type="request", target_id=req.id,
                     incident_id=req.incident_id,
                     details={"title": req.title, "from": "open", "to": "done",
                              "comment": req.resolution})
    session.commit()
    return {"key": r.key, "name": r.name, "change": change, "amount": amount, "before": before,
            "after": after, "reason": note, "request_id": request_id}


def decisions(session: Session, ws_id: str, limit: int = 50) -> list[dict]:
    rows = session.scalars(select(AuditEvent).where(
        AuditEvent.workspace_id == ws_id, AuditEvent.action == ACTION)
        .order_by(AuditEvent.seq.desc()).limit(limit)).all()
    return [{**e.details, "at": e.at.isoformat(), "actor_id": e.actor_id} for e in rows]
