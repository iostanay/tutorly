"""Prepaid credits: one-time trial, per-request debits, exhaustion, idempotent purchases, packs from config."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from .conftest import _configure, auth, cue, guest_auth, rid
from .test_learn import explain_body


def _client_with(tmp_path, **env) -> Iterator[TestClient]:
    _configure(tmp_path, "fixture")
    os.environ.update({k: str(v) for k, v in env.items()})
    from app import db
    from app.config import get_settings

    get_settings.cache_clear()
    db.reset_engine_for_tests()
    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c
    for k in env:
        os.environ.pop(k, None)
    get_settings.cache_clear()
    db.reset_engine_for_tests()


@pytest.fixture
def credits_client(tmp_path):
    yield from _client_with(tmp_path, FREE_TRIAL_CREDITS="3", TRANSLATE_CHARS_PER_CREDIT="100", QUOTA_FREE_AI_REQUESTS="50", QUOTA_FREE_TRANSLATE_CHARS="100000", QUOTA_GUEST_AI_REQUESTS="50")


def test_trial_is_granted_once_and_visible(credits_client):
    h = auth("trial-user")
    u = credits_client.get("/v1/usage", headers=h).json()
    assert u["credits"] == {"enabled": True, "balance": 3, "trialCredits": 3, "trialGranted": True, "costs": {"ai_request": 1, "translate_chars_per_credit": 100}}
    # calling again never re-grants
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 3
    st = credits_client.get("/v1/billing/status", headers=h).json()
    assert st["model"] == "credits" and st["credits"]["balance"] == 3


def test_explain_debits_one_credit_and_retry_is_free(credits_client):
    h = auth("debit-user")
    req = rid()
    assert credits_client.post("/v1/explain", json=explain_body(request_id=req), headers=h).status_code == 200
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 2
    # same request id → served, not charged again
    assert credits_client.post("/v1/explain", json=explain_body(request_id=req), headers=h).status_code == 200
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 2


def test_translation_costs_per_characters_rounded_up(credits_client):
    h = auth("tr-user")
    body = {"cues": [cue(0, "a" * 150, 0)], "targetLanguage": "bn", "requestId": rid()}
    assert credits_client.post("/v1/translate", json=body, headers=h).status_code == 200
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 1  # 150 chars → 2 credits


def test_exhausted_credits_block_ai_but_not_free_features(credits_client):
    h = auth("empty-user")
    for _ in range(3):
        assert credits_client.post("/v1/explain", json=explain_body(), headers=h).status_code == 200
    r = credits_client.post("/v1/explain", json=explain_body(), headers=h)
    assert r.status_code == 402
    err = r.json()["error"]
    assert err["code"] == "credits_exhausted" and err["balance"] == 0 and err["needed"] == 1
    assert "buy a credit pack" in err["message"].lower()
    # nothing was charged for the refused call
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 0
    # revision cards / notes keep working (no credits involved)
    card = {"clientId": rid(), "videoId": "rfscVS0vtbw", "videoUrl": "https://www.youtube.com/watch?v=rfscVS0vtbw", "timestampMs": 1000, "passage": "p", "question": {"question": "q?", "choices": ["a", "b", "c", "d"], "correctIndex": 0, "explanation": "e"}, "chosenIndex": 1, "feedback": "f", "language": "bn"}
    assert credits_client.post("/v1/revision", json=card, headers=h).status_code in (200, 201)


def test_guests_get_a_trial_and_keep_their_identity_across_renewals(credits_client):
    h = guest_auth(credits_client)
    assert credits_client.get("/v1/usage", headers=h).json()["credits"]["balance"] == 3
    sub = credits_client.get("/v1/usage", headers=h).json()["subject"]
    # renewing with the old token keeps the same guest id (credits survive token rotation)
    renewed = credits_client.post("/v1/auth/guest", headers=h).json()["token"]
    assert credits_client.get("/v1/usage", headers={"Authorization": f"Bearer {renewed}"}).json()["subject"] == sub
    # a forged/foreign token yields a fresh identity
    fresh = credits_client.post("/v1/auth/guest", headers={"Authorization": "Bearer not-a-token"}).json()["token"]
    assert credits_client.get("/v1/usage", headers={"Authorization": f"Bearer {fresh}"}).json()["subject"] != sub
    # guests may buy packs (503 here: provider disabled), but not subscriptions
    assert credits_client.post("/v1/billing/checkout", json={"pack": "starter"}, headers=h).status_code == 503
    assert credits_client.post("/v1/billing/checkout", json={"plan": "monthly"}, headers=h).status_code == 403


def test_packs_come_from_config_only(tmp_path):
    for c in _client_with(tmp_path, CREDIT_PACKS_JSON='[{"id":"mini","name":"Mini","credits":10,"amount_minor":99},{"id":"bad","credits":0,"amount_minor":5},"junk"]', PLAN_CURRENCY="USD"):
        p = c.get("/v1/plans").json()
        assert p["model"] == "credits" and p["currency"] == "USD"
        assert p["trial"] == {"credits": 15, "oneTime": True}
        assert p["packs"] == [{"id": "mini", "name": "Mini", "credits": 10, "price": {"amountMinor": 99, "currency": "USD"}, "perCreditMinor": 9.9}]
        assert p["checkoutEnabled"] is False  # provider none
        assert c.post("/v1/billing/checkout", json={"pack": "mini"}, headers=auth("u")).status_code == 503
        assert c.post("/v1/billing/checkout", json={"pack": "nope"}, headers=auth("u")).status_code == 404


def test_purchase_webhook_grants_once_and_checks_amount(tmp_path):
    from app import billing
    from app.config import Settings, get_settings
    from app.db import get_engine, reset_engine_for_tests
    from sqlalchemy.orm import Session

    from app import usage

    os.environ.update({"DATABASE_URL": f"sqlite:///{tmp_path}/c.db", "BILLING_PROVIDER": "razorpay", "RAZORPAY_KEY_ID": "rzp_test_x", "RAZORPAY_KEY_SECRET": "s", "RAZORPAY_WEBHOOK_SECRET": "whsec", "PLAN_CURRENCY": "USD"})
    get_settings.cache_clear()
    reset_engine_for_tests()
    settings = Settings()
    provider = billing.make_provider(settings)
    pack = billing.find_pack(settings, "plus")
    assert pack and pack["credits"] == 200 and pack["price"] == {"amountMinor": 499, "currency": "USD"}

    def event(ev, pay_id="pay_1", amount=499, currency="USD", status="captured", kind="credits"):
        return {
            "event": ev,
            "created_at": 1700000000,
            "payload": {
                "payment": {"entity": {"id": pay_id, "amount": amount, "currency": currency, "status": status, "notes": {"owner_id": "user:buyer", "pack_id": "plus", "credits": "200", "kind": kind}}},
                "payment_link": {"entity": {"id": "plink_1", "status": "paid", "amount": amount, "amount_paid": amount, "notes": {"owner_id": "buyer", "pack_id": "plus", "credits": "200", "kind": kind}}},
            },
        }

    body = json.dumps(event("payment.captured")).encode()
    sig = hmac.new(b"whsec", body, hashlib.sha256).hexdigest()
    assert provider.verify_webhook(body, sig)["event"] == "payment.captured"
    try:
        with Session(get_engine()) as s:
            assert billing.apply_razorpay_event(s, event("payment.captured"), "evt_1") == "applied"
            assert usage.credits_balance(s, "user:buyer") == 200
            # redelivery (new event id, same payment id) → no second grant
            assert billing.apply_razorpay_event(s, event("payment.captured"), "evt_2") == "duplicate"
            # payment_link.paid for the same payment → still no second grant
            assert billing.apply_razorpay_event(s, event("payment_link.paid"), "evt_3") == "duplicate"
            assert usage.credits_balance(s, "user:buyer") == 200
            # underpaid / wrong currency / not captured / not ours → ignored
            assert billing.apply_razorpay_event(s, event("payment.captured", pay_id="pay_2", amount=100), "evt_4") == "ignored"
            assert billing.apply_razorpay_event(s, event("payment.captured", pay_id="pay_3", currency="INR"), "evt_5") == "ignored"
            assert billing.apply_razorpay_event(s, event("payment.captured", pay_id="pay_4", status="authorized"), "evt_6") == "ignored"
            assert billing.apply_razorpay_event(s, event("payment.captured", pay_id="pay_5", kind="other"), "evt_7") == "ignored"
            assert usage.credits_balance(s, "user:buyer") == 200
    finally:
        for k in ("BILLING_PROVIDER", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "PLAN_CURRENCY"):
            os.environ.pop(k, None)
        get_settings.cache_clear()
        reset_engine_for_tests()


@pytest.mark.anyio
async def test_credit_checkout_creates_payment_link():
    import respx
    from httpx import AsyncClient, Response

    from app import billing
    from app.config import Settings

    settings = Settings(billing_provider="razorpay", razorpay_key_id="rzp_test_x", razorpay_key_secret="s", razorpay_webhook_secret="w", plan_currency="USD")
    pack = billing.find_pack(settings, "starter")
    async with AsyncClient() as http:
        provider = billing.RazorpayBilling(settings, http)
        with respx.mock(base_url="https://api.razorpay.com") as mock:
            route = mock.post("/v1/payment_links").mock(return_value=Response(200, json={"id": "plink_9", "short_url": "https://rzp.io/l/abc", "status": "created"}))
            s = await provider.create_credit_checkout(owner_id="buyer", email="b@example.com", pack=pack, purchase_id="cr_123")
    assert s.url == "https://rzp.io/l/abc" and s.session_id == "plink_9"
    sent = json.loads(route.calls[0].request.content)
    assert sent["amount"] == 199 and sent["currency"] == "USD" and sent["reference_id"] == "cr_123"
    assert sent["notes"] == {"owner_id": "buyer", "pack_id": "starter", "credits": "50", "kind": "credits"}
    assert route.calls[0].request.headers["authorization"].startswith("Basic ")
