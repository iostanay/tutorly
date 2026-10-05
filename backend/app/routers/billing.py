"""/v1/plans, /v1/billing/* — plan comparison, entitlement status, checkout, cancel, webhook."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import billing, usage
from ..auth import Principal, get_principal, get_user
from ..config import Settings, get_settings
from ..db import get_session, new_id

router = APIRouter(prefix="/v1", tags=["billing"])


@router.get("/plans")
def plans(settings: Settings = Depends(get_settings)) -> dict:
    return billing.plans_payload(settings)


@router.get("/billing/status")
def status(principal: Principal = Depends(get_principal), settings: Settings = Depends(get_settings), session: Session = Depends(get_session)) -> dict:
    tier = usage.resolve_tier(session, principal)
    history = billing.entitlement_history(session, principal.id) if principal.is_user else []
    active = next((e for e in history if billing.is_active(e)), None)
    credits = usage.credits_snapshot(session, principal.subject, settings) if usage.credits_enabled(settings) else None
    if credits is not None:
        usage.ensure_trial(session, principal.subject, settings)
        credits = usage.credits_snapshot(session, principal.subject, settings)
    return {
        "tier": tier,
        "model": settings.billing_model,
        "credits": credits,
        "plan": (active.source.split(":")[1] if active and ":" in active.source else None),
        "renewsAt": active.valid_until.isoformat() if active and active.valid_until else None,
        "cancelled": bool(active and active.source.endswith("subscription.cancelled")),
        "subscriptionId": active.external_ref if active else None,
        "checkoutEnabled": billing.plans_payload(settings)["checkoutEnabled"],
        "provider": settings.billing_provider,
        "adsEnabled": tier in ("free", "guest") and billing.sponsor_slot(settings)["enabled"],
        "sponsorSlot": billing.sponsor_slot(settings) if tier in ("free", "guest") else {"enabled": False},
        "history": [{"tier": e.tier, "source": e.source, "validUntil": e.valid_until.isoformat() if e.valid_until else None, "createdAt": e.created_at.isoformat()} for e in history[:20]],
    }


class CheckoutBody(BaseModel):
    plan: str | None = Field(default=None, pattern="^(monthly|yearly)$")
    pack: str | None = Field(default=None, max_length=40)


@router.post("/billing/checkout")
async def checkout(body: CheckoutBody, request: Request, principal: Principal = Depends(get_principal), settings: Settings = Depends(get_settings)) -> dict:
    """Credit packs can be bought by signed-in users and by guests (the guest id is stable across
    token renewals; clearing extension storage loses it — the UI warns). Subscriptions need an account."""
    provider = request.app.state.billing
    user = principal
    try:
        if body.pack:
            pack = billing.find_pack(settings, body.pack)
            if not pack or settings.billing_model != "credits":
                raise HTTPException(404, {"code": "unknown_pack", "message": "That credit pack does not exist."})
            s = await provider.create_credit_checkout(owner_id=principal.subject, email=user.email, pack=pack, purchase_id=f"cr_{new_id()[:20]}")
            # Returning a URL grants nothing: credits are added only by the verified payment webhook.
            return {"url": s.url, "paymentLinkId": s.session_id, "note": f"Pay on the secure Razorpay page; {pack['credits']} credits are added once the payment is confirmed."}
        if not body.plan:
            raise HTTPException(422, {"code": "validation_error", "message": "Choose a pack or a plan."})
        if not principal.is_user:
            raise HTTPException(403, {"code": "sign_in_required", "message": "Sign in to subscribe."})
        s = await provider.create_checkout(owner_id=user.id, email=user.email, plan=body.plan)
    except billing.BillingDisabled as e:
        raise HTTPException(503, {"code": "billing_disabled", "message": "Purchases are not available yet — the merchant account is not configured."}) from e
    except RuntimeError as e:
        raise HTTPException(502, {"code": "billing_provider_error", "message": "The payment provider could not start checkout. Please try again later."}) from e
    return {"url": s.url, "subscriptionId": s.session_id, "note": "Complete payment on the hosted page; access is enabled after the provider confirms."}


class CancelBody(BaseModel):
    at_cycle_end: bool = Field(default=True, alias="atCycleEnd")
    model_config = {"populate_by_name": True}


@router.post("/billing/cancel")
async def cancel(body: CancelBody, request: Request, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    provider = request.app.state.billing
    sub_id = billing.current_subscription_ref(session, user.id)
    if not sub_id:
        raise HTTPException(404, {"code": "no_subscription", "message": "No active subscription to cancel."})
    try:
        await provider.cancel(subscription_id=sub_id, at_cycle_end=body.at_cycle_end)
    except billing.BillingDisabled as e:
        raise HTTPException(503, {"code": "billing_disabled", "message": "Billing is disabled."}) from e
    except RuntimeError as e:
        raise HTTPException(502, {"code": "billing_provider_error", "message": "The payment provider could not cancel. Please try again."}) from e
    # The entitlement itself changes when the provider's subscription.cancelled webhook arrives.
    return {"requested": True, "atCycleEnd": body.at_cycle_end}


@router.post("/billing/webhook")
async def webhook(request: Request, session: Session = Depends(get_session)) -> dict:
    """Unauthenticated by design (called by the provider); trust comes only from the signature."""
    provider = request.app.state.billing
    payload = await request.body()
    sig = request.headers.get("x-razorpay-signature", "")
    try:
        event = provider.verify_webhook(payload, sig)
    except billing.BillingDisabled as e:
        raise HTTPException(503, {"code": "billing_disabled", "message": "Billing is disabled."}) from e
    except billing.WebhookVerificationError as e:
        raise HTTPException(400, {"code": "bad_signature", "message": "Webhook signature verification failed."}) from e
    result = billing.apply_razorpay_event(session, event, request.headers.get("x-razorpay-event-id"))
    return {"result": result}
