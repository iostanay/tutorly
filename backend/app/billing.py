"""Credit packs, plans, entitlements and the billing-provider interface (Razorpay).

Default model is prepaid CREDITS: a one-time free trial, then credit packs bought as one-time
payments through Razorpay Payment Links (USD or any currency the merchant account supports).
The older monthly/yearly subscription model remains available with BILLING_MODEL=subscription.

Status: NO merchant account is configured. `BILLING_PROVIDER=none` keeps checkout disabled and
`/v1/billing/checkout` returns 503 `billing_disabled`. The Razorpay adapter is wired for hosted
checkout (subscription `short_url`), signed webhooks and cancellation, but has not been
exercised against a live or test Razorpay account. See docs/BILLING.md for merchant setup.

Entitlement rules
  * Only verified webhook events (or an operator) write `entitlements`; a browser redirect or a
    client-chosen plan never grants premium.
  * `billing_events.event_id` is unique → duplicate deliveries are no-ops.
  * Plan prices come from configuration; nothing here invents a price.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import Settings
from .db import BillingEvent, Entitlement

log = logging.getLogger("tutorly.billing")


# ---------------------------------------------------------------- credit packs


def credit_packs(settings: Settings) -> list[dict]:
    """Packs come only from configuration (CREDIT_PACKS_JSON); malformed entries are dropped."""
    try:
        raw = json.loads(settings.credit_packs_json or "[]")
    except json.JSONDecodeError:
        log.error("CREDIT_PACKS_JSON is not valid JSON")
        return []
    packs = []
    for item in raw if isinstance(raw, list) else []:
        try:
            credits = int(item["credits"])
            amount = int(item["amount_minor"])
            pid = str(item["id"])
        except (KeyError, TypeError, ValueError):
            continue
        if credits <= 0 or amount <= 0 or not pid:
            continue
        packs.append(
            {
                "id": pid,
                "name": str(item.get("name") or pid.title()),
                "credits": credits,
                "price": {"amountMinor": amount, "currency": settings.plan_currency},
                "perCreditMinor": round(amount / credits, 2),
            }
        )
    return packs


def find_pack(settings: Settings, pack_id: str) -> dict | None:
    return next((p for p in credit_packs(settings) if p["id"] == pack_id), None)


# ---------------------------------------------------------------- plans


def plans_payload(settings: Settings) -> dict:
    """Plan comparison data. Prices are None (not shown) until configured; never invented."""

    def price(amount_minor: int | None, currency: str, interval: str) -> dict | None:
        if not amount_minor:
            return None
        return {"amountMinor": amount_minor, "currency": currency, "interval": interval}

    monthly = price(settings.plan_monthly_amount_minor, settings.plan_currency, "month")
    yearly = price(settings.plan_yearly_amount_minor, settings.plan_currency, "year")
    discount = None
    if monthly and yearly and monthly["amountMinor"] > 0:
        discount = round((1 - yearly["amountMinor"] / (monthly["amountMinor"] * 12)) * 100)
    packs = credit_packs(settings)
    return {
        "model": settings.billing_model,
        "currency": settings.plan_currency,
        "checkoutEnabled": settings.billing_provider != "none" and (settings.billing_model != "credits" or bool(packs)),
        "provider": settings.billing_provider,
        "trial": {"credits": settings.free_trial_credits, "oneTime": True},
        "creditCosts": {"ai_request": 1, "translate_chars_per_credit": settings.translate_chars_per_credit},
        "packs": packs,
        "plans": [
            {
                "id": "free",
                "name": "Free",
                "price": {"amountMinor": 0, "currency": settings.plan_currency, "interval": "month"},
                "quota": {"translate_chars": settings.quota_free_translate_chars, "ai_requests": settings.quota_free_ai_requests},
                "ads": True,
                "features": ["stuck_here", "practice", "revision_local", "saved_local", "share"],
            },
            {
                "id": "monthly",
                "name": "Monthly",
                "price": monthly,
                "quota": {"translate_chars": settings.quota_premium_translate_chars, "ai_requests": settings.quota_premium_ai_requests},
                "ads": False,
                "features": ["stuck_here", "practice", "revision_cloud", "saved_cloud", "share", "no_ads", "higher_quota"],
                "renewal": "Renews every month until cancelled; cancellation takes effect at the end of the current period.",
            },
            {
                "id": "yearly",
                "name": "Yearly",
                "price": yearly,
                "discountPercentVsMonthly": discount,
                "quota": {"translate_chars": settings.quota_premium_translate_chars, "ai_requests": settings.quota_premium_ai_requests},
                "ads": False,
                "features": ["stuck_here", "practice", "revision_cloud", "saved_cloud", "share", "no_ads", "higher_quota"],
                "renewal": "Renews every 12 months until cancelled; cancellation takes effect at the end of the current period.",
            },
        ],
        "sponsorSlot": sponsor_slot(settings),
        "notes": "Quotas are daily and configurable on every plan. Prices appear only once the merchant configures them.",
    }


def sponsor_slot(settings: Settings) -> dict:
    """First-party sponsorship slot shown ONLY on the free tier, only when real content is configured.
    Nothing about the learner (captions, notes, answers, history) is ever sent anywhere for this."""
    enabled = bool(settings.sponsor_slot_enabled and settings.sponsor_slot_title and settings.sponsor_slot_url)
    return {
        "enabled": enabled,
        "label": "Sponsored",
        "title": settings.sponsor_slot_title if enabled else None,
        "body": settings.sponsor_slot_body if enabled else None,
        "url": settings.sponsor_slot_url if enabled else None,
    }


# ---------------------------------------------------------------- provider interface


@dataclass(frozen=True)
class CheckoutSession:
    url: str
    session_id: str


class BillingDisabled(Exception):
    pass


class WebhookVerificationError(Exception):
    pass


class BillingProvider(Protocol):
    name: str

    async def create_checkout(self, *, owner_id: str, email: str | None, plan: str) -> CheckoutSession: ...

    async def create_credit_checkout(self, *, owner_id: str, email: str | None, pack: dict, purchase_id: str) -> CheckoutSession: ...

    def verify_webhook(self, payload: bytes, signature_header: str) -> dict: ...

    async def cancel(self, *, subscription_id: str, at_cycle_end: bool) -> dict: ...


class DisabledBilling:
    name = "none"

    async def create_checkout(self, **_) -> CheckoutSession:
        raise BillingDisabled()

    async def create_credit_checkout(self, **_) -> CheckoutSession:
        raise BillingDisabled()

    def verify_webhook(self, payload: bytes, signature_header: str) -> dict:
        raise BillingDisabled()

    async def cancel(self, **_) -> dict:
        raise BillingDisabled()


class RazorpayBilling:
    """Razorpay Subscriptions via REST (no SDK). UNVERIFIED against a real account.

    * Create subscription: POST /v1/subscriptions {plan_id, total_count, notes}; the response
      carries `short_url` (hosted checkout page) which we return as the checkout URL.
    * Webhook: `X-Razorpay-Signature` = HMAC-SHA256(hex) of the raw body with the webhook secret.
    * Cancel: POST /v1/subscriptions/{id}/cancel {cancel_at_cycle_end: 1|0}.
    """

    name = "razorpay"
    API = "https://api.razorpay.com/v1"

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None):
        if not (settings.razorpay_key_id and settings.razorpay_key_secret and settings.razorpay_webhook_secret):
            raise RuntimeError("Razorpay billing requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET")
        self._key = settings.razorpay_key_id
        self._secret = settings.razorpay_key_secret
        self._whsec = settings.razorpay_webhook_secret
        self._plans = {"monthly": settings.razorpay_plan_id_monthly, "yearly": settings.razorpay_plan_id_yearly}
        self._client = client

    def _auth(self) -> dict[str, str]:
        token = base64.b64encode(f"{self._key}:{self._secret}".encode()).decode()
        return {"Authorization": f"Basic {token}", "Content-Type": "application/json"}

    async def create_checkout(self, *, owner_id: str, email: str | None, plan: str) -> CheckoutSession:
        plan_id = self._plans.get(plan)
        if not plan_id:
            raise BillingDisabled()
        body = {"plan_id": plan_id, "total_count": 120 if plan == "monthly" else 10, "customer_notify": 1, "notes": {"owner_id": owner_id, "plan": plan}}
        client = self._client or httpx.AsyncClient(timeout=20)
        try:
            r = await client.post(f"{self.API}/subscriptions", headers=self._auth(), json=body)
        finally:
            if self._client is None:
                await client.aclose()
        if r.status_code >= 300:
            log.error("razorpay create subscription failed: %s %s", r.status_code, r.text[:200])
            raise RuntimeError("Razorpay refused to create the subscription")
        data = r.json()
        return CheckoutSession(url=data["short_url"], session_id=data["id"])

    async def create_credit_checkout(self, *, owner_id: str, email: str | None, pack: dict, purchase_id: str) -> CheckoutSession:
        """One-time payment via a Razorpay Payment Link. Credits are granted ONLY by the signed
        payment.captured / payment_link.paid webhook, keyed by the payment id."""
        body = {
            "amount": int(pack["price"]["amountMinor"]),
            "currency": pack["price"]["currency"],
            "description": f"{pack['name']} pack — {pack['credits']} credits",
            "reference_id": purchase_id[:40],
            "notes": {"owner_id": owner_id, "pack_id": pack["id"], "credits": str(pack["credits"]), "kind": "credits"},
            "notify": {"sms": False, "email": bool(email)},
            "reminder_enable": False,
        }
        if email:
            body["customer"] = {"email": email}
        client = self._client or httpx.AsyncClient(timeout=20)
        try:
            r = await client.post(f"{self.API}/payment_links", headers=self._auth(), json=body)
        finally:
            if self._client is None:
                await client.aclose()
        if r.status_code >= 300:
            log.error("razorpay create payment link failed: %s %s", r.status_code, r.text[:200])
            raise RuntimeError("Razorpay refused to create the payment link")
        data = r.json()
        return CheckoutSession(url=data["short_url"], session_id=data["id"])

    def verify_webhook(self, payload: bytes, signature_header: str) -> dict:
        if not signature_header:
            raise WebhookVerificationError("missing signature")
        expected = hmac.new(self._whsec.encode(), payload, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature_header.strip()):
            raise WebhookVerificationError("signature mismatch")
        try:
            return json.loads(payload)
        except json.JSONDecodeError as e:
            raise WebhookVerificationError("invalid JSON") from e

    async def cancel(self, *, subscription_id: str, at_cycle_end: bool) -> dict:
        client = self._client or httpx.AsyncClient(timeout=20)
        try:
            r = await client.post(f"{self.API}/subscriptions/{subscription_id}/cancel", headers=self._auth(), json={"cancel_at_cycle_end": 1 if at_cycle_end else 0})
        finally:
            if self._client is None:
                await client.aclose()
        if r.status_code >= 300:
            raise RuntimeError("Razorpay refused the cancellation")
        return r.json()


def make_provider(settings: Settings, client: httpx.AsyncClient | None = None) -> BillingProvider:
    if settings.billing_provider == "razorpay":
        return RazorpayBilling(settings, client)
    return DisabledBilling()


# ---------------------------------------------------------------- event → entitlement

PREMIUM_EVENTS = {"subscription.activated", "subscription.charged", "subscription.resumed"}
PENDING_EVENTS = {"subscription.authenticated", "subscription.pending"}  # no access change yet
END_EVENTS = {"subscription.cancelled", "subscription.completed", "subscription.halted", "subscription.paused", "subscription.expired"}


CREDIT_EVENTS = {"payment.captured", "payment_link.paid"}


def _entity(event: dict, name: str) -> dict:
    return ((event.get("payload") or {}).get(name) or {}).get("entity") or {}


def razorpay_event_id(event: dict, header_id: str | None) -> str | None:
    """Razorpay does not guarantee an id in the body; prefer the x-razorpay-event-id header,
    then derive a stable id from event + entity id + created_at."""
    if header_id:
        return f"rzp_{header_id}"
    ev = event.get("event")
    created = event.get("created_at")
    ent = _entity(event, "subscription") or _entity(event, "payment") or _entity(event, "payment_link")
    if ev and ent.get("id") and created:
        return f"rzp_{ev}_{ent['id']}_{created}"
    return None


def apply_credit_purchase(session: Session, event: dict) -> str:
    """payment.captured / payment_link.paid → grant the pack's credits once per payment id.
    The amount actually paid must match the configured pack price (notes are set by us, but
    the paid amount is the ground truth)."""
    from . import usage  # local import: usage imports db, billing imports usage lazily

    payment = _entity(event, "payment")
    link = _entity(event, "payment_link")
    notes = dict(link.get("notes") or {}) or dict(payment.get("notes") or {})
    if notes.get("kind") != "credits":
        return "ignored"
    owner_id = notes.get("owner_id")
    pack_id = notes.get("pack_id")
    payment_id = payment.get("id") or (link.get("id") if event.get("event") == "payment_link.paid" else None)
    if not (owner_id and pack_id and payment_id):
        log.warning("credit purchase event without owner/pack/payment id")
        return "ignored"
    status = payment.get("status") or link.get("status")
    if status not in ("captured", "paid"):
        return "ignored"
    settings = _settings_for_webhook()
    pack = find_pack(settings, str(pack_id))
    if not pack:
        log.error("credit purchase for unknown pack %s", pack_id)
        return "ignored"
    paid = int(payment.get("amount") or link.get("amount_paid") or link.get("amount") or 0)
    currency = payment.get("currency") or link.get("currency")
    if paid < pack["price"]["amountMinor"] or (currency and currency != pack["price"]["currency"]):
        log.error("credit purchase amount mismatch: paid %s %s for pack %s", paid, currency, pack_id)
        return "ignored"
    subject = str(owner_id) if str(owner_id).startswith(("user:", "guest:")) else f"user:{owner_id}"
    granted = usage.grant_credits(session, subject, pack["credits"], reason="purchase", ref=str(payment_id))
    return "applied" if granted else "duplicate"


def _settings_for_webhook() -> Settings:
    from .config import get_settings

    return get_settings()


def apply_razorpay_event(session: Session, event: dict, header_id: str | None = None) -> str:
    """Idempotently apply a verified event. Returns 'applied' | 'duplicate' | 'ignored'."""
    event_id = razorpay_event_id(event, header_id)
    event_type = str(event.get("event") or "")
    if not event_id:
        return "ignored"
    session.add(BillingEvent(event_id=event_id, provider="razorpay", event_type=event_type, payload=event))
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        return "duplicate"
    if event_type in CREDIT_EVENTS:
        return apply_credit_purchase(session, event)
    sub = _entity(event, "subscription")
    owner_id = (sub.get("notes") or {}).get("owner_id")
    plan = (sub.get("notes") or {}).get("plan") or "monthly"
    if not owner_id:
        log.warning("billing event %s has no owner_id note", event_id)
        return "ignored"
    current_end = sub.get("current_end")
    valid_until = datetime.fromtimestamp(int(current_end), tz=UTC) if current_end else None
    if event_type in PREMIUM_EVENTS:
        session.add(Entitlement(owner_id=str(owner_id), tier="premium", source=f"razorpay:{plan}", external_ref=sub.get("id"), valid_until=valid_until))
        session.commit()
        return "applied"
    if event_type in END_EVENTS:
        # Cancellation at cycle end keeps access until current_end; immediate end → now.
        until = valid_until if event_type == "subscription.cancelled" and valid_until else None
        session.add(Entitlement(owner_id=str(owner_id), tier="premium" if until else "free", source=f"razorpay:{event_type}", external_ref=sub.get("id"), valid_until=until))
        session.commit()
        return "applied"
    if event_type in PENDING_EVENTS:
        return "ignored"
    return "ignored"


def _aware(dt: datetime | None) -> datetime | None:
    """SQLite drops tzinfo; treat stored timestamps as UTC."""
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def is_active(e: Entitlement) -> bool:
    until = _aware(e.valid_until)
    return e.tier == "premium" and (until is None or until > datetime.now(UTC))


def entitlement_history(session: Session, owner_id: str) -> list[Entitlement]:
    return list(session.execute(select(Entitlement).where(Entitlement.owner_id == owner_id).order_by(Entitlement.created_at.desc())).scalars().all())


def current_subscription_ref(session: Session, owner_id: str) -> str | None:
    for e in entitlement_history(session, owner_id):
        if is_active(e) and e.external_ref:
            return e.external_ref
    return None
