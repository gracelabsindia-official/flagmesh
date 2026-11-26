"""SCIM 2.0 server for company directories: Microsoft Entra ID, Okta, OneLogin, JumpCloud and
any other SCIM client. Public through the UI host at {public_url}/api/scim/v2 (see
app/frontend/src/app/api/scim). The bearer token identifies the workspace; it is created in
Team & access, Directory, and stored only as a hash."""

import json
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import Unauthorized
from app.database.base import get_session
from app.database.models import Directory, DirectoryGroup, DirectoryGroupMember, DirectoryUser
from app.services import directory as dirsvc
from app.services import scim
from app.services.scim import ScimError

router = APIRouter(prefix="/scim/v2", tags=["scim"])
MEDIA = "application/scim+json"


def _json(body: Any, status: int = 200) -> JSONResponse:
    return JSONResponse(body, status_code=status, media_type=MEDIA)


def scim_directory(authorization: str | None = Header(default=None),
                   session: Session = Depends(get_session)) -> Directory:
    bearer = authorization and authorization[:7].lower() == "bearer "
    token = authorization[7:].strip() if bearer else None
    try:
        d = dirsvc.by_scim_token(session, token)
    except Unauthorized as e:
        raise ScimError(401, "Invalid or missing SCIM bearer token") from e
    if d.provider == "google":
        raise ScimError(403, "This workspace syncs from Google Workspace, not SCIM")
    return d


DIR = Depends(scim_directory)


def _base(s: Settings) -> str:
    return f"{s.public_url.rstrip('/')}/api/scim/v2"


async def _body(request: Request) -> dict:
    try:
        data = json.loads(await request.body() or b"{}")
    except ValueError as e:
        raise ScimError(400, "Body is not valid JSON", "invalidSyntax") from e
    if not isinstance(data, dict):
        raise ScimError(400, "Body must be a JSON object", "invalidSyntax")
    return data


def _page(start: int, count: int) -> tuple[int, int]:
    return max(1, start), max(0, min(count, 200))


def _touch(session: Session, d: Directory, what: str) -> None:
    dirsvc.touch(session, d, f"Last change from {dirsvc.PROVIDERS[d.provider]}: {what}")


# --- discovery --------------------------------------------------------------------------------

@router.get("/ServiceProviderConfig")
def service_provider_config(_: Directory = DIR):
    return _json(scim.SERVICE_PROVIDER_CONFIG)


@router.get("/ResourceTypes")
def resource_types(_: Directory = DIR):
    return _json(scim.list_response(scim.RESOURCE_TYPES, 2, 1))


@router.get("/Schemas")
def schemas(_: Directory = DIR):
    items = [{"id": scim.USER, "name": "User"}, {"id": scim.GROUP, "name": "Group"}]
    return _json(scim.list_response(items, 2, 1))


# --- users ------------------------------------------------------------------------------------

def _user(session: Session, d: Directory, uid: str) -> DirectoryUser:
    du = session.get(DirectoryUser, uid)
    if du is None or du.workspace_id != d.workspace_id:
        raise ScimError(404, f"User {uid} not found")
    return du


def _fields(du: DirectoryUser) -> dict:
    return {"user_name": du.user_name, "email": du.email, "display_name": du.display_name,
            "given": du.given_name, "family": du.family_name, "external_id": du.external_id,
            "active": du.active}


def _save_user(session: Session, d: Directory, du: DirectoryUser | None, f: dict) -> DirectoryUser:
    clash = session.scalar(select(DirectoryUser).where(
        DirectoryUser.workspace_id == d.workspace_id,
        func.lower(DirectoryUser.user_name) == f["user_name"].lower()))
    if clash is not None and (du is None or clash.id != du.id):
        raise ScimError(409, f"userName {f['user_name']} already exists", "uniqueness")
    du = dirsvc.upsert_user(session, d, du, user_name=f["user_name"], email=f.get("email"),
                            display_name=f.get("display_name"), given=f.get("given"),
                            family=f.get("family"), external_id=f.get("external_id"),
                            active=f.get("active", True))
    dirsvc.apply(session, d, du)
    return du


@router.get("/Users")
def list_users(d: Directory = DIR, session: Session = Depends(get_session),
               filter: str | None = None, startIndex: int = 1, count: int = 100,  # noqa: A002, N803
               s: Settings = Depends(get_settings)):
    stmt = select(DirectoryUser).where(DirectoryUser.workspace_id == d.workspace_id)
    f = scim.parse_filter(filter, {"username", "externalid", "emails.value", "id"})
    if f:
        col = {"username": DirectoryUser.user_name, "externalid": DirectoryUser.external_id,
               "emails.value": DirectoryUser.email, "id": DirectoryUser.id}[f[0]]
        stmt = stmt.where(func.lower(col) == f[1].lower() if f[0] != "id" else col == f[1])
    start, n = _page(startIndex, count)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(stmt.order_by(DirectoryUser.created_at).offset(start - 1).limit(n))
    return _json(scim.list_response([scim.user_resource(u, _base(s)) for u in rows], total, start))


@router.get("/Users/{uid}")
def get_user(uid: str, d: Directory = DIR, session: Session = Depends(get_session),
             s: Settings = Depends(get_settings)):
    return _json(scim.user_resource(_user(session, d, uid), _base(s)))


@router.post("/Users")
async def create_user(request: Request, d: Directory = DIR,
                      session: Session = Depends(get_session),
                      s: Settings = Depends(get_settings)):
    du = _save_user(session, d, None, scim.user_fields(await _body(request)))
    _touch(session, d, f"added {du.user_name}")
    session.commit()
    return _json(scim.user_resource(du, _base(s)), 201)


@router.put("/Users/{uid}")
async def replace_user(uid: str, request: Request, d: Directory = DIR,
                       session: Session = Depends(get_session),
                       s: Settings = Depends(get_settings)):
    du = _user(session, d, uid)
    du = _save_user(session, d, du, scim.user_fields(await _body(request), {"active": du.active}))
    _touch(session, d, f"updated {du.user_name}")
    session.commit()
    return _json(scim.user_resource(du, _base(s)))


@router.patch("/Users/{uid}")
async def patch_user(uid: str, request: Request, d: Directory = DIR,
                     session: Session = Depends(get_session),
                     s: Settings = Depends(get_settings)):
    du = _user(session, d, uid)
    du = _save_user(session, d, du, scim.patch_user(await _body(request), _fields(du)))
    _touch(session, d, f"{'updated' if du.active else 'deactivated'} {du.user_name}")
    session.commit()
    return _json(scim.user_resource(du, _base(s)))


@router.delete("/Users/{uid}", status_code=204)
def delete_user(uid: str, d: Directory = DIR, session: Session = Depends(get_session)):
    du = _user(session, d, uid)
    du.active = False
    dirsvc.apply(session, d, du)
    _touch(session, d, f"deleted {du.user_name}")
    session.delete(du)
    session.commit()
    return Response(status_code=204)


# --- groups -----------------------------------------------------------------------------------

def _group(session: Session, d: Directory, gid: str) -> DirectoryGroup:
    g = session.get(DirectoryGroup, gid)
    if g is None or g.workspace_id != d.workspace_id:
        raise ScimError(404, f"Group {gid} not found")
    return g


def _members(session: Session, g: DirectoryGroup) -> list[DirectoryUser]:
    return list(session.scalars(select(DirectoryUser).join(
        DirectoryGroupMember, DirectoryGroupMember.directory_user_id == DirectoryUser.id)
        .where(DirectoryGroupMember.group_id == g.id).order_by(DirectoryUser.display_name)))


def _set_members(session: Session, d: Directory, g: DirectoryGroup, ids: set[str]) -> None:
    known = {u.id for u in dirsvc.users_by_ids(session, d, ids)}  # ignore ids from elsewhere
    changed = dirsvc.set_group_members(session, g, known)
    dirsvc.apply_all(session, d, dirsvc.users_by_ids(session, d, changed))


def _unique_name(session: Session, d: Directory, name: str, gid: str | None) -> None:
    clash = session.scalar(select(DirectoryGroup.id).where(
        DirectoryGroup.workspace_id == d.workspace_id,
        func.lower(DirectoryGroup.display_name) == name.lower()))
    if clash and clash != gid:
        raise ScimError(409, f"Group {name} already exists", "uniqueness")


def _group_json(session: Session, g: DirectoryGroup, s: Settings, with_members: bool = True):
    return scim.group_resource(g, _members(session, g) if with_members else [], _base(s),
                               with_members)


@router.get("/Groups")
def list_groups(d: Directory = DIR, session: Session = Depends(get_session),
                filter: str | None = None, startIndex: int = 1, count: int = 100,  # noqa: A002, N803
                excludedAttributes: str | None = None,  # noqa: N803
                s: Settings = Depends(get_settings)):
    stmt = select(DirectoryGroup).where(DirectoryGroup.workspace_id == d.workspace_id)
    f = scim.parse_filter(filter, {"displayname", "externalid", "id"})
    if f:
        col = {"displayname": DirectoryGroup.display_name, "externalid": DirectoryGroup.external_id,
               "id": DirectoryGroup.id}[f[0]]
        stmt = stmt.where(func.lower(col) == f[1].lower() if f[0] != "id" else col == f[1])
    start, n = _page(startIndex, count)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    with_members = "members" not in (excludedAttributes or "").lower()
    rows = session.scalars(stmt.order_by(DirectoryGroup.created_at).offset(start - 1).limit(n))
    return _json(scim.list_response([_group_json(session, g, s, with_members) for g in rows],
                                    total, start))


@router.get("/Groups/{gid}")
def get_group(gid: str, d: Directory = DIR, session: Session = Depends(get_session),
              s: Settings = Depends(get_settings)):
    return _json(_group_json(session, _group(session, d, gid), s))


Change = Callable[[dict, str, set[str]], tuple[str, set[str]]]


async def _write_group(request: Request, d: Directory, session: Session,
                       g: DirectoryGroup | None, change: Change) -> DirectoryGroup:
    body = await _body(request)
    current = {m.id for m in _members(session, g)} if g else set()
    name, ids = change(body, g.display_name if g else "", current)
    if not name:
        raise ScimError(400, "displayName is required", "invalidValue")
    _unique_name(session, d, name, g.id if g else None)
    if g is None:
        g = DirectoryGroup(workspace_id=d.workspace_id, display_name=name)
        session.add(g)
    g.display_name = name[:255]
    if "externalId" in body:
        g.external_id = body["externalId"]
    session.flush()
    _set_members(session, d, g, ids)
    return g


def _replace(body: dict, _name: str, _members: set[str]) -> tuple[str, set[str]]:
    members = [m for m in body.get("members") or [] if isinstance(m, dict) and m.get("value")]
    return str(body.get("displayName") or ""), {str(m["value"]) for m in members}


@router.post("/Groups")
async def create_group(request: Request, d: Directory = DIR,
                       session: Session = Depends(get_session),
                       s: Settings = Depends(get_settings)):
    g = await _write_group(request, d, session, None, _replace)
    _touch(session, d, f"added group {g.display_name}")
    session.commit()
    return _json(_group_json(session, g, s), 201)


@router.put("/Groups/{gid}")
async def replace_group(gid: str, request: Request, d: Directory = DIR,
                        session: Session = Depends(get_session),
                        s: Settings = Depends(get_settings)):
    g = await _write_group(request, d, session, _group(session, d, gid), _replace)
    _touch(session, d, f"updated group {g.display_name}")
    session.commit()
    return _json(_group_json(session, g, s))


@router.patch("/Groups/{gid}")
async def patch_group(gid: str, request: Request, d: Directory = DIR,
                      session: Session = Depends(get_session),
                      s: Settings = Depends(get_settings)):
    g = await _write_group(request, d, session, _group(session, d, gid), scim.patch_group)
    _touch(session, d, f"updated group {g.display_name}")
    session.commit()
    return _json(_group_json(session, g, s))


@router.delete("/Groups/{gid}", status_code=204)
def delete_group(gid: str, d: Directory = DIR, session: Session = Depends(get_session)):
    g = _group(session, d, gid)
    affected = {m.id for m in _members(session, g)}
    session.delete(g)
    session.flush()
    dirsvc.apply_all(session, d, dirsvc.users_by_ids(session, d, affected))
    _touch(session, d, f"deleted group {g.display_name}")
    session.commit()
    return Response(status_code=204)
