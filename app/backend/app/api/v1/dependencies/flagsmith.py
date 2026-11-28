"""The Flagsmith client for the workspace in the path.

A workspace can point at its own Flagsmith account (Settings → Connections → Flagsmith account:
API URL plus organisation API key, stored encrypted). Without one it uses the server default
(FLAGSMITH_API_URL and FLAGSMITH_API_KEY). The default comes through `get_flagsmith_client`, so
tests that override that dependency keep working. A company created through sign-up never gets
the server default: it shows Flagsmith as not connected until it adds its own account.
"""

from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.database.models import Connection, Workspace
from app.integrations.flagsmith import get_flagsmith_client
from app.integrations.flagsmith.client import FlagsmithClient
from app.security import secrets_box


def account_client(session: Session, workspace_id: str,
                   settings: Settings | None = None) -> FlagsmithClient | None:
    """The workspace's own Flagsmith account, or None to use the server default."""
    row = session.scalar(select(Connection).where(
        Connection.workspace_id == workspace_id, Connection.kind == "flagsmith",
        Connection.enabled.is_(True)))
    if row is None or not row.base_url or not row.token_encrypted:
        return None
    s = settings or get_settings()
    return FlagsmithClient(row.base_url.rstrip("/"), secrets_box.decrypt(s, row.token_encrypted),
                           s.http_timeout_seconds)


def _not_connected() -> FlagsmithClient:
    return FlagsmithClient("http://flagsmith.invalid", None)


def client_for_workspace(session: Session, workspace_id: str) -> FlagsmithClient:
    own = account_client(session, workspace_id)
    if own:
        return own
    ws = session.get(Workspace, workspace_id)
    return _not_connected() if ws is not None and ws.open_signup else get_flagsmith_client()


def workspace_flagsmith(
    workspace: str, session: Session = Depends(get_session),
    default: FlagsmithClient = Depends(get_flagsmith_client),
) -> FlagsmithClient:
    ws = session.scalar(select(Workspace).where(Workspace.slug == workspace))
    own = account_client(session, ws.id) if ws else None
    if own:
        return own
    return _not_connected() if ws is not None and ws.open_signup else default
