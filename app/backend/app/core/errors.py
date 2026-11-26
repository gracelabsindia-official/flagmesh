"""Consistent error envelope: {"error": {"code", "message", "details", "correlation_id"}}."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str, details: Any = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class NotFound(AppError):
    status_code = 404
    code = "not_found"


class Conflict(AppError):
    status_code = 409
    code = "conflict"


class Forbidden(AppError):
    status_code = 403
    code = "forbidden"


class Unauthorized(AppError):
    status_code = 401
    code = "unauthorized"


class UpstreamError(AppError):
    """An external system (e.g. Flagsmith) failed or returned an unexpected response."""

    status_code = 502
    code = "upstream_error"


def _envelope(request: Request, status: int, code: str, message: str, details: Any) -> JSONResponse:
    cid = getattr(request.state, "correlation_id", None)
    body = {"error": {"code": code, "message": message, "details": details, "correlation_id": cid}}
    return JSONResponse(status_code=status, content=body)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError) -> JSONResponse:
        return _envelope(request, exc.status_code, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]
        return _envelope(request, 422, "validation_error", "Request validation failed", details)
