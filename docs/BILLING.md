# Credits, plans & billing — status: BUILT, NOT ENABLED

## Billing model (default): one-time free trial + prepaid credit packs
`BILLING_MODEL=credits`. Every account or guest identity receives `FREE_TRIAL_CREDITS` (default 15)
**once** — there is no daily reset. One explanation, practice question or quiz costs 1 credit;
translation costs 1 credit per `TRANSLATE_CHARS_PER_CREDIT` characters (rounded up). When the
balance is too low the backend answers `402 credits_exhausted` *before* calling the provider, and
the extension says "buy a credit pack" — saved cards, vocabulary and revision keep working.

Packs come only from `CREDIT_PACKS_JSON` (defaults: Starter 50 credits $1.99 · Plus 200 credits
$4.99 · Pro 600 credits $9.99, USD). Provider cost is ≈ $0.003 per credit at 2026 Gemini Flash
prices (≈ $0.005 from Jan 2027), so the defaults carry a healthy margin; change them freely.

Purchase flow: Settings → Credits → *Buy Plus* → `POST /v1/billing/checkout {pack}` (signed-in
users only, so credits bind to an account) → the backend creates a **Razorpay Payment Link**
(`POST /v1/payment_links`, `notes = {owner_id, pack_id, credits, kind:"credits"}`, `reference_id`)
→ the learner pays on Razorpay's hosted page → Razorpay sends `payment.captured` /
`payment_link.paid` to `/v1/billing/webhook` → after HMAC verification the backend grants the pack's
credits **once per payment id** (`credit_ledger` unique on `(subject, reason, ref)`), and only if the
paid amount and currency match the configured pack. The redirect itself grants nothing.

Ledger: `credit_ledger` (`backend/migrations/0003_credits.sql`), balance = `SUM(delta)` per subject.
Guests: trial only — clearing extension storage yields a new guest and a new trial, so the trial is a
cost cap, not an anti-abuse boundary; purchases require sign-in.

USD with Razorpay requires **international payments** enabled on the merchant account (Razorpay
dashboard → request activation; supported for registered Indian businesses, with FX settlement
to INR). Until then, keep `PLAN_CURRENCY=INR` for a test run.

## Subscription model (optional, BILLING_MODEL=subscription)

`BILLING_PROVIDER=none` by default. `POST /v1/billing/checkout` returns `503 billing_disabled`,
the Plans screen shows "Subscriptions are not available yet", and **no price is shown unless an
operator sets one** in `.env`. No merchant account exists, nothing has been charged, and the
Razorpay adapter has only been exercised against signed test payloads in the test-suite.

## Plans (`GET /v1/plans`)
| Plan | Quota (per UTC day) | Ads | Price |
|---|---|---|---|
| Free | `QUOTA_FREE_*` (default 30 AI requests / 20,000 chars) | yes — a clearly labelled first-party **Sponsored** slot | 0 |
| Monthly | `QUOTA_PREMIUM_*` (default 500 / 500,000) | no | `PLAN_MONTHLY_AMOUNT_MINOR` or "Price not announced yet" |
| Yearly | same as Monthly | no | `PLAN_YEARLY_AMOUNT_MINOR` or "Price not announced yet" |

* The word "unlimited" never appears; quotas are numbers that come from configuration.
* The yearly discount percentage is **computed** from the two configured prices, never typed in.
* Renewal and cancellation text comes with each plan (`renewal` field): monthly plans renew every
  month, yearly plans every year; cancelling keeps access until the end of the paid period.
* Both the Plans screen and the backend refuse to *grant* anything: the tier shown in the
  extension is read from `GET /v1/billing/status`, which only reflects `entitlements` rows.

## Entitlements (how someone becomes premium)
* `entitlements` table + `usage.resolve_tier()` — the **only** way a user becomes `premium`.
  Rows are append-only (auditable history, returned as `history` by `/v1/billing/status`).
* Rows are written only by (a) a webhook whose signature verified, or (b) an operator SQL insert.
  There is no endpoint that accepts a plan or tier from the client, and a checkout redirect
  grants nothing.
* `billing_events` is keyed by the provider event id → duplicate webhook deliveries are no-ops
  (tested in `test_razorpay_webhook_signature_idempotency_and_lifecycle`).

## Razorpay Subscriptions adapter (`backend/app/billing.py::RazorpayBilling`)
* `create_checkout(owner, plan)` → `POST /v1/subscriptions` with the configured `plan_id`,
  `notes.owner_id`, `total_count` (120 months / 10 years) → returns the hosted `short_url`.
  The extension opens that page in a new tab; it never sees card data.
* `verify_webhook(raw_body, signature)` → HMAC-SHA256 hex of the raw body with
  `RAZORPAY_WEBHOOK_SECRET`, compared with `hmac.compare_digest`. Bad/missing signature → 400.
* Event id = `x-razorpay-event-id` header, else derived from `(event, subscription id, created_at)`.
* Lifecycle mapping (`apply_razorpay_event`):
  * `subscription.authenticated`, `activated`, `charged`, `resumed` → `premium` until `current_end`
  * `subscription.pending`, `halted`, `paused` → `pending` (access ends at the last paid `current_end`)
  * `subscription.cancelled`, `completed`, `expired` → `cancelled` (keeps access until `current_end`, then free)
* `cancel(subscription_id, at_cycle_end=True)` → `POST /v1/subscriptions/{id}/cancel`.

## Subscription pricing rationale (only for BILLING_MODEL=subscription)
Gemini Flash paid tier (official pricing page, 2026-10-05): input $0.75 / output $3.75 per 1M tokens
until 31 Dec 2026, doubling on 1 Jan 2027. One explanation ≈ 1,000 input + 500 output tokens
(Bengali output tokenises heavily) ≈ $0.0026 ≈ ₹0.22 now, ≈ ₹0.45 in 2027. Cloud Translation is
$20 per 1M characters — far more than Gemini-translate, so leave `GOOGLE_TRANSLATE_API_KEY` empty.

| Plan | Price | Daily quota | Worst-case provider cost per user-day (2026 / 2027) |
|---|---|---|---|
| Free | ₹0 (sponsor slot) | 20 AI · 20,000 chars | ₹4.5 / ₹9 |
| Monthly | ₹149 | 150 AI · 150,000 chars | ₹33 / ₹68 |
| Yearly | ₹999 (≈ ₹83/month, 44% off) | same | same |

Break-even for ₹149 is ≈ 680 explanations a month (≈ 330 at 2027 prices), i.e. ≈ 22 (11) a day on
average; a typical learner uses 5–20. Razorpay fees (≈ 2% + GST) and hosting are extra. Set the
numbers with `PLAN_MONTHLY_AMOUNT_MINOR=14900`, `PLAN_YEARLY_AMOUNT_MINOR=99900`,
`QUOTA_PREMIUM_AI_REQUESTS=150`, `QUOTA_PREMIUM_TRANSLATE_CHARS=150000`, `QUOTA_FREE_AI_REQUESTS=20`.

## Enabling (operator checklist — about 15 minutes with a Razorpay account)
1. Create a Razorpay account (https://dashboard.razorpay.com) and complete KYC for live mode; test
   mode works immediately. Decide legal entity/taxes (docs/QUOTAS.md stays provisional until then).
2. Dashboard → **Account & Settings → API Keys** → generate **test** keys; put them in `backend/.env`
   as `RAZORPAY_KEY_ID=rzp_test_…` and `RAZORPAY_KEY_SECRET=…`.
3. Set the prices (`PLAN_*_AMOUNT_MINOR`) and run
   `cd backend && .venv/bin/python scripts/razorpay_setup.py --write` — it creates the Monthly and
   Yearly **Subscription plans** in your account from those prices (reusing them if they already
   exist) and writes `RAZORPAY_PLAN_ID_MONTHLY`, `RAZORPAY_PLAN_ID_YEARLY`, `BILLING_PROVIDER=razorpay`.
4. The backend must be reachable from Razorpay for webhooks, so it needs a public HTTPS URL
   (a deployed backend, or a tunnel such as `ngrok http 8000` during testing — localhost alone cannot
   receive webhooks, and without the webhook nobody ever becomes premium). Dashboard → **Webhooks**
   → add `https://<public backend>/v1/billing/webhook`, choose a secret, tick `payment.captured`
   and `payment_link.paid` (plus all `subscription.*` if using subscriptions); put the secret in
   `RAZORPAY_WEBHOOK_SECRET`.
5. Restart the backend. `/v1/plans` now reports `checkoutEnabled: true` and the Choose buttons work.
6. Test end to end with the test keys: Settings → Credits → Buy Starter → Razorpay's hosted page →
   pay with a Razorpay test card → the `payment.captured` webhook arrives → `GET /v1/billing/status`
   shows the new `credits.balance` (subscription model: `tier: premium` after `subscription.activated`). The redirect itself grants nothing. Record the evidence in PHASES.md, then
   switch to live keys. Until that is done the store listing must not advertise paid plans.

## Sponsorship slot (free tier)
`SPONSOR_SLOT_ENABLED=true` plus a non-empty `SPONSOR_SLOT_TITLE` **and** `SPONSOR_SLOT_URL` are
all required before the slot renders. It is a static, first-party link labelled "Sponsored"
(`rel="noopener sponsored"`); no advertising SDK is loaded, and no learner data (captions, notes,
answers, history, identity) is ever sent to a sponsor.
