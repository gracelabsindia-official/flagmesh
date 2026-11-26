import os
from collections.abc import Iterator
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("FLAGMESH_FLAGSMITH_API_KEY", "test-key")

from app import cli  # noqa: E402
from app.database.base import Base, get_engine, session_factory  # noqa: E402
from app.domain.enums import Role  # noqa: E402
from app.integrations.flagsmith import get_flagsmith_client  # noqa: E402
from app.integrations.flagsmith.client import FlagsmithClient  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services import jobs  # noqa: E402
from app.services.actions import EXECUTE_JOB  # noqa: E402
from app.services.execution import make_handler  # noqa: E402
from tests.fakes import FakeFlagsmith  # noqa: E402

BASE = "https://flagsmith.test/api/v1"


@dataclass
class Ctx:
    client: TestClient
    fs: FakeFlagsmith
    owner: dict
    ic: dict
    observer: dict
    developer: dict
    intake_secret: str
    ws: str = "acme"

    def url(self, path: str) -> str:
        return f"/api/v1/workspaces/{self.ws}{path}"

    def run_jobs(self) -> int:
        handlers = {EXECUTE_JOB: make_handler(lambda: self.flagsmith_client())}
        count = 0
        with session_factory()() as session:
            while jobs.run_once(session, handlers):
                count += 1
        return count

    def flagsmith_client(self) -> FlagsmithClient:
        return FlagsmithClient(BASE, self.fs.api_key, transport=self.fs.transport())


def _h(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def ctx(tmp_path) -> Iterator[Ctx]:
    # FLAGMESH_TEST_DATABASE_URL runs the suite against PostgreSQL (schema reset per test).
    url = os.environ.get("FLAGMESH_TEST_DATABASE_URL") or f"sqlite:///{tmp_path / 'test.db'}"
    app = create_app(url)
    Base.metadata.drop_all(get_engine())
    Base.metadata.create_all(get_engine())
    fs = FakeFlagsmith()
    with session_factory()() as s:
        _, owner_token, secret = cli.bootstrap(s, "acme", "Acme", "owner@example.com")
        ic = cli.add_user(s, "acme", "ic@example.com", Role.COMMANDER)
        obs = cli.add_user(s, "acme", "obs@example.com", Role.LEADERSHIP)
        dev = cli.add_user(s, "acme", "dev@example.com", Role.ENGINEER)
    c = Ctx(client=TestClient(app), fs=fs, owner=_h(owner_token), ic=_h(ic),
            observer=_h(obs), developer=_h(dev), intake_secret=secret)
    app.dependency_overrides[get_flagsmith_client] = c.flagsmith_client
    yield c
    get_engine().dispose()
