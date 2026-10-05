"""One-time Razorpay setup helper (run by the operator, never by the extension).

Creates the Monthly and Yearly subscription plans in YOUR Razorpay account from the prices in
`.env` (PLAN_MONTHLY_AMOUNT_MINOR / PLAN_YEARLY_AMOUNT_MINOR) and prints the lines to add to `.env`.
Idempotent: if a plan with the same name, period and amount already exists it is reused.

    cd backend && .venv/bin/python scripts/razorpay_setup.py            # uses RAZORPAY_KEY_ID/SECRET from .env
    cd backend && .venv/bin/python scripts/razorpay_setup.py --write    # also writes RAZORPAY_PLAN_ID_* into .env

Use TEST-mode keys (rzp_test_…) first; switch to live keys only after a full test-mode run (docs/BILLING.md).
API reference: POST /v1/plans {period, interval, item:{name, amount, currency}} → {id: plan_…}.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import Settings  # noqa: E402

API = "https://api.razorpay.com/v1"


def find_existing(client: httpx.Client, auth: tuple[str, str], name: str, period: str, amount: int, currency: str) -> str | None:
    r = client.get(f"{API}/plans", auth=auth, params={"count": 100})
    if r.status_code == 401:
        raise SystemExit(
            "Razorpay rejected the API key (401 Unauthorized). Check RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in backend/.env: "
            "the secret is shown only once when the key is generated — if in doubt, Dashboard → Account & Settings → API Keys → "
            "Regenerate Test Key and paste BOTH new values."
        )
    r.raise_for_status()
    for p in r.json().get("items", []):
        item = p.get("item") or {}
        if item.get("name") == name and p.get("period") == period and int(item.get("amount", -1)) == amount and item.get("currency") == currency:
            return str(p["id"])
    return None


def ensure_plan(client: httpx.Client, auth: tuple[str, str], name: str, period: str, amount: int, currency: str) -> str:
    existing = find_existing(client, auth, name, period, amount, currency)
    if existing:
        print(f"  reuse  {name}: {existing}")
        return existing
    r = client.post(
        f"{API}/plans",
        auth=auth,
        json={"period": period, "interval": 1, "item": {"name": name, "amount": amount, "currency": currency, "description": f"Tutorly {name} subscription"}},
    )
    if r.status_code >= 400:
        raise SystemExit(f"Razorpay refused to create {name}: {r.status_code} {r.text}")
    pid = str(r.json()["id"])
    print(f"  create {name}: {pid}")
    return pid


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="write RAZORPAY_PLAN_ID_MONTHLY/YEARLY into .env")
    args = ap.parse_args()
    s = Settings()
    if not s.razorpay_key_id or not s.razorpay_key_secret:
        raise SystemExit("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env first (Dashboard → Account & Settings → API Keys).")
    if s.billing_model != "credits" and (not s.plan_monthly_amount_minor or not s.plan_yearly_amount_minor):
        raise SystemExit("Set PLAN_MONTHLY_AMOUNT_MINOR and PLAN_YEARLY_AMOUNT_MINOR in backend/.env first (e.g. 14900 and 99900 for ₹149 / ₹999).")
    mode = "TEST" if s.razorpay_key_id.startswith("rzp_test_") else "LIVE"
    print(f"Razorpay key {s.razorpay_key_id[:12]}… ({mode} mode), currency {s.plan_currency}, model {s.billing_model}")
    auth = (s.razorpay_key_id, s.razorpay_key_secret)
    lines: dict[str, str] = {"BILLING_PROVIDER": "razorpay"}
    with httpx.Client(timeout=20) as client:
        # Verify the key pair with a cheap read that every account can do (the Subscriptions
        # endpoints answer 401 on accounts that do not have that product enabled).
        r = client.get(f"{API}/payments", auth=auth, params={"count": 1})
        if r.status_code == 401:
            raise SystemExit("Razorpay rejected the API key (401 Unauthorized). Check RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in backend/.env (Dashboard → API Keys → Regenerate and paste BOTH values).")
        r.raise_for_status()
        print("  key OK")
        if s.billing_model == "credits":
            print("  credits model: no subscription plans needed (packs come from CREDIT_PACKS_JSON; checkout uses Payment Links).")
        else:
            monthly = ensure_plan(client, auth, "Tutorly Monthly", "monthly", s.plan_monthly_amount_minor, s.plan_currency)
            yearly = ensure_plan(client, auth, "Tutorly Yearly", "yearly", s.plan_yearly_amount_minor, s.plan_currency)
            lines.update({"RAZORPAY_PLAN_ID_MONTHLY": monthly, "RAZORPAY_PLAN_ID_YEARLY": yearly})
    if not s.razorpay_webhook_secret:
        import secrets

        lines["RAZORPAY_WEBHOOK_SECRET"] = secrets.token_hex(24)
        print("  generated RAZORPAY_WEBHOOK_SECRET — paste the SAME value into Dashboard → Webhooks when you register the webhook URL.")
    print("\nAdd to backend/.env:")
    for k, v in lines.items():
        print(f"  {k}={v}")
    if args.write:
        env = Path(__file__).resolve().parents[1] / ".env"
        text = env.read_text(encoding="utf-8") if env.exists() else ""
        for k, v in lines.items():
            if re.search(rf"^{k}=.*$", text, flags=re.M):
                text = re.sub(rf"^{k}=.*$", f"{k}={v}", text, flags=re.M)
            else:
                text += f"\n{k}={v}"
        env.write_text(text, encoding="utf-8")
        print(f"\nWrote {env}. Register the webhook (Dashboard → Webhooks → https://<public backend>/v1/billing/webhook, events payment.captured + payment_link.paid) with the same RAZORPAY_WEBHOOK_SECRET, then restart the backend.")
    print("\nCheckout stays disabled until BILLING_PROVIDER=razorpay AND all RAZORPAY_* values are set; test with rzp_test_ keys first.")


if __name__ == "__main__":
    main()
