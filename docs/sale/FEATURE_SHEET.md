# Tutorly — feature sheet (buyer due-diligence)

Every line here maps to code and to a test or recorded check. Status legend:
**Verified live** = run against real APIs/real Chrome · **Verified (fixture/e2e)** = run against
the real build with labelled fake providers · **Built** = implemented and unit-tested, not yet
exercised end-to-end.

## 1. Learner-facing features

| Feature | How it works | Where | Status |
|---|---|---|---|
| Transcript collection | Reads YouTube's own "Show transcript" panel (opened by the user), live caption overlay, SRT/VTT import, or pasted text; provenance and scope (full/partial/none) are always labelled | `extension/src/entrypoints/youtube.content.ts`, `src/lib/captions/` | Verified live (real youtube.com page, 2,056 cues) |
| Passage selection | Click a cue, shift-click a range, arrow keys; expanded to a 15–30 s window | `src/lib/passage.ts` | Verified (e2e) |
| **Stuck here?** card | Explanation in the learning language + original passage + exact timestamp (click to seek) + one example + Simpler / More detailed; extra examples and model assumptions in separate collapsible sections; labelled "AI-generated · <provider>" | `src/ui/components/StuckCard.tsx`, `hooks/useLearningCard.ts`, `backend/app/routers/learn.py` | Verified live (Gemini, Bengali) |
| Practice | One question per passage, feedback in the learning language, 1-credit cost | `PracticeTab.tsx`, `backend/app/ai.py` | Verified live |
| Revision cards | Wrong answers become cards linked to video + timestamp; due queue; retry → mastered; reopen; delete; local storage for guests, owner-scoped cloud mirror for signed-in users | `RevisionTab.tsx`, `hooks/useRevision.ts`, `backend/app/routers/revision.py` | Verified (e2e) + 8 backend tests |
| Saved cards & vocabulary | Save passage + explanation + timestamp; vocabulary list; export | `SavedTab`, `routers/notes.py` | Verified (e2e) |
| Share lesson | Preview first; shares only video link + timestamp, passage, explanation, one example, one question — never notes, answers, history or identity; the link is a plain YouTube URL | `src/lib/share.ts` | Verified (e2e, clipboard shim) |
| **Listen** (read aloud) | Browser `speechSynthesis` with the OS voice for the language; pauses the video first; skips code blocks; says plainly when no voice is installed; **no API cost** | `src/lib/speech.ts`, `SpeakButton.tsx` | Verified live (macOS Bangla voice) |
| Translate captions as I watch | Opt-in; translates 20-cue batches around the playhead; shows under the original | `src/lib/api.ts`, `routers/learn.py` | Verified (fixture) |
| 20 learning languages | en, bn, hi, ur, ta, te, mr, gu, kn, ml, pa, es, pt, fr, de, ar, ja, ko, zh-Hans, id — native names, RTL for ar/ur, per-capability flags; **no silent English fallback** | `backend/app/languages.py`, `src/lib/languages.ts` | Built; en + bn verified live |
| Interface languages | English, Bengali (complete key tables, tested for parity) | `src/lib/i18n.ts`, `tests/i18n.test.ts` | Verified (unit) |
| Theme | System / light / dark; indigo-teal design tokens; reduced-motion aware; 360 px wide side panel | `src/ui/styles.css` | Verified (e2e at 360 px) |
| Guest mode | Works without an account; signed guest token; identity survives token renewal so credits are not lost | `backend/app/auth.py`, `routers/meta.py` | Verified live |
| Accounts & cloud sync | Supabase Auth (JWKS-verified JWTs); revision cards mirrored per owner | `backend/app/auth.py`, `migrations/0001_init.sql` | Built (needs a Supabase project) |

## 2. Monetisation

| Feature | Detail | Status |
|---|---|---|
| One-time free trial | `FREE_TRIAL_CREDITS` (default 15) granted once per account/guest; no daily reset; ledger-recorded | Verified live |
| Credit costs | 1 credit per explain / practice / quiz; 1 per `TRANSLATE_CHARS_PER_CREDIT` chars (default 1,000), rounded up; retries of the same request id are free | 8 tests (`tests/test_credits.py`) |
| Exhaustion | `402 credits_exhausted {balance, needed}` **before** any provider call; panel says "buy a credit pack"; saved cards / revision keep working | Tested |
| Packs | From `CREDIT_PACKS_JSON` only (defaults Starter 50 / $1.99 · Plus 200 / $4.99 · Pro 600 / $9.99, USD); invalid entries dropped | Tested |
| Checkout | `POST /v1/billing/checkout {pack}` → Razorpay **Payment Link** with `notes {owner_id, pack_id, credits, kind}` and `reference_id`; guests may buy | **Verified live** (real test-mode Payment Link created: "Starter pack — 50 credits", USD 1.99) |
| Webhook | `payment.captured` / `payment_link.paid`, HMAC-SHA256 verified, grants once per payment id, checks amount and currency, ignores foreign/underpaid/uncaptured events | Tested (signed payloads); end-to-end paid test purchase **pending** (webhook registration is the last step — see deploy guide) |
| Daily abuse caps | Separate per-tier daily quotas on top of credits (`QUOTA_*`) | Tested |
| Subscription model | Monthly/yearly plans, Razorpay Subscriptions adapter, entitlements table, lifecycle mapping, cancel-at-cycle-end — behind `BILLING_MODEL=subscription` | Tested (signed payloads), no live run |
| Sponsor slot | Optional first-party "Sponsored" link for free users; no ad SDK; nothing about the learner is sent anywhere | Tested |
| Unit economics | Gemini Flash (official pricing 2026-10-05): $0.75 in / $3.75 out per 1M tokens until 31 Dec 2026, doubling 1 Jan 2027 → ≈ $0.003 per credit now, ≈ $0.005 in 2027. Starter pack: $1.99 revenue vs ≈ $0.15 provider cost | Documented in `docs/BILLING.md` |

## 3. Engineering quality

| Item | Evidence |
|---|---|
| Size | ≈ 8,700 lines of TypeScript/TSX/Python source (excluding tests) |
| Backend tests | 97 (`cd backend && python -m pytest -q`) |
| Extension unit tests | 56 (`cd extension && npm test`) |
| End-to-end | 26/26 checks — real built extension loaded unpacked in headless Chromium 141 (Playwright), fixture youtube.com page, real backend in fixture mode (`tools/e2e/e2e.mjs`) |
| Live checks | `backend/scripts/live_check.py`; Gemini explanation in Bengali from the cloud backend recorded on 2026-10-05 |
| Fixture mode | Whole product runs with **zero API keys**; fixture output is labelled `[FIXTURE]` and refused in production |
| Security posture | Secrets only server-side; extension has no remote code; host permissions = youtube.com + backend origin; CORS restricted to the extension origin in production; guest tokens HMAC-signed; webhook signatures verified with constant-time compare; `tools/secret_scan.sh` |
| Reliability | Request ids → idempotent charging; response cache; provider timeouts/retries; structured error envelope with codes; error states in the UI for offline / unreachable / quota / credits / provider-billing |
| Deploy | Dockerfile (non-root, `/healthz`), `docker-compose.yml`, Render-ready (Docker runtime); tables auto-created on start; SQL migrations for Postgres/Supabase |
| Docs | `README.md`, `ARCHITECTURE.md`, `PHASES.md` (per-phase evidence), `RELEASE_CHECKLIST.md`, `docs/BILLING.md`, `docs/QUOTAS.md`, `docs/PRIVACY.md`, `docs/TESTING.md`, `docs/STORE_LISTING.md` |
| Mac helper scripts | `Start Tutorly.command`, `Setup Razorpay.command`, `Test Razorpay.command`, `Push to GitHub.command` |

## 4. Known gaps (disclose these)

1. Not on the Chrome Web Store; zero users; no revenue history.
2. 18 of 20 languages not yet checked against the live model (table is complete; flags per capability exist).
3. Paid test purchase through the webhook not yet completed end-to-end (keys, Payment Link creation and webhook code are verified; the Razorpay dashboard webhook registration is the remaining click).
4. Supabase accounts/cloud sync built but not run against a real project.
5. Placeholder icons; no store screenshots taken yet (only development captures).
6. USD on Razorpay needs international payments enabled on the merchant account; INR works immediately.
7. Name not trademark-checked.
