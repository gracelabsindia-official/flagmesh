"""SCIM 2.0 (RFC 7643, RFC 7644) resources, filters and PATCH operations, written against what
Microsoft Entra ID and Okta actually send:

- Entra matches with `userName eq "…"` / `displayName eq "…"` filters, updates with PATCH,
  may send booleans as the strings "True"/"False", may send `name.givenName` as a dotted key
  in a no-path replace, and removes group members with `members[value eq "id"]`.
- Okta updates users with PUT, deactivates with `active: false`, and pushes groups with PATCH
  add/remove of `members`.
"""

import re
from typing import Any

from app.database.models import DirectoryGroup, DirectoryUser

USER = "urn:ietf:params:scim:schemas:core:2.0:User"
GROUP = "urn:ietf:params:scim:schemas:core:2.0:Group"
LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse"
ERROR = "urn:ietf:params:scim:api:messages:2.0:Error"
PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp"


class ScimError(Exception):
    def __init__(self, status: int, detail: str, scim_type: str | None = None) -> None:
        super().__init__(detail)
        self.status, self.detail, self.scim_type = status, detail, scim_type

    def body(self) -> dict:
        out: dict[str, Any] = {"schemas": [ERROR], "status": str(self.status),
                               "detail": self.detail}
        if self.scim_type:
            out["scimType"] = self.scim_type
        return out


def _iso(dt) -> str | None:
    return dt.isoformat() if dt else None


def user_resource(du: DirectoryUser, base: str) -> dict:
    return {
        "schemas": [USER], "id": du.id, "externalId": du.external_id, "userName": du.user_name,
        "name": {"givenName": du.given_name, "familyName": du.family_name,
                 "formatted": du.display_name},
        "displayName": du.display_name,
        "emails": [{"value": du.email, "type": "work", "primary": True}],
        "active": du.active,
        "meta": {"resourceType": "User", "created": _iso(du.created_at),
                 "lastModified": _iso(du.updated_at), "location": f"{base}/Users/{du.id}"},
    }


def group_resource(g: DirectoryGroup, members: list[DirectoryUser], base: str,
                   with_members: bool = True) -> dict:
    out = {
        "schemas": [GROUP], "id": g.id, "externalId": g.external_id, "displayName": g.display_name,
        "meta": {"resourceType": "Group", "created": _iso(g.created_at),
                 "lastModified": _iso(g.updated_at), "location": f"{base}/Groups/{g.id}"},
    }
    if with_members:
        out["members"] = [{"value": m.id, "display": m.display_name, "$ref": f"{base}/Users/{m.id}"}
                          for m in members]
    return out


def list_response(resources: list[dict], total: int, start: int) -> dict:
    return {"schemas": [LIST], "totalResults": total, "startIndex": start,
            "itemsPerPage": len(resources), "Resources": resources}


_FILTER = re.compile(r'^\s*([A-Za-z.]+)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$', re.IGNORECASE)


def parse_filter(expr: str | None, allowed: set[str]) -> tuple[str, str] | None:
    """`attr eq "value"` only, which is what provisioning clients use for matching."""
    if not expr:
        return None
    m = _FILTER.match(expr)
    if not m or m.group(1).lower() not in allowed:
        raise ScimError(400, f"Unsupported filter: {expr}", "invalidFilter")
    return m.group(1).lower(), m.group(2).replace('\\"', '"')


def as_bool(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    if isinstance(v, str) and v.strip().lower() in ("true", "false"):
        return v.strip().lower() == "true"
    raise ScimError(400, f"Expected a boolean, got {v!r}", "invalidValue")


def _primary_email(emails: Any) -> str | None:
    if not isinstance(emails, list):
        return None
    for want in (lambda e: e.get("primary") in (True, "true", "True"),
                 lambda e: e.get("type") == "work", lambda e: True):
        for e in emails:
            if isinstance(e, dict) and e.get("value") and want(e):
                return str(e["value"])
    return None


def user_fields(body: dict, current: dict | None = None) -> dict:
    """Flatten a SCIM User body into the fields FlagMesh keeps (full replace, as for PUT)."""
    name = body.get("name") or {}
    out = dict(current or {})
    if "userName" in body:
        out["user_name"] = str(body["userName"]).strip()
    if "externalId" in body:
        out["external_id"] = body["externalId"]
    if "displayName" in body or "formatted" in name:
        out["display_name"] = body.get("displayName") or name.get("formatted")
    if "givenName" in name:
        out["given"] = name.get("givenName")
    if "familyName" in name:
        out["family"] = name.get("familyName")
    email = _primary_email(body.get("emails"))
    if email:
        out["email"] = email
    if "active" in body:
        out["active"] = as_bool(body["active"])
    if not out.get("user_name"):
        raise ScimError(400, "userName is required", "invalidValue")
    return out


def _ops(body: dict) -> list[dict]:
    ops = body.get("Operations")
    if not isinstance(ops, list) or not ops:
        raise ScimError(400, "PATCH needs a non-empty Operations list", "invalidSyntax")
    return ops


_EMAIL_PATH = re.compile(r'^emails(\[type eq "?\w+"?\])?(\.value)?$', re.IGNORECASE)


def patch_user(body: dict, current: dict) -> dict:
    out = dict(current)
    for op in _ops(body):
        kind, path, value = str(op.get("op", "")).lower(), op.get("path"), op.get("value")
        if kind not in ("add", "replace", "remove"):
            raise ScimError(400, f"Unsupported op {op.get('op')}", "invalidSyntax")
        pairs = [(path, value)] if path else list((value or {}).items())
        for p, v in pairs:
            key = str(p)
            low = key.lower()
            v = None if kind == "remove" else v
            if low == "active":
                out["active"] = as_bool(v) if v is not None else out.get("active", True)
            elif low == "username" and v:
                out["user_name"] = str(v)
            elif low == "displayname":
                out["display_name"] = v
            elif low == "externalid":
                out["external_id"] = v
            elif low == "name.givenname":
                out["given"] = v
            elif low == "name.familyname":
                out["family"] = v
            elif low == "name.formatted":
                out["display_name"] = v or out.get("display_name")
            elif low == "name" and isinstance(v, dict):
                out["given"] = v.get("givenName", out.get("given"))
                out["family"] = v.get("familyName", out.get("family"))
            elif _EMAIL_PATH.match(key) and v:
                out["email"] = _primary_email(v) if isinstance(v, list) else str(v)
            # Other attributes (title, department, enterprise extension…) are accepted and ignored.
    return out


_MEMBER_PATH = re.compile(r'^members\[value eq "([^"]+)"\]$', re.IGNORECASE)


def _member_ids(v: Any) -> set[str]:
    items = v if isinstance(v, list) else [v] if v else []
    return {str(i["value"]) for i in items if isinstance(i, dict) and i.get("value")}


def patch_group(body: dict, name: str, members: set[str]) -> tuple[str, set[str]]:
    for op in _ops(body):
        kind, path, value = str(op.get("op", "")).lower(), op.get("path"), op.get("value")
        low = str(path or "").lower()
        target = _MEMBER_PATH.match(str(path or ""))
        if target and kind == "remove":
            members = members - {target.group(1)}
        elif low == "members":
            ids = _member_ids(value)
            members = (members | ids if kind == "add" else members - ids if kind == "remove"
                       else ids if kind == "replace" else members)
        elif low == "displayname" and kind in ("add", "replace") and value:
            name = str(value)
        elif not path and isinstance(value, dict):
            name = str(value.get("displayName") or name)
            if "members" in value:
                ids = _member_ids(value["members"])
                members = members | ids if kind == "add" else ids
        elif kind not in ("add", "replace", "remove"):
            raise ScimError(400, f"Unsupported op {op.get('op')}", "invalidSyntax")
    return name, members


SERVICE_PROVIDER_CONFIG = {
    "schemas": ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    "patch": {"supported": True},
    "bulk": {"supported": False, "maxOperations": 0, "maxPayloadSize": 0},
    "filter": {"supported": True, "maxResults": 200},
    "changePassword": {"supported": False}, "sort": {"supported": False},
    "etag": {"supported": False},
    "authenticationSchemes": [{
        "type": "oauthbearertoken", "name": "OAuth Bearer Token", "primary": True,
        "description": "Token from FlagMesh, Team & access, Directory"}],
}

RESOURCE_TYPES = [
    {"schemas": ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], "id": "User",
     "name": "User", "endpoint": "/Users", "schema": USER},
    {"schemas": ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], "id": "Group",
     "name": "Group", "endpoint": "/Groups", "schema": GROUP},
]
