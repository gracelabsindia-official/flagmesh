"""Directory sync core, shared by SCIM (Entra ID, Okta, others push to us) and Google Workspace
(we pull). It turns directory people and groups into workspace memberships.

Rules, in order:
- Offboarding wins: a person deactivated or deleted in the directory loses access to this
  workspace, even if they were first added by hand.
- Otherwise a person's role is the highest role among their mapped groups, else the directory's
  default role. With neither, a membership the directory created is removed; one added by hand
  is left alone.
- The directory takes over a hand-added membership once the person is in a mapped group.
- The workspace never loses its last admin: such a change is skipped, audited as blocked and
  reported on the Directory tab.
"""

import secrets

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import Unauthorized
from app.database.models import (
    ApiToken,
    Directory,
    DirectoryGroup,
    DirectoryGroupMember,
    DirectoryUser,
    Membership,
    User,
)
from app.domain.enums import Role
from app.security.tokens import hash_token
from app.services import audit
from app.services.audit import Actor

PROVIDERS = {"entra": "Microsoft Entra ID", "okta": "Okta", "scim": "SCIM directory",
             "google": "Google Workspace"}
RANK = {Role.ADMIN: 0, Role.COMMANDER: 1, Role.ENGINEER: 2, Role.LEADERSHIP: 3}
SCIM_PREFIX = "fmscim_"


def new_scim_token() -> str:
    return SCIM_PREFIX + secrets.token_urlsafe(32)


def for_workspace(session: Session, ws_id: str) -> Directory | None:
    return session.scalar(select(Directory).where(Directory.workspace_id == ws_id))


def by_scim_token(session: Session, token: str | None) -> Directory:
    d = (session.scalar(select(Directory).where(Directory.scim_token_hash == hash_token(token)))
         if token and token.startswith(SCIM_PREFIX) else None)
    if d is None:
        raise Unauthorized("Invalid SCIM token")
    return d


def _actor(d: Directory) -> Actor:
    return Actor("integration", f"directory:{d.provider}")


def _note(d: Directory, ok: bool, detail: str) -> None:
    d.last_sync_at, d.last_sync_ok, d.last_sync_detail = utcnow(), ok, detail[:500]


def touch(session: Session, d: Directory, detail: str) -> None:
    """Record a successful change, unless this request had to block one (that note stays)."""
    if session.info.get("directory_blocked"):
        d.last_sync_at = utcnow()
    else:
        _note(d, True, detail)


def _admins(session: Session, ws_id: str) -> int:
    return session.scalar(select(func.count()).select_from(Membership).where(
        Membership.workspace_id == ws_id, Membership.role == Role.ADMIN)) or 0


def desired_role(session: Session, d: Directory, du: DirectoryUser) -> Role | None:
    if not du.active:
        return None
    roles = session.scalars(
        select(DirectoryGroup.role).join(DirectoryGroupMember,
                                         DirectoryGroupMember.group_id == DirectoryGroup.id)
        .where(DirectoryGroupMember.directory_user_id == du.id, DirectoryGroup.role.is_not(None)))
    best = sorted((Role(r) for r in roles), key=RANK.__getitem__)
    if best:
        return best[0]
    return Role(d.default_role) if d.default_role else None


def _revoke_if_orphaned(session: Session, user_id: str) -> None:
    if not session.scalar(select(Membership.id).where(Membership.user_id == user_id)):
        session.execute(update(ApiToken).where(ApiToken.user_id == user_id,
                                               ApiToken.revoked_at.is_(None))
                        .values(revoked_at=utcnow()))


def apply(session: Session, d: Directory, du: DirectoryUser) -> str | None:
    """Bring one person's membership in line with the directory. Returns what changed."""
    ws, actor = d.workspace_id, _actor(d)
    want = desired_role(session, d, du)
    m = session.scalar(select(Membership).where(Membership.workspace_id == ws,
                                                Membership.user_id == du.user_id))
    details = {"via": PROVIDERS[d.provider], "directory_user": du.id}

    def blocked(action: str) -> str:
        audit.record(session, workspace_id=ws, actor=actor, action=action, target_type="user",
                     target_id=du.user_id, outcome="blocked",
                     details={**details, "reason": "last admin of the workspace"})
        _note(d, False, f"Kept {du.display_name} as admin: they are the workspace's last admin.")
        session.info["directory_blocked"] = True  # keep this warning over later notes
        return "blocked"

    if want is None:
        if m is None or (m.source != "directory" and du.active):
            return None
        if m.role == Role.ADMIN and _admins(session, ws) <= 1:
            return blocked("member.removed")
        session.delete(m)
        session.flush()
        _revoke_if_orphaned(session, du.user_id)
        audit.record(session, workspace_id=ws, actor=actor, action="member.removed",
                     target_type="user", target_id=du.user_id,
                     details={**details, "reason": "deactivated" if not du.active else "no group"})
        return "removed"
    if m is None:
        session.add(Membership(workspace_id=ws, user_id=du.user_id, role=want, source="directory"))
        audit.record(session, workspace_id=ws, actor=actor, action="member.added",
                     target_type="user", target_id=du.user_id, details={**details, "role": want})
        return "added"
    if Role(m.role) == want and m.source == "directory":
        return None
    if m.role == Role.ADMIN and want != Role.ADMIN and _admins(session, ws) <= 1:
        return blocked("member.role_changed")
    before, took_over = Role(m.role), m.source != "directory"
    m.role, m.source = want, "directory"
    audit.record(session, workspace_id=ws, actor=actor, action="member.role_changed",
                 target_type="user", target_id=du.user_id,
                 details={**details, "from": before, "to": want, "taken_over": took_over})
    return "changed"


def apply_all(session: Session, d: Directory, users: list[DirectoryUser] | None = None) -> int:
    rows = users if users is not None else list(session.scalars(
        select(DirectoryUser).where(DirectoryUser.workspace_id == d.workspace_id)))
    return sum(1 for du in rows if apply(session, d, du) not in (None, "blocked"))


def upsert_user(session: Session, d: Directory, du: DirectoryUser | None, *, user_name: str,
                email: str | None, display_name: str | None, given: str | None = None,
                family: str | None = None, external_id: str | None = None,
                active: bool = True) -> DirectoryUser:
    """Create or update a directory person and the FlagMesh account they sign in with."""
    email = (email or user_name).strip().lower()
    full = " ".join(p for p in (given, family) if p)
    name = (display_name or full or email.split("@")[0]).strip()
    user = session.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, display_name=name)  # no password: they sign in with SSO
        session.add(user)
        session.flush()
    elif name and user.display_name != name:
        user.display_name = name[:200]
    if du is None:
        du = DirectoryUser(workspace_id=d.workspace_id, user_id=user.id, user_name=user_name,
                           email=email, display_name=name[:200])
        session.add(du)
    du.user_id, du.user_name, du.email = user.id, user_name, email
    du.display_name, du.given_name, du.family_name = name[:200], given, family
    du.external_id, du.active = external_id or du.external_id, active
    session.flush()
    return du


def set_group_members(session: Session, g: DirectoryGroup, user_ids: set[str]) -> set[str]:
    """Replace a group's members. Returns every directory user whose groups changed."""
    current = set(session.scalars(select(DirectoryGroupMember.directory_user_id)
                                  .where(DirectoryGroupMember.group_id == g.id)))
    for uid in current - user_ids:
        session.execute(DirectoryGroupMember.__table__.delete().where(
            DirectoryGroupMember.group_id == g.id, DirectoryGroupMember.directory_user_id == uid))
    for uid in user_ids - current:
        session.add(DirectoryGroupMember(group_id=g.id, directory_user_id=uid))
    session.flush()
    return current ^ user_ids


def users_by_ids(session: Session, d: Directory, ids: set[str]) -> list[DirectoryUser]:
    if not ids:
        return []
    return list(session.scalars(select(DirectoryUser).where(
        DirectoryUser.workspace_id == d.workspace_id, DirectoryUser.id.in_(ids))))


def summary(session: Session, d: Directory) -> dict:
    """What the Directory tab shows: counts, groups with their roles, last sync."""
    ws = d.workspace_id
    groups = []
    for g in session.scalars(select(DirectoryGroup).where(DirectoryGroup.workspace_id == ws)
                             .order_by(DirectoryGroup.display_name)):
        n = session.scalar(select(func.count()).select_from(DirectoryGroupMember)
                           .where(DirectoryGroupMember.group_id == g.id)) or 0
        groups.append({"id": g.id, "name": g.display_name, "role": g.role, "members": n})
    people = session.scalar(select(func.count()).select_from(DirectoryUser).where(
        DirectoryUser.workspace_id == ws, DirectoryUser.active.is_(True))) or 0
    with_access = session.scalar(select(func.count()).select_from(Membership).where(
        Membership.workspace_id == ws, Membership.source == "directory")) or 0
    return {"provider": d.provider, "provider_name": PROVIDERS[d.provider],
            "token_prefix": d.scim_token_prefix, "google_client_email": d.google_client_email,
            "default_role": d.default_role, "people": people, "with_access": with_access,
            "groups": groups, "connected_at": d.created_at.isoformat() if d.created_at else None,
            "last_sync_at": d.last_sync_at.isoformat() if d.last_sync_at else None,
            "last_sync_ok": d.last_sync_ok, "last_sync_detail": d.last_sync_detail}
