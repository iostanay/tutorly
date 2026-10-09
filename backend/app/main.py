"""Tutorly backend — FastAPI application."""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .config import get_settings
from .db import get_engine
from .deps import Providers
from . import billing
from .routers import billing as billing_router
from .routers import learn, legal, meta, notes, revision

log = logging.getLogger("tutorly")


def _configure_logging(level: str) -> None:
    logging.basicConfig(level=level.upper(), format="%(asctime)s %(levelname)s %(name)s: %(message)s", stream=sys.stderr)
    # Never log request bodies (transcripts/notes) at INFO; uvicorn access logs only show paths.


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    _configure_logging(settings.log_level)
    problems = settings.validate_for_startup()
    if problems:
        for p in problems:
            log.error("startup check failed: %s", p)
        raise RuntimeError("Refusing to start: " + "; ".join(problems))
    if settings.provider_mode == "fixture":
        log.warning("PROVIDER_MODE=fixture — all translations/explanations are labelled fakes for development.")
    client = httpx.AsyncClient(timeout=httpx.Timeout(settings.provider_timeout_seconds, connect=10.0))
    app.state.http = client
    app.state.providers = Providers(settings, client)
    app.state.billing = billing.make_provider(settings, client)
    get_engine()
    try:
        yield
    finally:
        await client.aclose()


class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Cache-Control", "no-store")
        resp.headers.setdefault("Referrer-Policy", "no-referrer")
        return resp


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Tutorly API", version=settings.app_version, lifespan=lifespan, docs_url="/docs" if settings.app_env != "production" else None, redoc_url=None)

    # CORS is a browser courtesy, not an auth boundary: every /v1 route authenticates independently.
    origins = settings.cors_origins
    if settings.app_env != "production" and not origins:
        origins = ["http://localhost:3000", "http://localhost:5173"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        # Extension pages: Chrome/Edge ids are 32 letters a–p; Safari uses safari-web-extension://<UUID>; Firefox moz-extension://<UUID>.
        allow_origin_regex=r"^(chrome-extension://[a-p]{32}|(safari-web-extension|moz-extension)://[0-9A-Fa-f-]{36})$" if settings.app_env != "production" else None,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=600,
    )
    app.add_middleware(SecurityHeaders)

    @app.exception_handler(HTTPException)
    async def http_exc(_: Request, exc: HTTPException):
        detail = exc.detail
        if isinstance(detail, dict) and "code" in detail:
            body = {"error": {"code": detail["code"], "message": detail.get("message", ""), **{k: v for k, v in detail.items() if k not in ("code", "message")}}}
        else:
            body = {"error": {"code": f"http_{exc.status_code}", "message": str(detail)}}
        return JSONResponse(status_code=exc.status_code, content=body, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_exc(_: Request, exc: RequestValidationError):
        first = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(p) for p in first.get("loc", []) if p != "body")
        return JSONResponse(status_code=422, content={"error": {"code": "validation_error", "message": f"Invalid request{f' at {loc}' if loc else ''}: {first.get('msg', '')}"}})

    @app.exception_handler(Exception)
    async def unhandled(_: Request, exc: Exception):
        log.exception("unhandled error: %s", type(exc).__name__)
        return JSONResponse(status_code=500, content={"error": {"code": "internal_error", "message": "Internal server error."}})

    app.include_router(meta.router)
    app.include_router(learn.router)
    app.include_router(notes.router)
    app.include_router(billing_router.router)
    app.include_router(revision.router)
    app.include_router(legal.router)
    return app


app = create_app()
