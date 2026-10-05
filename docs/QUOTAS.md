# Usage limits (provisional)

> **Credits come first.** With the default `BILLING_MODEL=credits`, the real limit is the learner's
> prepaid credit balance (one-time free trial, then packs — see docs/BILLING.md). The daily
> quotas below remain as an abuse/cost cap on top of credits and are what applies to premium
> subscribers when the subscription model is used.

These are **development defaults**, chosen conservatively so a leaked API key or a runaway
client cannot run up a provider bill. They are not published commercial terms and must be
reviewed before any public launch.

| Tier | Translation characters / UTC day | AI requests (explain + practice + quiz) / UTC day | Who |
|---|---|---|---|
| guest | 3,000 | 5 | Anyone with a backend-issued guest token (no account) |
| free | 20,000 | 20 | Signed-in Supabase user |
| premium | 150,000 | 150 | Signed-in user with an active `entitlements` row (only written by a verified billing event or an operator) |

Configured via `QUOTA_*` in `backend/.env`.

## Units
* **Translation characters** — characters of *source* text sent to Google Cloud Translation
  (the unit Google bills). Cache hits cost 0.
* **AI requests** — one per `/v1/explain`, `/v1/practice` or `/v1/quiz` call that succeeds
  ("Simpler" / "More detailed" are separate explain calls; the extension caches each mode per passage). Gemini token counts
  (`usageMetadata.totalTokenCount`) are recorded per event in `usage_events.provider_tokens`
  for monitoring but are not (yet) a quota dimension.

## Enforcement rules (implemented in `backend/app/usage.py`, tested in `tests/test_learn.py`, `tests/test_quota_billing.py`)
1. Every request is authenticated; the quota subject is `user:<id>` or `guest:<id>` derived
   from the token. Nothing in the request body can change it (extra fields are rejected).
2. **Pre-flight**: if `used + requested > limit` the request is rejected with
   `429 quota_exceeded` and a `Retry-After` header before any provider call.
3. **Charge on success only**: a provider timeout/429/5xx/malformed response is never charged.
4. **Idempotent request ids**: the client sends a UUID `requestId`; the ledger has a unique
   `(subject, request_id)` constraint, so a retried request is served (translations from
   cache) without a second charge. Six concurrent identical retries → charged once (tested).
5. **Concurrency**: pre-flight is not globally serialised, so N simultaneous *distinct*
   requests can collectively overshoot the limit by at most N−1 requests' worth; the ledger
   remains exact and the next request is refused (tested). A `SELECT … FOR UPDATE` on a per-
   subject row can be added if tighter accounting is ever needed.
6. The extension shows the remaining allowance in the header context strip and **Settings → Usage**,
   and surfaces limit errors as "Daily limit reached. Revision and saved cards still work…" in place.
7. The e2e harness (`tools/e2e`) needs about 30 guest AI requests per run; start the backend with
   `QUOTA_GUEST_AI_REQUESTS=60` for local e2e runs (see docs/TESTING.md).

## Guest flow
`POST /v1/auth/guest` issues a signed, 7-day guest token. Guests can translate/explain within
the guest quota but cannot store notes or attempts server-side. Clearing extension storage
yields a new guest identity with a fresh quota — the guest quota is therefore a cost cap, not an
anti-abuse boundary; rate limiting at the reverse proxy is recommended for production.
