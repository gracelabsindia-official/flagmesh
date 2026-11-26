"""Connections a platform admin manages from Settings.

Three kinds, shown on one page:

- **Tools FlagMesh reads** (Prometheus, Alertmanager, Grafana, Airflow, DataHub): URL and token
  saved here, encrypted; "Test" makes one live read-only call and stores the result.
- **Alert sources** that push into ``/api/v1/intake/<source>/<workspace>``: status is derived
  from signals actually received, so "never received" is shown as such.
- **Flagsmith's own integrations**: see ``app/integrations/flagsmith/integrations.py``.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.database.models import Connection, Signal
from app.integrations import probes
from app.security import secrets_box

INTAKE_SOURCES = ("alertmanager", "grafana", "datadog", "pagerduty", "opsgenie", "incident_io",
                  "airflow", "datahub", "webhook")


def _row(session: Session, ws_id: str, kind: str) -> Connection | None:
    return session.scalar(select(Connection).where(Connection.workspace_id == ws_id,
                                                   Connection.kind == kind))


def _out(kind: str, r: Connection | None) -> dict:
    spec = probes.KINDS[kind]
    return {"kind": kind, "name": spec["name"], "placeholder": spec["placeholder"],
            "connected": bool(r and r.enabled), "base_url": r.base_url if r else None,
            "token_hint": r.token_hint if r else None,
            "last_check_at": r.last_check_at if r else None,
            "last_check_ok": r.last_check_ok if r else None,
            "last_check_detail": r.last_check_detail if r else None,
            "updated_at": r.updated_at if r else None}


def describe(session: Session, ws_id: str) -> list[dict]:
    rows = {r.kind: r for r in session.scalars(
        select(Connection).where(Connection.workspace_id == ws_id))}
    return [_out(k, rows.get(k)) for k in probes.KINDS]


def save(session: Session, s: Settings, ws_id: str, user_id: str, kind: str, base_url: str,
         token: str | None) -> Connection:
    if kind not in probes.KINDS:
        raise AppError(f"Unknown connection '{kind}'")
    url = base_url.strip().rstrip("/")
    if not url.startswith(("https://", "http://")) or len(url) > 500:
        raise AppError("Enter the tool's URL, starting with https://")
    row = _row(session, ws_id, kind)
    if row is None:
        row = Connection(workspace_id=ws_id, kind=kind)
        session.add(row)
    if token:
        token = token.strip()
        row.token_encrypted = secrets_box.encrypt(s, token)
        row.token_hint = f"…{token[-4:]}" if len(token) >= 12 else "set"
    if row.base_url != url:
        row.last_check_at = row.last_check_ok = row.last_check_detail = None
    row.base_url, row.enabled, row.updated_by = url, True, user_id
    session.flush()
    return row


def remove(session: Session, ws_id: str, kind: str) -> bool:
    row = _row(session, ws_id, kind)
    if row is None:
        return False
    session.delete(row)
    session.flush()
    return True


def _token(s: Settings, row: Connection) -> str | None:
    return secrets_box.decrypt(s, row.token_encrypted) if row.token_encrypted else None


def test(session: Session, s: Settings, ws_id: str, kind: str, transport=None) -> dict:
    row = _row(session, ws_id, kind)
    if row is None:
        raise AppError("Save the connection first")
    result = probes.probe(kind, row.base_url, _token(s, row), transport=transport)
    row.last_check_at = datetime.now(UTC)
    row.last_check_ok, row.last_check_detail = result.ok, result.detail[:500]
    session.flush()
    sample = probes.peek(kind, row.base_url, _token(s, row),
                         transport=transport) if result.ok else None
    return {**_out(kind, row), "latency_ms": result.latency_ms, "sample": sample}


def intake_status(session: Session, ws_id: str) -> list[dict]:
    """Per alert source: when it last sent anything and how many signals in 30 days."""
    since = datetime.now(UTC) - timedelta(days=30)
    rows = session.execute(
        select(Signal.source, func.max(Signal.last_received_at),
               func.count().filter(Signal.last_received_at >= since))
        .where(Signal.workspace_id == ws_id).group_by(Signal.source)).all()
    seen = {src: (last, n) for src, last, n in rows}
    return [{"source": src, "intake_path": f"/api/v1/intake/{src}/",
             "last_received_at": seen.get(src, (None, 0))[0],
             "signals_30d": seen.get(src, (None, 0))[1]} for src in INTAKE_SOURCES]
