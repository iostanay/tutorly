"""/healthz, /v1/auth/guest, /v1/usage"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from .. import usage
from ..auth import Principal, get_principal, mint_guest_token
from ..config import Settings, get_settings
from ..db import database_ok, get_session
from ..schemas import GuestTokenResponse, HealthFeatures, HealthResponse, UsageResponse

router = APIRouter(tags=["meta"])


@router.get("/healthz", response_model=HealthResponse, response_model_by_alias=True)
def healthz(request: Request, settings: Settings = Depends(get_settings)) -> HealthResponse:
    return HealthResponse(
        version=settings.app_version,
        providerMode=request.app.state.providers.mode,
        features=HealthFeatures(
            translation=settings.translation_configured,
            explanation=settings.explanation_configured,
            auth=settings.auth_configured,
            database=database_ok(),
        ),
    )


@router.post("/v1/auth/guest", response_model=GuestTokenResponse, response_model_by_alias=True)
def guest_token(request: Request, settings: Settings = Depends(get_settings)) -> GuestTokenResponse:
    # An existing guest token in Authorization (even expired) renews the same identity.
    auth = request.headers.get("authorization", "")
    renew = auth[7:].strip() if auth.lower().startswith("bearer ") else None
    token, exp_ms = mint_guest_token(settings, renew=renew)
    return GuestTokenResponse(token=token, expiresAt=exp_ms)


@router.get("/v1/usage", response_model=UsageResponse)
def get_usage(principal: Principal = Depends(get_principal), settings: Settings = Depends(get_settings), session: Session = Depends(get_session)) -> UsageResponse:
    return UsageResponse(**usage.snapshot(session, principal, settings))
