#!/usr/bin/env python3
"""One-command local FlagMesh with a local Flagsmith and demo data.

    python scripts/quickstart.py up        build, start, bootstrap, seed, print sign-in details
    python scripts/quickstart.py status    containers and health
    python scripts/quickstart.py logs      follow logs
    python scripts/quickstart.py down      stop (data is kept)
    python scripts/quickstart.py nuke --yes   stop and delete all local data and credentials

Idempotent: running `up` again keeps existing data, secrets and credentials. Generated
credentials are written to .flagmesh/credentials.txt (git-ignored), never printed in full in CI.
Requires Docker with Compose v2 and Python 3.10+. Standard library only.
"""

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / ".env"
STATE = ROOT / ".flagmesh"
CREDS = STATE / "credentials.txt"
COMPOSE = ["docker", "compose", "--env-file", str(ENV), "-f", str(ROOT / "compose.yaml"),
           "--profile", "flagsmith"]
# The script calls 127.0.0.1: on some hosts "localhost" tries IPv6 first and stalls per request.
FLAGSMITH = "http://127.0.0.1:8000"
API = "http://127.0.0.1:8080"
UI = "http://127.0.0.1:3000"
WORKSPACE = "demo"
OWNER, APPROVER = "admin@example.com", "approver@example.com"  # roles: admin, incident commander
TEAM = {"engineer": "engineer@example.com", "viewer": "viewer@example.com"}
FS_FEATURES = [("ai_summary_provider", True, "fireworks"), ("doc_enrichment", True, None),
               ("checkout_enabled", True, None)]


# Windows consoles default to a legacy code page that cannot print ▸ ✓ ✗; never crash on output.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(errors="replace")


def say(msg: str) -> None:
    print(f"\033[36m▸\033[0m {msg}", flush=True)


def fail(msg: str) -> None:
    sys.exit(f"\033[31m✗ {msg}\033[0m")


def run(args: list[str], capture: bool = False) -> str:
    r = subprocess.run(args, cwd=ROOT, text=True, capture_output=capture, check=False)
    if r.returncode != 0:
        detail = (r.stderr or r.stdout or "").strip()[-2000:] if capture else ""
        fail(f"Command failed: {' '.join(args[:6])} …\n{detail}")
    return r.stdout if capture else ""


# --- .env ---------------------------------------------------------------------------------

def read_env() -> dict[str, str]:
    if not ENV.exists():
        return {}
    out = {}
    for line in ENV.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def set_env(updates: dict[str, str]) -> None:
    """Fill or replace keys in .env, keeping comments and every other line as they are."""
    lines = ENV.read_text(encoding="utf-8").splitlines() if ENV.exists() else []
    pending = dict(updates)
    for i, line in enumerate(lines):
        key = line.split("=", 1)[0].strip()
        if "=" in line and not line.lstrip().startswith("#") and key in pending:
            lines[i] = f"{key}={pending.pop(key)}"
    lines += [f"{k}={v}" for k, v in pending.items()]
    ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ensure_env() -> dict[str, str]:
    if not ENV.exists():
        shutil.copyfile(ROOT / ".env.example", ENV)
        say("Created .env from .env.example")
    env = read_env()
    fill = {}
    for key, size in (("POSTGRES_PASSWORD", 24), ("FLAGMESH_SECRET_KEY", 48),
                      ("FLAGSMITH_DJANGO_SECRET_KEY", 48)):
        if not env.get(key) or env.get(key) == "change-me":
            fill[key] = secrets.token_urlsafe(size)
    if fill:
        set_env(fill)
        say(f"Generated local secrets: {', '.join(fill)}")
    return read_env()


# --- HTTP ---------------------------------------------------------------------------------

def http(method: str, url: str, body: dict | None = None, headers: dict | None = None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, _parse(r.read())
    except urllib.error.HTTPError as e:
        return e.code, _parse(e.read())
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return 0, None


def _parse(raw: bytes):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return raw.decode(errors="replace")[:300]


def wait_for(name: str, url: str, timeout: int = 300) -> None:
    say(f"Waiting for {name} …")
    end = time.time() + timeout
    while time.time() < end:
        status, _ = http("GET", url)
        if 200 <= status < 400:
            return
        time.sleep(3)
    fail(f"{name} did not become ready at {url}. Check: python scripts/quickstart.py logs")


# --- Flagsmith bootstrap ------------------------------------------------------------------

def bootstrap_flagsmith(creds: dict) -> dict:
    """Create an admin, organisation, project, environment, demo flags and a master API key
    through Flagsmith's public REST API. Nothing touches Flagsmith's database directly."""
    email = creds.setdefault("flagsmith_email", OWNER)
    password = creds.setdefault("flagsmith_password", secrets.token_urlsafe(16) + "Aa1!")
    status, body = http("POST", f"{FLAGSMITH}/api/v1/auth/users/", {
        "email": email, "password": password, "re_password": password,
        "first_name": "Local", "last_name": "Admin", "sign_up_type": "NO_INVITE"})
    if status not in (200, 201):
        status, body = http("POST", f"{FLAGSMITH}/api/v1/auth/login/",
                            {"email": email, "password": password})
    if status not in (200, 201) or not isinstance(body, dict) or "key" not in body:
        fail(f"Could not create or sign in the Flagsmith admin (HTTP {status}): {body}")
    auth = {"Authorization": f"Token {body['key']}"}

    def api(method: str, path: str, data: dict | None = None):
        s, b = http(method, f"{FLAGSMITH}/api/v1{path}", data, auth)
        if s not in (200, 201):
            fail(f"Flagsmith {method} {path} failed (HTTP {s}): {b}")
        return b

    orgs = api("GET", "/organisations/")
    orgs = orgs.get("results", orgs) if isinstance(orgs, dict) else orgs
    org = next((o for o in orgs if o["name"] == "FlagMesh demo"), None) or \
        api("POST", "/organisations/", {"name": "FlagMesh demo"})
    projects = api("GET", f"/projects/?organisation={org['id']}")
    project = next((p for p in projects if p["name"] == "Demo app"), None) or \
        api("POST", "/projects/", {"name": "Demo app", "organisation": org["id"]})
    envs = api("GET", f"/environments/?project={project['id']}")
    envs = envs.get("results", envs) if isinstance(envs, dict) else envs
    env = next((e for e in envs if e["name"] == "Production"), None) or \
        api("POST", "/environments/", {"name": "Production", "project": project["id"]})
    existing = api("GET", f"/projects/{project['id']}/features/?page_size=100")
    names = {f["name"] for f in existing.get("results", [])}
    for name, enabled, value in FS_FEATURES:
        if name not in names:
            data = {"name": name, "default_enabled": enabled, "project": project["id"]}
            if value is not None:
                data["initial_value"] = value
            api("POST", f"/projects/{project['id']}/features/", data)
    # Feature Health: FlagMesh marks the flags it changes unhealthy/healthy through this provider.
    hp = f"{FLAGSMITH}/api/v1/projects/{project['id']}/feature-health/providers/"
    s, rows = http("GET", hp, None, auth)
    if s == 200 and not any(r.get("name") == "Webhook" for r in rows or []):
        http("POST", hp, {"name": "Webhook"}, auth)
    key = api("POST", f"/organisations/{org['id']}/master-api-keys/",
              {"name": "flagmesh-local", "is_admin": True})["key"]
    say("Flagsmith: organisation, project, Production environment, 3 demo flags and Feature Health ready")
    return {"FLAGMESH_FLAGSMITH_API_URL": "http://flagsmith:8000/api/v1",
            "FLAGMESH_FLAGSMITH_UI_URL": "http://localhost:8000",
            "FLAGMESH_FLAGSMITH_API_KEY": key, "FLAGMESH_DEMO_ENV_KEY": env["api_key"]}


# --- FlagMesh bootstrap -------------------------------------------------------------------

def cli(*args: str, password: str | None = None) -> str:
    extra = ["-e", f"FLAGMESH_NEW_PASSWORD={password}"] if password else []
    return run([*COMPOSE, "exec", "-T", *extra, "api", "python", "-m", "app.cli", *args],
               capture=True)


def bootstrap_flagmesh(creds: dict) -> None:
    if creds.get("owner_token"):
        return
    out = cli("bootstrap", "--workspace", WORKSPACE, "--name", "Demo", "--email", OWNER)
    values = dict(line.split("=", 1) for line in out.strip().splitlines() if "=" in line)
    creds["owner_token"], creds["intake_secret"] = values["token"], values["intake_secret"]
    out = cli("add-user", "--workspace", WORKSPACE, "--email", APPROVER, "--role",
              "commander")
    creds["approver_token"] = out.strip().split("=", 1)[1]
    out = cli("break-glass", "--workspace", WORKSPACE, "--email", "breakglass@example.com")
    creds["breakglass_token"] = out.strip().split("=", 1)[1]
    for email, key in ((OWNER, "owner_password"), (APPROVER, "approver_password")):
        creds[key] = secrets.token_urlsafe(12)
        cli("set-password", "--email", email, password=creds[key])
    say(f"FlagMesh: workspace '{WORKSPACE}' with admin, incident commander and break-glass accounts")


def ensure_team(creds: dict) -> None:
    """An engineer (raises incidents, proposes backups) and leadership (business view): a demo person for every role."""
    for role, email in TEAM.items():
        key = f"{role}_password"
        if creds.get(key):
            continue
        cli("add-user", "--workspace", WORKSPACE, "--email", email, "--role", role)
        creds[key] = secrets.token_urlsafe(12)
        cli("set-password", "--email", email, password=creds[key])
        say(f"FlagMesh: {role} {email}")


# Readable names for the team directory (Team & access). Fictional, one per role.
DEMO_NAMES = {OWNER: "Demo Admin", APPROVER: "Demo Commander", TEAM["engineer"]: "Demo Engineer",
              TEAM["viewer"]: "Demo Leadership", "breakglass@example.com": "Break-glass on-call"}


def name_team(creds: dict) -> None:
    if creds.get("names_set"):
        return
    for email, name in DEMO_NAMES.items():
        cli("rename", "--email", email, "--name", name)
    creds["names_set"] = "yes"


def demo_accounts(creds: dict) -> str:
    """FLAGMESH_DEMO_ACCOUNTS for this local stack: one-click sign-in on the login page."""
    return json.dumps([
        {"label": "Admin", "note": "Runs the workspace: people, roles, connections",
         "email": OWNER, "password": creds["owner_password"]},
        {"label": "Incident commander", "note": "On-call: runs incidents, approves backups",
         "email": APPROVER, "password": creds["approver_password"]},
        {"label": "Engineer", "note": "Builds the safety net: features, services, backups",
         "email": TEAM["engineer"], "password": creds["engineer_password"]},
        {"label": "Leadership", "note": "Business view: outage cost, readiness, requests",
         "email": TEAM["viewer"], "password": creds["viewer_password"]},
        {"method": "token", "label": "Break-glass", "note": "Token sign-in when SSO is down; Incident commander, audited",
         "workspace": WORKSPACE, "token": creds["breakglass_token"]},
    ], separators=(",", ":"))


def seed(creds: dict, env: dict) -> None:
    if creds.get("seeded"):
        return
    child = {**os.environ, "FLAGMESH_API": API, "FLAGMESH_WS": WORKSPACE,
             "FLAGMESH_TOKEN": creds["owner_token"],
             "FLAGMESH_DEMO_ENV_KEY": env.get("FLAGMESH_DEMO_ENV_KEY", "")}
    r = subprocess.run([sys.executable, str(ROOT / "scripts/development/seed_demo.py")],
                       cwd=ROOT, env=child, text=True, capture_output=True, check=False)
    if r.returncode != 0:
        fail(f"Seeding demo data failed:\n{(r.stderr or r.stdout)[-1500:]}")
    creds["seeded"] = "yes"
    say("Example app registered: services, features and backups (no incidents, no costs)")


# --- commands -----------------------------------------------------------------------------

def load_creds() -> dict:
    if not CREDS.exists():
        return {}
    return dict(line.split(": ", 1) for line in CREDS.read_text(encoding="utf-8").splitlines()
                if ": " in line and not line.startswith("#"))


def save_creds(creds: dict) -> None:
    STATE.mkdir(exist_ok=True)
    (STATE / ".gitignore").write_text("*\n", encoding="utf-8")
    body = ["# Local development credentials generated by scripts/quickstart.py. Do not share.",
            *[f"{k}: {v}" for k, v in creds.items()]]
    CREDS.write_text("\n".join(body) + "\n", encoding="utf-8")


def up(args) -> None:
    if not shutil.which("docker"):
        fail("Docker is not installed. Install Docker Desktop or Docker Engine with Compose v2.")
    if subprocess.run(["docker", "info"], capture_output=True, check=False).returncode != 0:
        fail("Docker is not running. Start Docker Desktop and try again.")
    env = ensure_env()
    say("Building and starting containers (first run takes a few minutes) …")
    run([*COMPOSE, "up", "-d", *([] if args.no_build else ["--build"])])
    wait_for("Flagsmith", f"{FLAGSMITH}/health/")
    wait_for("FlagMesh API", f"{API}/api/v1/readyz")
    creds = load_creds()
    if not env.get("FLAGMESH_FLAGSMITH_API_KEY"):
        set_env(bootstrap_flagsmith(creds))
        save_creds(creds)
        say("Restarting FlagMesh API and worker with the Flagsmith key …")
        run([*COMPOSE, "up", "-d", "--force-recreate", "--no-deps", "api", "worker"])
        wait_for("FlagMesh API", f"{API}/api/v1/readyz")
        env = read_env()
    bootstrap_flagmesh(creds)
    ensure_team(creds)
    name_team(creds)
    save_creds(creds)
    seed(creds, env)
    save_creds(creds)
    accounts = demo_accounts(creds)
    if env.get("FLAGMESH_DEMO_ACCOUNTS", "[]") != accounts or args.reset_demo_accounts:
        set_env({"FLAGMESH_DEMO_ACCOUNTS": accounts})
        say("Demo sign-ins added to .env; restarting the API …")
        run([*COMPOSE, "up", "-d", "--force-recreate", "--no-deps", "api"])
        wait_for("FlagMesh API", f"{API}/api/v1/readyz")
    wait_for("FlagMesh UI", f"{UI}/login")
    print(f"""
\033[32m✓ FlagMesh is running\033[0m

  FlagMesh UI     http://localhost:3000
  FlagMesh API    http://localhost:8080/api/v1/docs
  Flagsmith       http://localhost:8000

  On the sign-in page, choose "Use a demo account" for one-click sign-in as:
    Admin        {OWNER}      everything: connections, sign-in, members
    Commander    {APPROVER}   runs incidents, approves backups
    Engineer     {TEAM['engineer']}   maps features to services, proposes backups
    Leadership   {TEAM['viewer']}     business view, raises requests
    Break-glass  API token, for when single sign-on is down
  Each role does its part: propose as the Engineer, approve as the Incident commander.
  Passwords, API tokens and the Flagsmith login are in {CREDS.relative_to(ROOT)}

  Next: replay a real OpenAI outage (updates 5 minutes apart) and follow "Try it" in README.md:
    python datasets/replay_incident.py openai --resource fireworks-ai --gap 300
  Stop with: python scripts/quickstart.py down
""")


def main() -> None:
    p = argparse.ArgumentParser(prog="quickstart", description=__doc__.split("\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    u = sub.add_parser("up")
    u.add_argument("--no-build", action="store_true", help="reuse previously built images")
    u.add_argument("--reset-demo-accounts", action="store_true",
                   help="rewrite FLAGMESH_DEMO_ACCOUNTS in .env from the generated credentials")
    sub.add_parser("down")
    sub.add_parser("status")
    sub.add_parser("logs")
    n = sub.add_parser("nuke")
    n.add_argument("--yes", action="store_true", help="confirm deleting all local data")
    args = p.parse_args()
    if args.cmd == "up":
        up(args)
    elif args.cmd == "down":
        run([*COMPOSE, "down"])
    elif args.cmd == "status":
        run([*COMPOSE, "ps"])
    elif args.cmd == "logs":
        subprocess.run([*COMPOSE, "logs", "-f", "--tail", "100"], cwd=ROOT, check=False)
    elif args.cmd == "nuke":
        if not args.yes:
            fail("This deletes all local FlagMesh and Flagsmith data. Re-run with --yes.")
        run([*COMPOSE, "down", "-v"])
        shutil.rmtree(STATE, ignore_errors=True)
        if ENV.exists():
            set_env({"FLAGMESH_FLAGSMITH_API_KEY": "", "FLAGMESH_DEMO_ENV_KEY": ""})
        say("Removed containers, volumes and local credentials (.env secrets kept)")


if __name__ == "__main__":
    main()
