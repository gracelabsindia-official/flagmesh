"""FastAPI application factory."""

from fastapi import FastAPI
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

    @app.exception_handler(ScimError)
    async def _scim_error(_request, exc: ScimError) -> JSONResponse:
        return JSONResponse(exc.body(), status_code=exc.status, media_type="application/scim+json")

    for module in (auth, assistant, workspace, registry, flagsmith, incidents, actions, intake,
                   slack, connections, insights, workspaces, members, directory, scim,
                   team_requests, comms, budget):
        app.include_router(module.router, prefix="/api/v1")
    app.include_router(comms.public, prefix="/api/v1")
    return app
