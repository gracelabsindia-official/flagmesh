"""What admins do with the directory (Team & access, Directory): connect Entra ID, Okta or another
SCIM client, or Google Workspace; map groups to roles; sync now; rotate the token; disconnect.
Also the Google pull sync the worker runs every 30 minutes."""

import json
from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError, Conflict, NotFound
from app.database.models import (
    Directory,
    DirectoryGroup,
    DirectoryGroupMember,
    DirectoryUser,
    Membership,
    User,
)
from app.domain.enums import Role
from app.integrations.google_directory import GoogleDirectory, GoogleError, check_key
from app.security import secrets_box
from app.security.tokens import display_prefix, hash_token
from app.services import audit
from app.services import directory as core
from app.services.audit import Actor

GOOGLE_EVERY = timedelta(minutes=30)
GoogleFactory = Callable[[dict, str], GoogleDirectory]


def _get(session: Session, ws_id: str) -> Directory:
    d = core.for_workspace(session, ws_id)
    if d is None:
        raise NotFound("No directory is connected")
    return d


def _audit(session: Session, ws_id: str, actor: User, action: str, details: dict) -> None:
    audit.record(session, workspace_id=ws_id, actor=Actor("user", actor.id), action=action,
                 target_type="directory", target_id=ws_id, details=details)


def connect_scim(session: Session, ws_id: str, actor: User, provider: str) -> tuple[Directory, str]:
    if core.for_workspace(session, ws_id):
        raise Conflict("A directory is already connected. Disconnect it first.")
    token = core.new_scim_token()
    d = Directory(workspace_id=ws_id, provider=provider, scim_token_hash=hash_token(token),
                  scim_token_prefix=display_prefix(token), created_by=actor.id)
    session.add(d)
    _audit(session, ws_id, actor, "directory.connected", {"provider": provider})
    session.commit()
    return d, token


def rotate_token(session: Session, ws_id: str, actor: User) -> str:
    d = _get(session, ws_id)
    if d.provider == "google":
        raise AppError("Google Workspace sync does not use a SCIM token")
    token = core.new_scim_token()
    d.scim_token_hash, d.scim_token_prefix = hash_token(token), display_prefix(token)
    _audit(session, ws_id, actor, "directory.token_rotated", {})
    session.commit()
    return token


def _google_config(s: Settings, d: Directory) -> dict:
    return json.loads(secrets_box.decrypt(s, d.google_config_encrypted or ""))


def connect_google(session: Session, s: Settings, ws_id: str, actor: User, key_json: str | None,
                   admin_email: str, groups: list[dict], factory: GoogleFactory) -> Directory:
    d = core.for_workspace(session, ws_id)
    if d is not None and d.provider != "google":
        raise Conflict("A SCIM directory is connected. Disconnect it first.")
    if key_json:
        try:
            key = check_key(json.loads(key_json))
        except (ValueError, GoogleError) as e:
            msg = str(e) if isinstance(e, GoogleError) else "The key is not valid JSON"
            raise AppError(msg) from e
    elif d is not None:
        key = _google_config(s, d)["key"]
    else:
        raise AppError("Paste the service account key")
    emails = [g["email"].strip().lower() for g in groups if g.get("email", "").strip()]
    if not emails:
        raise AppError("Add at least one Google group to sync")
    client = factory(key, admin_email)
    try:
        client.group(emails[0])  # proves the key, delegation and admin before anything is saved
    except GoogleError as e:
        raise AppError(str(e)) from e
    finally:
        client.close()
    config = {"key": key, "admin_email": admin_email, "groups": emails}
    if d is None:
        d = Directory(workspace_id=ws_id, provider="google", created_by=actor.id)
        session.add(d)
    d.google_config_encrypted = secrets_box.encrypt(s, json.dumps(config))
    d.google_client_email = key["client_email"]
    session.flush()
    roles = {g["email"].strip().lower(): g.get("role") for g in groups}
    _audit(session, ws_id, actor, "directory.connected",
           {"provider": "google", "groups": emails, "admin": admin_email})
    sync_google(session, s, d, factory, initial_roles=roles)
    return d


def sync_google(session: Session, s: Settings, d: Directory, factory: GoogleFactory,
                initial_roles: dict[str, str | None] | None = None) -> None:
    """Pull the configured groups and their people, then reconcile memberships."""
    cfg = _google_config(s, d)
    client = factory(cfg["key"], cfg["admin_email"])
    try:
        seen: dict[str, DirectoryUser] = {}
        kept: set[str] = set()
        for email in cfg["groups"]:
            info = client.group(email)
            g = session.scalar(select(DirectoryGroup).where(
                DirectoryGroup.workspace_id == d.workspace_id,
                DirectoryGroup.external_id == info["id"]))
            if g is None:
                role = (initial_roles or {}).get(email)
                g = DirectoryGroup(workspace_id=d.workspace_id, external_id=info["id"],
                                   display_name=info.get("name") or email,
                                   role=Role(role).value if role else None)
                session.add(g)
            g.display_name = f"{info.get('name') or email} ({email})"[:255]
            session.flush()
            kept.add(g.id)
            ids = set()
            for m in client.members(email):
                du = seen.get(m["id"])
                if du is None:
                    u = client.user(m["id"])
                    du = session.scalar(select(DirectoryUser).where(
                        DirectoryUser.workspace_id == d.workspace_id,
                        DirectoryUser.external_id == u["id"]))
                    name = u.get("name") or {}
                    du = core.upsert_user(
                        session, d, du, user_name=u["primaryEmail"], email=u["primaryEmail"],
                        display_name=name.get("fullName"), given=name.get("givenName"),
                        family=name.get("familyName"), external_id=u["id"],
                        active=not u.get("suspended") and m.get("status", "ACTIVE") == "ACTIVE")
                    seen[m["id"]] = du
                ids.add(du.id)
            core.set_group_members(session, g, ids)
        for g in session.scalars(select(DirectoryGroup).where(
                DirectoryGroup.workspace_id == d.workspace_id, DirectoryGroup.id.not_in(kept))):
            session.delete(g)
        synced = {x.id for x in seen.values()}
        for du in session.scalars(select(DirectoryUser).where(
                DirectoryUser.workspace_id == d.workspace_id)):
            if du.id not in synced:
                du.active = False  # left every synced group
        session.flush()
        core.apply_all(session, d)
        core._note(d, True,
                   f"Synced {len(seen)} people in {len(kept)} groups from Google Workspace")
    except GoogleError as e:
        session.rollback()
        d = session.get(Directory, d.id)
        core._note(d, False, str(e))
    finally:
        client.close()
    session.commit()


def sync_due(session: Session, s: Settings, factory: GoogleFactory) -> int:
    """Worker hook: sync every Google directory not synced in the last 30 minutes."""
    count = 0
    for d in session.scalars(select(Directory).where(Directory.provider == "google")):
        if d.last_sync_at is None or utcnow() - as_utc(d.last_sync_at) >= GOOGLE_EVERY:
            sync_google(session, s, d, factory)
            count += 1
    return count


def set_group_role(session: Session, ws_id: str, actor: User, group_id: str,
                   role: Role | None) -> None:
    d = _get(session, ws_id)
    g = session.get(DirectoryGroup, group_id)
    if g is None or g.workspace_id != ws_id:
        raise NotFound("Group not found")
    before, g.role = g.role, role.value if role else None
    session.flush()
    ids = set(session.scalars(select(DirectoryGroupMember.directory_user_id)
                              .where(DirectoryGroupMember.group_id == g.id)))
    changed = core.apply_all(session, d, core.users_by_ids(session, d, ids))
    _audit(session, ws_id, actor, "directory.group_role_changed",
           {"group": g.display_name, "from": before, "to": g.role, "members_changed": changed})
    session.commit()


def set_default_role(session: Session, ws_id: str, actor: User, role: Role | None) -> None:
    d = _get(session, ws_id)
    before, d.default_role = d.default_role, role.value if role else None
    session.flush()
    changed = core.apply_all(session, d)
    _audit(session, ws_id, actor, "directory.default_role_changed",
           {"from": before, "to": d.default_role, "members_changed": changed})
    session.commit()


def resync(session: Session, s: Settings, ws_id: str, actor: User, factory: GoogleFactory) -> None:
    d = _get(session, ws_id)
    if d.provider == "google":
        sync_google(session, s, d, factory)
    else:  # SCIM is pushed; re-apply group roles to everyone already provisioned
        n = core.apply_all(session, d)
        core._note(d, True, f"Re-checked everyone's role from their groups ({n} changed)")
        session.commit()
    _audit(session, ws_id, actor, "directory.synced", {"provider": d.provider})
    session.commit()


def disconnect(session: Session, ws_id: str, actor: User) -> None:
    """Stop syncing. People keep their access as hand-managed members, so nobody is locked out."""
    d = _get(session, ws_id)
    for m in session.scalars(select(Membership).where(Membership.workspace_id == ws_id,
                                                      Membership.source == "directory")):
        m.source = "manual"
    for model in (DirectoryGroup, DirectoryUser):
        for row in session.scalars(select(model).where(model.workspace_id == ws_id)):
            session.delete(row)
    provider = d.provider
    session.delete(d)
    _audit(session, ws_id, actor, "directory.disconnected", {"provider": provider})
    session.commit()
