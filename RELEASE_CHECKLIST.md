# Release checklist

Status legend: ☑ done · ☐ to do · ⛔ blocked (needs external input)

## Build & tests
- ☑ `cd extension && npm run typecheck && npm test` (56 tests)
- ☑ `cd extension && npm run build && npm run zip` → `dist/tutorly-extension-0.1.0-chrome.zip`
- ☑ `cd backend && python -m pytest -q` (97 tests)
- ☑ `cd tools/e2e && node load.mjs && node e2e.mjs` (26/26; start the backend with `QUOTA_GUEST_AI_REQUESTS=60`)
- ☑ `./tools/secret_scan.sh` clean; ZIP contains only bundled code, icons, locales
- ☐ `docker compose build` on a machine with Docker (not run in the dev sandbox)

## Credentials & services (external)
- ⛔ Google Cloud project with Cloud Translation API enabled; API key restricted to that API → `GOOGLE_TRANSLATE_API_KEY`
- ⛔ Gemini API key → `GEMINI_API_KEY`; confirm `GEMINI_MODEL` against https://ai.google.dev/gemini-api/docs/models
- ⛔ Run `PROVIDER_MODE=live python backend/scripts/live_check.py`; paste output into PHASES.md (Phases 3 & 5)
- ⛔ Supabase project: apply `backend/migrations/0001_init.sql` and `0002_revision_plans.sql`, create `tutorly_api` role, enable email confirmations, set `SUPABASE_URL`, `DATABASE_URL`
- ⛔ Build the extension with `TUTORLY_BACKEND_ORIGIN=https://<prod backend>` and the Supabase URL/anon key; set backend `CORS_ALLOWED_ORIGINS=chrome-extension://<final extension id>` and `APP_ENV=production`, `GUEST_TOKEN_SECRET=$(openssl rand -hex 32)`
- ⛔ Manual checks M1–M11 in docs/TESTING.md recorded with results (M9 = per-language live verification before any language is advertised)

## Deployment (requires authorization — nothing has been deployed)
- ☐ Host the backend (any container host) behind HTTPS with a reverse-proxy rate limit (e.g. 60 req/min/IP) — guest quotas are a cost cap, not abuse protection
- ☐ Point `BACKEND_ORIGIN` at it, rebuild + re-zip, re-run secret scan
- ☐ Privacy policy URL: the backend serves it at `https://<backend>/privacy` (source `backend/app/legal/privacy.md`); add a support/contact email

## Store submission (requires authorization — not submitted)
- ☐ Final icon + real screenshots (docs/STORE_LISTING.md)
- ☐ Developer Dashboard privacy practices filled as in docs/STORE_LISTING.md
- ☐ Trademark/name check for "Tutorly"

## Billing (built, disabled)
- ⛔ Decisions in docs/BILLING.md; no Razorpay merchant account exists; `BILLING_PROVIDER=none`, checkout stays off, no prices shown until `PLAN_*_AMOUNT_MINOR` are set
- ⛔ Razorpay test-mode run (subscription → signed webhook → entitlement) recorded in PHASES.md before live keys
- ☐ Sponsorship slot stays hidden until `SPONSOR_SLOT_TITLE` + `SPONSOR_SLOT_URL` hold real first-party content

## Known limitations to state in the listing
- Requires the video to offer a transcript/captions (or imported text); YouTube DOM changes can break collection (selectors in `extension/src/lib/captions/selectors.ts`)
- Interface in English and Bengali; 20 learning languages enabled but none verified live yet — list only verified ones
- AI explanations can be wrong; the source passage is always displayed
