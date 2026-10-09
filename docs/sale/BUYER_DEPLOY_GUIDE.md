# Tutorly — buyer deploy guide ("live in 30 minutes")

Target: a working cloud backend, a Chrome extension pointed at it, real AI explanations, and
Razorpay test-mode purchases that grant credits. All with **your own** accounts; nothing from the
seller's accounts is reused.

Time budget: Render 10 min · Gemini 3 min · extension build 5 min · Razorpay 10 min.
You need: a GitHub account, a Render account (free tier is enough to start), a Google AI Studio
key, a Razorpay account (test mode works without KYC), Node 20+, Python 3.12+, Docker optional.

> Free-tier facts you should know: a Render free web service sleeps after idle (first request
> takes ~30–60 s); Render's free Postgres expires after 30 days — upgrade or point
> `DATABASE_URL` at Supabase/Neon for anything beyond evaluation.

---

## 0. Get the code (2 min)

Accept the GitHub repository transfer (or unzip the archive and `git init`). Push it to a
**private** repo in your account. Do not commit `.env` — the `.gitignore` already excludes it.

## 1. Gemini key (3 min)

1. https://aistudio.google.com/apikey → Create API key (in a project with billing or free-tier
   quota — a prepaid project with zero balance produces `provider_billing` errors).
2. Keep it for step 2. Model id is `gemini-3.8-flash`; check https://ai.google.dev/gemini-api/docs/models
   before changing `GEMINI_MODEL`.

## 2. Backend on Render (10 min)

1. Render dashboard → **New → Web Service** → connect the GitHub repo (install the Render GitHub
   app for that repo when asked).
2. Settings: Runtime **Docker**, Docker context `./backend`, Dockerfile `./backend/Dockerfile`,
   health check path `/healthz`, region near your users.
3. **New → Postgres** (free for evaluation). Copy the *internal* connection string and convert it
   to the psycopg form: `postgresql+psycopg://USER:PASS@HOST/DB`.
4. Environment variables on the web service:

   | Key | Value |
   |---|---|
   | `APP_ENV` | `development` for now (`production` requires Supabase Auth and a fixed `CORS_ALLOWED_ORIGINS`) |
   | `PROVIDER_MODE` | `live` |
   | `GEMINI_API_KEY` | from step 1 |
   | `DATABASE_URL` | the `postgresql+psycopg://…` string |
   | `GUEST_TOKEN_SECRET` | `openssl rand -hex 32` |
   | `PORT` | `8000` |
   | `BILLING_MODEL` | `credits` |
   | `FREE_TRIAL_CREDITS` | `15` (your choice) |
   | `PLAN_CURRENCY` | `USD` (or `INR` until international payments are enabled on Razorpay) |
   | `CREDIT_PACKS_JSON` | copy from `backend/.env.example`, edit prices |
   | `QUOTA_GUEST_AI_REQUESTS` / `QUOTA_FREE_AI_REQUESTS` | daily abuse caps, e.g. `60` / `100` |
   | `BILLING_PROVIDER` | `none` until step 4 |

5. Deploy. Tables are created automatically on first start. Verify:

   ```bash
   curl https://<service>.onrender.com/healthz
   # {"status":"ok","providerMode":"live",...}
   curl -X POST https://<service>.onrender.com/v1/auth/guest   # → {"token": "..."}
   curl https://<service>.onrender.com/v1/plans                 # model: credits, packs, checkoutEnabled: false
   ```

## 3. Extension build (5 min)

```bash
cd extension
npm install
TUTORLY_BACKEND_ORIGIN=https://<service>.onrender.com \
TUTORLY_SUPABASE_URL= TUTORLY_SUPABASE_ANON_KEY= \
npm run build && npm run zip
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `extension/dist/chrome-mv3`.
Open a YouTube video with a transcript → click the Tutorly icon → **Open learning panel** →
Settings shows "Backend reachable" and **15 credits**. Open YouTube's "Show transcript", click
**Collect**, select a line, **Stuck here?** → a real explanation appears and the balance drops to 14.

The backend origin is baked in at build time and is the manifest's only non-YouTube host
permission, so rebuild whenever the backend URL changes.

## 4. Razorpay test mode (10 min)

1. https://dashboard.razorpay.com → switch to **Test mode** → Account & Settings → **API Keys →
   Generate Test Key**. Copy both values immediately (the secret is shown once).
2. Verify the pair and generate a webhook secret:

   ```bash
   cd backend && python3 -m venv .venv && . .venv/bin/activate && pip install -e ".[dev]"
   cp .env.example .env    # put RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in it
   python scripts/razorpay_setup.py
   #   key OK
   #   credits model: no subscription plans needed
   #   generated RAZORPAY_WEBHOOK_SECRET — …
   ```

3. On Render add `BILLING_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
   `RAZORPAY_WEBHOOK_SECRET` (the generated value). Redeploy. `GET /v1/plans` now says
   `checkoutEnabled: true`.
4. Razorpay dashboard → **Webhooks → Add new webhook**:
   URL `https://<service>.onrender.com/v1/billing/webhook`, **Secret** = the same
   `RAZORPAY_WEBHOOK_SECRET`, active events **`payment.captured`** and **`payment_link.paid`**.
5. End-to-end test: in the extension, Settings → Credits → **Buy Starter** → Razorpay's hosted
   page opens → pay with a card from Razorpay's test-card list
   (https://razorpay.com/docs/payments/payments/test-card-details/ — `4111 1111 1111 1111` for
   INR; use one of their *international* test cards for USD; any future expiry and CVV; the test
   bank page accepts any OTP). Within a few seconds the webhook fires; back in the
   panel the balance shows **+50**. Check on the server:

   ```bash
   curl -H "Authorization: Bearer <guest token>" https://<service>.onrender.com/v1/billing/status
   # credits.balance = 64 (14 + 50)
   ```

   Render → Logs should show `billing webhook … applied`. A second delivery of the same event is
   a no-op (`duplicate`), by design.
6. **USD**: Razorpay only accepts USD once *international payments* are activated on your
   merchant account (Dashboard → request activation; registered Indian business required). Until
   then set `PLAN_CURRENCY=INR` and amounts in paise.

## 5. Going to production (later, your timeline)

- Chrome Web Store: follow `docs/STORE_LISTING.md` and `RELEASE_CHECKLIST.md`; host
  `docs/PRIVACY.md` at a public URL; take real screenshots (`docs/sale/DEMO_SCRIPT.md`); replace
  the placeholder icons; do not mention paid packs until the live-key purchase test passed.
- `APP_ENV=production`: requires `SUPABASE_URL` (accounts) and
  `CORS_ALLOWED_ORIGINS=chrome-extension://<your extension id>`; fixture mode is refused.
- Switch Razorpay to **live** keys after KYC, register the live webhook with a new secret, repeat
  the purchase test with a real small amount, refund it.
- Rotate `GUEST_TOKEN_SECRET` and all keys you may have pasted anywhere during setup.
- Paid Render tier (no sleep) and a durable Postgres before you have users.
- Optional: Supabase project for accounts and cloud revision sync — apply
  `backend/migrations/0001_init.sql`, `0002_revision_plans.sql`, `0003_credits.sql`; build the
  extension with `TUTORLY_SUPABASE_URL` / `TUTORLY_SUPABASE_ANON_KEY`.

## 6. Verify the whole thing locally (optional, 5 min)

```bash
cd backend && . .venv/bin/activate && python -m pytest -q          # 97 passed
cd ../extension && npm run typecheck && npm test                     # 56 passed
PROVIDER_MODE=fixture QUOTA_GUEST_AI_REQUESTS=60 uvicorn app.main:app --port 8000 &  # from backend/
cd ../tools/e2e && npm install && node e2e.mjs                       # 26/26
cd ../.. && ./tools/secret_scan.sh
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `relation "usage_events" does not exist` | You deployed a commit older than `aaec926`; tables are created on start from that commit on. Redeploy latest. |
| `/v1/plans` → `checkoutEnabled:false` | One of `BILLING_PROVIDER`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` is missing on Render. |
| Razorpay 401 from `razorpay_setup.py` | Key id/secret mismatch — regenerate and paste **both**. |
| Payment made, no credits | Webhook URL or secret differs from Render's `RAZORPAY_WEBHOOK_SECRET`; check Razorpay → Webhooks → delivery log (400 = bad signature) and Render logs. Amount/currency must match the pack exactly. |
| `provider_billing` in the panel | Gemini key's project has no quota/credit. |
| Panel: "Backend unreachable" | Free Render service waking up (wait 60 s) or wrong `TUTORLY_BACKEND_ORIGIN` at build time. |
