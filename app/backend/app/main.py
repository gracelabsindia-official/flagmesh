"""FastAPI application factory."""

import re

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.routers import (
    actions,
    assistant,
    auth,
    budget,
    comms,
    connections,
    directory,
    flagsmith,
    incidents,
    insights,
    intake,
    members,
    registry,
    scim,
    slack,
    team_requests,
    workspace,
    workspaces,
)
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.observability import CorrelationIdMiddleware, configure_logging
from app.database.base import init_engine
from app.services.scim import ScimError

_WS_PATH = re.compile(r"^/api/v1/workspaces/([a-z0-9-]+)/")


def create_app(database_url: str | None = None) -> FastAPI:
    settings = get_settings()
    configure_logging()
    init_engine(database_url or settings.database_url)

    app = FastAPI(
        title="FlagMesh API",
        version="0.1.0",
        description="Dependency-aware incident response coordinated through Flagsmith.",
        openapi_url="/api/v1/openapi.json",
        docs_url="/api/v1/docs",
    )
    app.add_middleware(CorrelationIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Correlation-ID"],
        expose_headers=["X-Correlation-ID"],
    )
    install_error_handlers(app)

    @app.middleware("http")
    async def _read_only_workspaces(request: Request, call_next):
        """The public demo can be opened by anyone and changed by nobody: every write under a
        read-only workspace is refused here, before any router runs. Asking the assistant reads."""
        m = _WS_PATH.match(request.url.path)
        if (m and request.method not in ("GET", "HEAD", "OPTIONS")
                and not request.url.path.endswith("/assistant/ask")
                and get_settings().is_read_only(m.group(1))):
            body = {"error": {"code": "read_only", "details": None,
                              "message": "This is the demo workspace: you can look around, but "
                                         "nothing here can be changed. Create an account to try it "
                                         "on your own company.",
                              "correlation_id": getattr(request.state, "correlation_id", None)}}
            return JSONResponse(body, status_code=403)
        return await call_next(request)

    @app.exception_handler(ScimError)
    async def _scim_error(_request, exc: ScimError) -> JSONResponse:
        return JSONResponse(exc.body(), status_code=exc.status, media_type="application/scim+json")

    for module in (auth, assistant, workspace, registry, flagsmith, incidents, actions, intake,
                   slack, connections, insights, workspaces, members, directory, scim,
                   team_requests, comms, budget):
        app.include_router(module.router, prefix="/api/v1")
    app.include_router(comms.public, prefix="/api/v1")
    return app
