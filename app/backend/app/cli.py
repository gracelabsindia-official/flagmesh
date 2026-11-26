"""Administrative CLI. Tokens are printed once and only their hash is stored.

    python -m app.cli bootstrap --workspace acme --name "Acme" --email ops@example.com
    python -m app.cli add-user --workspace acme --email ic@example.com --role commander
    python -m app.cli break-glass --workspace acme --email breakglass@example.com
    python -m app.cli set-password --email ops@example.com
    python -m app.cli rename --email ops@example.com --name "Ops Lead"

Passwords are never accepted as arguments (they would land in shell history and process lists):
set-password reads FLAGMESH_NEW_PASSWORD from the environment, or prompts.
"""

import argparse
import getpass
import os
import secrets
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.base import init_engine, session_factory
from app.database.models import ApiToken, Membership, User, Workspace
from app.domain.enums import LEGACY_ROLES, Role
from app.security.passwords import hash_password, password_problem
from app.security.tokens import display_prefix, generate_token, hash_token
from app.services import audit
from app.services.audit import Actor


def _issue_token(session: Session, user: User, name: str) -> str:
    token = generate_token()
    session.add(ApiToken(user_id=user.id, name=name, token_hash=hash_token(token),
                         prefix=display_prefix(token)))
    return token


def _user(session: Session, email: str, display_name: str, break_glass: bool = False) -> User:
    email = email.strip().lower()
    user = session.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, display_name=display_name, is_break_glass=break_glass)
        session.add(user)
        session.flush()
    return user


def bootstrap(session: Session, slug: str, name: str, email: str) -> tuple[Workspace, str, str]:
    if session.scalar(select(Workspace).where(Workspace.slug == slug)):
        raise SystemExit(f"Workspace '{slug}' already exists")
    ws = Workspace(slug=slug, name=name, intake_secret=secrets.token_urlsafe(32))
    session.add(ws)
    session.flush()
    user = _user(session, email, email.split("@")[0])
    session.add(Membership(user_id=user.id, workspace_id=ws.id, role=Role.ADMIN))
    token = _issue_token(session, user, "bootstrap")
    audit.record(session, workspace_id=ws.id, actor=Actor.system(), action="workspace.created",
                 target_type="workspace", target_id=ws.id, details={"owner": user.id})
    session.commit()
    return ws, token, ws.intake_secret


def add_user(session: Session, slug: str, email: str, role: Role,
             break_glass: bool = False) -> str:
    ws = session.scalar(select(Workspace).where(Workspace.slug == slug))
    if ws is None:
        raise SystemExit(f"Workspace '{slug}' not found")
    user = _user(session, email, email.split("@")[0], break_glass)
    session.add(Membership(user_id=user.id, workspace_id=ws.id, role=role))
    token = _issue_token(session, user, "break-glass" if break_glass else "cli")
    audit.record(session, workspace_id=ws.id, actor=Actor.system(), action="member.added",
                 target_type="user", target_id=user.id,
                 details={"role": role, "break_glass": break_glass})
    session.commit()
    return token


def set_password(session: Session, email: str, password: str) -> None:
    problem = password_problem(password)
    if problem:
        raise SystemExit(problem)
    user = session.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        raise SystemExit(f"No user with email {email}")
    user.password_hash = hash_password(password)
    user.failed_logins, user.locked_until = 0, None
    for m in session.scalars(select(Membership).where(Membership.user_id == user.id)):
        audit.record(session, workspace_id=m.workspace_id, actor=Actor.system(),
                     action="auth.password_set", target_type="user", target_id=user.id,
                     details={})
    session.commit()


def rename(session: Session, email: str, name: str) -> None:
    user = session.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        raise SystemExit(f"No user with email {email}")
    user.display_name = name.strip()[:200] or user.display_name
    session.commit()


def _read_password() -> str:
    value = os.environ.get("FLAGMESH_NEW_PASSWORD")
    if value:
        return value
    first = getpass.getpass("New password: ")
    if first != getpass.getpass("Repeat password: "):
        raise SystemExit("Passwords do not match")
    return first


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="flagmesh")
    sub = parser.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("bootstrap")
    b.add_argument("--workspace", required=True)
    b.add_argument("--name", required=True)
    b.add_argument("--email", required=True)
    a = sub.add_parser("add-user")
    a.add_argument("--workspace", required=True)
    a.add_argument("--email", required=True)
    a.add_argument("--role", required=True, choices=[*(r.value for r in Role), *LEGACY_ROLES])
    g = sub.add_parser("break-glass")
    g.add_argument("--workspace", required=True)
    g.add_argument("--email", required=True)
    pw = sub.add_parser("set-password")
    pw.add_argument("--email", required=True)
    rn = sub.add_parser("rename")
    rn.add_argument("--email", required=True)
    rn.add_argument("--name", required=True)
    args = parser.parse_args(argv)

    init_engine(get_settings().database_url)
    with session_factory()() as session:
        if args.cmd == "bootstrap":
            ws, token, secret = bootstrap(session, args.workspace, args.name, args.email)
            print(f"workspace={ws.slug}\ntoken={token}\nintake_secret={secret}")
        elif args.cmd == "add-user":
            print(f"token={add_user(session, args.workspace, args.email, Role(args.role))}")
        elif args.cmd == "rename":
            rename(session, args.email, args.name)
            print("name updated")
        elif args.cmd == "set-password":
            set_password(session, args.email, _read_password())
            print("password updated")
        else:
            # Break-glass: independent of any external IdP, limited to incident command.
            token = add_user(session, args.workspace, args.email, Role.COMMANDER, True)
            print(f"token={token}")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
