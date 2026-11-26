"""Team requests. Anyone in the workspace can ask; the role that owns that kind of work (or an
admin) picks it up and closes it. Access requests are seen only by the asker and admins, and
nobody closes their own access request. Every change goes to the activity log."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import AppError, Conflict, Forbidden, NotFound
from app.database.models import Feature, Incident, Resource, TeamRequest
from app.domain.enums import Role
from app.services import audit
from app.services.audit import Actor

# kind -> (role that owns it, plain words)
KINDS: dict[str, tuple[Role, str]] = {
    "question": (Role.COMMANDER, "Ask about a service, feature or incident"),
    "backup": (Role.ENGINEER, "Add or change a backup"),
    "dependency": (Role.ENGINEER, "Map a service or dependency"),
    "report": (Role.COMMANDER, "Report a problem users see"),
    "review": (Role.COMMANDER, "Review an incident"),
    "access": (Role.ADMIN, "Access or role change"),
    "integration": (Role.ADMIN, "Connect a tool"),
    # Engineers ask for what a backup needs: a second vendor, an account, budget, capacity.
    # Leadership holds the budget, so it decides.
    "resource": (Role.LEADERSHIP, "Request a vendor, budget or capacity"),
}
PRIORITIES = ("low", "normal", "high", "urgent")
OPEN = ("open", "in_progress")
CLOSED = ("done", "declined", "withdrawn")


def _visible(r: TeamRequest, user_id: str, role: Role) -> bool:
    return r.kind != "access" or role == Role.ADMIN or r.created_by == user_id


def _can_work(r: TeamRequest, role: Role) -> bool:
    return role in (Role.ADMIN, Role(r.owner_role))


def _who(r: TeamRequest) -> str:
    return f"{KINDS[r.kind][1]} requests are handled by {Role(r.owner_role).value}s or admins."


def out(r: TeamRequest, user_id: str, role: Role) -> dict:
    mine = r.created_by == user_id
    work = _can_work(r, role) and r.status in OPEN
    return {"id": r.id, "kind": r.kind, "kind_label": KINDS[r.kind][1], "title": r.title,
            "detail": r.detail, "priority": r.priority, "status": r.status,
            "owner_role": r.owner_role, "created_by": r.created_by, "assignee_id": r.assignee_id,
            "incident_id": r.incident_id, "subject": r.subject, "resolution": r.resolution,
            "subject_type": r.subject_type, "subject_key": r.subject_key, "topic": r.topic,
            "created_at": r.created_at.isoformat(), "updated_at": r.updated_at.isoformat(),
            "closed_at": r.closed_at.isoformat() if r.closed_at else None, "mine": mine,
            "can_work": work, "can_close": work and not (r.kind == "access" and mine),
            "can_withdraw": mine and r.status in OPEN}


def listing(session: Session, ws_id: str, user_id: str, role: Role, state: str) -> list[dict]:
    q = select(TeamRequest).where(TeamRequest.workspace_id == ws_id)
    if state in ("open", "closed"):
        q = q.where(TeamRequest.status.in_(OPEN if state == "open" else CLOSED))
    rows = session.scalars(q.order_by(TeamRequest.created_at.desc()).limit(200)).all()
    return [out(r, user_id, role) for r in rows if _visible(r, user_id, role)]


def create(session: Session, ws_id: str, user_id: str, role: Role, *, kind: str, title: str,
           detail: str | None, priority: str, incident_id: str | None,
           subject: str | None, subject_type: str | None = None, subject_key: str | None = None,
           topic: str | None = None) -> dict:
    if kind not in KINDS:
        raise AppError("Pick what kind of request this is.")
    if priority not in PRIORITIES:
        raise AppError("Priority is low, normal, high or urgent.")
    if subject_type == "incident":
        incident_id = subject_key
    elif subject_type in ("service", "feature"):
        model = Resource if subject_type == "service" else Feature
        name = session.scalar(select(model.name).where(model.workspace_id == ws_id,
                                                        model.key == subject_key))
        if name is None:
            raise NotFound(f"That {subject_type} is not in this workspace")
        subject = subject or name
    elif subject_type is not None:
        raise AppError("A request is about a service, a feature or an incident.")
    if incident_id and not session.scalar(select(Incident.id).where(
            Incident.id == incident_id, Incident.workspace_id == ws_id)):
        raise NotFound("That incident is not in this workspace")
    r = TeamRequest(workspace_id=ws_id, kind=kind, title=title.strip(),
                    detail=(detail or "").strip() or None, priority=priority, status="open",
                    owner_role=KINDS[kind][0].value, created_by=user_id,
                    incident_id=incident_id or None, subject=(subject or "").strip() or None,
                    subject_type=subject_type, subject_key=subject_key,
                    topic=(topic or "").strip()[:40] or None)
    session.add(r)
    session.flush()
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="request.created", target_type="request", target_id=r.id,
                 incident_id=r.incident_id,
                 details={"kind": kind, "title": r.title, "priority": priority,
                          "owner_role": r.owner_role, "about": r.subject, "topic": r.topic})
    session.commit()
    return out(r, user_id, role)


def update(session: Session, ws_id: str, user_id: str, role: Role, request_id: str, *,
           status: str, resolution: str | None) -> dict:
    r = session.get(TeamRequest, request_id)
    if r is None or r.workspace_id != ws_id or not _visible(r, user_id, role):
        raise NotFound("That request is not in this workspace")
    if r.status in CLOSED:
        raise Conflict("This request is already closed.")
    view = out(r, user_id, role)
    note = (resolution or "").strip()
    if status == "withdrawn":
        if not view["can_withdraw"]:
            raise Forbidden("Only the person who asked can withdraw a request.")
    elif status == "in_progress":
        if not view["can_work"]:
            raise Forbidden(_who(r))
        r.assignee_id = user_id
    elif status in ("done", "declined"):
        if not view["can_close"]:
            raise Forbidden("Someone else closes this one: nobody grants their own access."
                            if view["can_work"] else _who(r))
        if status == "declined" and not note:
            raise AppError("Say why it was declined.")
        r.assignee_id = r.assignee_id or user_id
    else:
        raise AppError("Status is in_progress, done, declined or withdrawn.")
    before = r.status
    r.status = status
    r.resolution = note or r.resolution
    if status in CLOSED:
        r.closed_at = utcnow()
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action=f"request.{status}", target_type="request", target_id=r.id,
                 incident_id=r.incident_id,
                 details={"title": r.title, "from": before, "to": status,
                          "comment": note or None})
    session.commit()
    return out(r, user_id, role)
