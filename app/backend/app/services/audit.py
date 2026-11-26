"""Append-only audit log with a per-workspace hash chain for tamper evidence.

The chain detects edits or deletions made outside the application. It is not a substitute for
database-level protections (restricted DB roles, WORM backups) in production.
"""

import hashlib
import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.observability import correlation_id_var
from app.database.models import AuditEvent

GENESIS = "0" * 64


@dataclass(frozen=True)
class Actor:
    type: str  # user | system | integration
    id: str | None

    @staticmethod
    def system() -> "Actor":
        return Actor("system", None)


def _canonical(event: AuditEvent) -> str:
    at = as_utc(event.at)
    return json.dumps(
        {
            "workspace_id": event.workspace_id,
            "at": at.isoformat() if at else None,
            "actor_type": event.actor_type,
            "actor_id": event.actor_id,
            "action": event.action,
            "target_type": event.target_type,
            "target_id": event.target_id,
            "incident_id": event.incident_id,
            "outcome": event.outcome,
            "details": event.details,
            "prev_hash": event.prev_hash,
        },
        sort_keys=True,
        default=str,
    )


def _last_hash(session: Session, workspace_id: str) -> str:
    if session.get_bind().dialect.name == "postgresql":
        # Serialise appends per workspace for the rest of the transaction so concurrent
        # writers cannot fork the chain.
        session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"audit:{workspace_id}"}
        )
    stmt = (
        select(AuditEvent.hash)
        .where(AuditEvent.workspace_id == workspace_id)
        .order_by(AuditEvent.seq.desc())
        .limit(1)
    )
    return session.scalar(stmt) or GENESIS


def record(
    session: Session,
    *,
    workspace_id: str,
    actor: Actor,
    action: str,
    target_type: str,
    target_id: str | None = None,
    incident_id: str | None = None,
    outcome: str = "success",
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    """Add an audit event to the current transaction. Caller commits."""
    event = AuditEvent(
        workspace_id=workspace_id,
        at=utcnow(),
        actor_type=actor.type,
        actor_id=actor.id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        incident_id=incident_id,
        outcome=outcome,
        details=details or {},
        correlation_id=correlation_id_var.get(),
        prev_hash=_last_hash(session, workspace_id),
    )
    event.hash = hashlib.sha256(_canonical(event).encode()).hexdigest()
    session.add(event)
    session.flush()
    return event


def verify_chain(session: Session, workspace_id: str) -> tuple[bool, int | None]:
    """Return (ok, first_bad_seq)."""
    prev = GENESIS
    stmt = select(AuditEvent).where(AuditEvent.workspace_id == workspace_id)
    for event in session.scalars(stmt.order_by(AuditEvent.seq)):
        expected = hashlib.sha256(_canonical(event).encode()).hexdigest()
        if event.prev_hash != prev or event.hash != expected:
            return False, event.seq
        prev = event.hash
    return True, None
