"""Quotas and the usage ledger.

Rules (see docs/QUOTAS.md):
  * Limits are enforced server-side per UTC day for every principal (users and guests).
  * A request is charged only after the provider call succeeds.
  * The ledger is keyed by (subject, request_id). A retry with the same request id finds the
    existing row and is not charged again; concurrent duplicates collide on the unique
    constraint and one of them wins.
  * Pre-flight: the request is rejected (429 quota_exceeded) if used + requested > limit.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import Principal
from .config import Settings
from .db import CreditLedger, Entitlement, Profile, UsageEvent, now_utc

TRANSLATE_CHARS = "translate_chars"
AI_REQUESTS = "ai_requests"


@dataclass(frozen=True)
class Limits:
    tier: str
    translate_chars: int
    ai_requests: int

    def as_dict(self) -> dict[str, int]:
        return {TRANSLATE_CHARS: self.translate_chars, AI_REQUESTS: self.ai_requests}


def current_period() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d")


def resolve_tier(session: Session, principal: Principal) -> str:
    if not principal.is_user:
        return "guest"
    ent = session.execute(
        select(Entitlement)
        .where(Entitlement.owner_id == principal.id)
        .where((Entitlement.valid_until.is_(None)) | (Entitlement.valid_until > now_utc()))
        .order_by(Entitlement.created_at.desc())
    ).scalars().first()
    if ent and ent.tier == "premium":
        return "premium"
    profile = session.get(Profile, principal.id)
    if profile and profile.tier == "premium":
        return "premium"
    return "free"


def limits_for(tier: str, settings: Settings) -> Limits:
    if tier == "premium":
        return Limits(tier, settings.quota_premium_translate_chars, settings.quota_premium_ai_requests)
    if tier == "guest":
        return Limits(tier, settings.quota_guest_translate_chars, settings.quota_guest_ai_requests)
    return Limits("free", settings.quota_free_translate_chars, settings.quota_free_ai_requests)


def used_in_period(session: Session, subject: str, period: str) -> dict[str, int]:
    row = session.execute(
        select(func.coalesce(func.sum(UsageEvent.translate_chars), 0), func.coalesce(func.sum(UsageEvent.ai_requests), 0))
        .where(UsageEvent.subject == subject, UsageEvent.period == period, UsageEvent.succeeded.is_(True))
    ).one()
    return {TRANSLATE_CHARS: int(row[0]), AI_REQUESTS: int(row[1])}


# ---------------------------------------------------------------- prepaid credits


def credits_enabled(settings: Settings) -> bool:
    return settings.billing_model == "credits"


def credit_cost(settings: Settings, *, translate_chars: int = 0, ai_requests: int = 0) -> int:
    per = max(1, settings.translate_chars_per_credit)
    return ai_requests + (0 if translate_chars <= 0 else -(-translate_chars // per))


def credits_balance(session: Session, subject: str) -> int:
    return int(session.execute(select(func.coalesce(func.sum(CreditLedger.delta), 0)).where(CreditLedger.subject == subject)).scalar_one())


def trial_granted(session: Session, subject: str) -> bool:
    return session.execute(select(CreditLedger.id).where(CreditLedger.subject == subject, CreditLedger.reason == "trial")).first() is not None


def ensure_trial(session: Session, subject: str, settings: Settings) -> bool:
    """Grant the one-time free trial if this subject never had it. Returns True when granted now."""
    if settings.free_trial_credits <= 0 or trial_granted(session, subject):
        return False
    session.add(CreditLedger(subject=subject, delta=settings.free_trial_credits, reason="trial", ref="once"))
    try:
        session.commit()
        return True
    except IntegrityError:
        session.rollback()
        return False


def grant_credits(session: Session, subject: str, amount: int, *, reason: str, ref: str) -> bool:
    """Idempotent credit grant (purchase webhook / operator). Returns False if (reason, ref) was already applied."""
    session.add(CreditLedger(subject=subject, delta=amount, reason=reason, ref=ref))
    try:
        session.commit()
        return True
    except IntegrityError:
        session.rollback()
        return False


def credits_snapshot(session: Session, subject: str, settings: Settings) -> dict:
    return {
        "enabled": credits_enabled(settings),
        "balance": credits_balance(session, subject),
        "trialCredits": settings.free_trial_credits,
        "trialGranted": trial_granted(session, subject),
        "costs": {"ai_request": 1, "translate_chars_per_credit": settings.translate_chars_per_credit},
    }


def snapshot(session: Session, principal: Principal, settings: Settings) -> dict:
    tier = resolve_tier(session, principal)
    limits = limits_for(tier, settings)
    period = current_period()
    used = used_in_period(session, principal.subject, period)
    remaining = {k: max(0, v - used.get(k, 0)) for k, v in limits.as_dict().items()}
    snap = {"tier": tier, "subject": principal.subject, "period": period, "limits": limits.as_dict(), "used": used, "remaining": remaining}
    if credits_enabled(settings):
        ensure_trial(session, principal.subject, settings)
        snap["credits"] = credits_snapshot(session, principal.subject, settings)
        # Mirrored into `remaining` so every translate/explain/practice response carries the balance.
        snap["remaining"]["credits"] = snap["credits"]["balance"]
    return snap


def find_existing(session: Session, subject: str, request_id: str) -> UsageEvent | None:
    return session.execute(select(UsageEvent).where(UsageEvent.subject == subject, UsageEvent.request_id == request_id)).scalars().first()


def preflight(session: Session, principal: Principal, settings: Settings, *, translate_chars: int = 0, ai_requests: int = 0) -> dict:
    """Raise 429 if this request would exceed the daily limits. Returns the usage snapshot."""
    snap = snapshot(session, principal, settings)
    over = []
    if translate_chars and snap["used"][TRANSLATE_CHARS] + translate_chars > snap["limits"][TRANSLATE_CHARS]:
        over.append(f"translation characters ({snap['remaining'][TRANSLATE_CHARS]} left today)")
    if ai_requests and snap["used"][AI_REQUESTS] + ai_requests > snap["limits"][AI_REQUESTS]:
        over.append(f"AI requests ({snap['remaining'][AI_REQUESTS]} left today)")
    if over:
        raise HTTPException(
            status_code=429,
            detail={"code": "quota_exceeded", "message": f"Daily limit reached for {', '.join(over)} on the {snap['tier']} plan."},
            headers={"Retry-After": "3600"},
        )
    # Prepaid credits (premium subscribers, when that model is on, are not charged credits).
    if credits_enabled(settings) and snap["tier"] != "premium":
        cost = credit_cost(settings, translate_chars=translate_chars, ai_requests=ai_requests)
        balance = snap["credits"]["balance"]
        if cost > balance:
            raise HTTPException(
                status_code=402,
                detail={
                    "code": "credits_exhausted",
                    "message": (
                        f"You have {balance} credit{'s' if balance != 1 else ''} left and this needs {cost}. "
                        "Your free trial credits are used up — buy a credit pack to continue. Saved cards and revision still work."
                    ),
                    "balance": balance,
                    "needed": cost,
                },
            )
    return snap


def charge(
    session: Session,
    principal: Principal,
    *,
    request_id: str,
    kind: str,
    translate_chars: int = 0,
    ai_requests: int = 0,
    provider_tokens: int | None = None,
    settings: Settings | None = None,
) -> bool:
    """Record a successful provider call (and debit credits when that model is on).
    Returns False if this request id was already charged."""
    ev = UsageEvent(
        subject=principal.subject,
        request_id=request_id,
        kind=kind,
        period=current_period(),
        translate_chars=translate_chars,
        ai_requests=ai_requests,
        provider_tokens=provider_tokens,
        succeeded=True,
    )
    session.add(ev)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        return False
    if settings is not None and credits_enabled(settings) and resolve_tier(session, principal) != "premium":
        cost = credit_cost(settings, translate_chars=translate_chars, ai_requests=ai_requests)
        if cost > 0:
            # Same (subject, reason=kind, ref=request_id) → a retry never double-charges.
            grant_credits(session, principal.subject, -cost, reason=kind, ref=request_id)
    return True
