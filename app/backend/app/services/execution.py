"""Worker-side execution of approved action requests through the Flagsmith Management API.

Per item, in order:
1. Read current state. If it already equals the target (e.g. a retry after a partial run),
   mark VERIFIED without writing. If it differs from the captured prior state, stop: the
   feature drifted and a human must decide.
2. Write the target state.
3. Re-read and compare. Only a matching read marks the item VERIFIED.
Execution stops at the first failure; later items stay PENDING. Progress is committed per item.
"""

import logging
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import AppError, UpstreamError
from app.database.models import ActionItem, ActionRequest, Workspace
from app.domain.enums import ItemResult, RequestKind, RequestStatus
from app.integrations.flagsmith.client import FlagsmithClient, feature_health_event
from app.services import audit, states
from app.services.actions import items_for
from app.services.audit import Actor
from app.services.jobs import Handler, RetryableError

log = logging.getLogger("flagmesh.execution")
ACTOR = Actor("system", "executor")


class _ItemFailure(Exception):
    pass


def _apply_item(flagsmith: FlagsmithClient, item: ActionItem) -> None:
    current = flagsmith.get_feature_state(item.environment_key, item.flagsmith_feature_name)
    observed = current.as_state()
    if states.matches(observed, item.target_state):
        item.observed_state = observed
        item.result = ItemResult.VERIFIED
        return
    if item.prior_state is not None and not states.same_state(observed, item.prior_state):
        item.observed_state = observed
        raise _ItemFailure("Feature state changed since the request was proposed (drift)")
    flagsmith.set_feature_state(
        item.environment_key, current,
        enabled=bool(item.target_state["enabled"]),
        value=item.target_state.get("value"),
        set_value=bool(item.target_state.get("set_value")),
    )
    item.result = ItemResult.APPLIED
    after = flagsmith.get_feature_state(item.environment_key, item.flagsmith_feature_name)
    item.observed_state = after.as_state()
    if not states.matches(item.observed_state, item.target_state):
        raise _ItemFailure("Post-write verification did not match the target state")
    item.result = ItemResult.VERIFIED


def _finish(session: Session, req: ActionRequest, status: RequestStatus,
            reason: str | None = None) -> None:
    req.status = status
    req.completed_at = utcnow()
    req.failure_reason = reason
    ok = status == RequestStatus.SUCCEEDED
    audit.record(session, workspace_id=req.workspace_id, actor=ACTOR,
                 action=f"{req.kind}.{'succeeded' if ok else 'failed'}",
                 target_type="action_request", target_id=req.id, incident_id=req.incident_id,
                 outcome="success" if ok else "failure",
                 details={"reason": reason})
    session.commit()


def _incident_url(session: Session, req: ActionRequest) -> str | None:
    ws = session.get(Workspace, req.workspace_id)
    if ws is None or not req.incident_id:
        return None
    return f"{get_settings().public_url.rstrip('/')}/w/{ws.slug}/incidents/{req.incident_id}"


def _feature_health(session: Session, req: ActionRequest, items: list[ActionItem],
                    flagsmith: FlagsmithClient) -> None:
    """Mark each changed flag unhealthy (backup applied) or healthy (recovered) in Flagsmith.

    The webhook is the project's "Webhook" Feature Health provider, found through the
    Management API (FLAGMESH_FLAGSMITH_FEATURE_HEALTH_URL overrides it). No provider means no
    events. Best effort: a failure is audited but never fails the request.
    """
    override = get_settings().flagsmith_feature_health_url
    status = "unhealthy" if req.kind == RequestKind.MITIGATION else "healthy"
    verb = "Backup applied" if req.kind == RequestKind.MITIGATION else "Recovered"
    link = _incident_url(session, req)
    envs: dict[str, tuple[str | None, str | None]] = {}  # env key -> (name, webhook)
    for item in items:
        details: dict[str, Any] = {"feature": item.flagsmith_feature_name, "status": status}
        try:
            if item.environment_key not in envs:
                env = flagsmith.ensure_supported_environment(item.environment_key)
                hook = override.get_secret_value() if override else (
                    flagsmith.feature_health_webhook(int(env["project"]))
                    if env.get("project") is not None else None)
                envs[item.environment_key] = (env.get("name"), hook)
            env_name, hook = envs[item.environment_key]
            if not hook:
                continue
            text = f"{verb} by FlagMesh: {req.reason}"[:500]
            flagsmith.send_feature_health(hook, feature_health_event(
                item.flagsmith_feature_name, status, env_name, text, link))
            outcome = "success"
            details["environment"] = env_name
        except AppError as exc:
            outcome, details["error"] = "failure", exc.message
        audit.record(session, workspace_id=req.workspace_id, actor=ACTOR,
                     action="flagsmith.feature_health_posted", target_type="action_request",
                     target_id=req.id, incident_id=req.incident_id, outcome=outcome,
                     details=details)
    session.commit()


def _client(factory: Callable[..., FlagsmithClient], session: Session,
            workspace_id: str) -> FlagsmithClient:
    """Factories may take (session, workspace_id) to pick the workspace's Flagsmith account."""
    try:
        return factory(session, workspace_id)
    except TypeError:
        return factory()


def make_handler(flagsmith_factory: Callable[..., FlagsmithClient]) -> Handler:
    def run(session: Session, payload: dict[str, Any]) -> None:
        req = session.get(ActionRequest, payload["request_id"])
        if req is None or req.status not in (RequestStatus.QUEUED, RequestStatus.EXECUTING):
            return  # cancelled or already finished: nothing to do (idempotent)
        req.status = RequestStatus.EXECUTING
        session.commit()
        flagsmith = _client(flagsmith_factory, session, req.workspace_id)
        items = items_for(session, req.id)
        for item in items:
            if item.result == ItemResult.VERIFIED:
                continue
            try:
                _apply_item(flagsmith, item)
            except _ItemFailure as exc:
                item.result, item.error = ItemResult.FAILED, str(exc)
                session.commit()
                _finish(session, req, RequestStatus.FAILED, f"{item.flagsmith_feature_name}: {exc}")
                return
            except UpstreamError as exc:
                item.error = exc.message
                session.commit()
                raise RetryableError(exc.message) from exc
            audit.record(session, workspace_id=req.workspace_id, actor=ACTOR,
                         action="flagsmith.feature_state_changed", target_type="action_item",
                         target_id=item.id, incident_id=req.incident_id,
                         details={"feature": item.flagsmith_feature_name,
                                  "environment": item.environment_key,
                                  "prior": item.prior_state, "observed": item.observed_state})
            session.commit()
        _finish(session, req, RequestStatus.SUCCEEDED)
        _feature_health(session, req, items, flagsmith)

    def on_dead(session: Session, payload: dict[str, Any], error: str) -> None:
        req = session.get(ActionRequest, payload["request_id"])
        if req and req.status in (RequestStatus.QUEUED, RequestStatus.EXECUTING):
            _finish(session, req, RequestStatus.FAILED, f"Execution retries exhausted: {error}")

    return Handler(run=run, on_dead=on_dead)
