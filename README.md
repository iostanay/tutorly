# LearnAcross / Tutorly — YouTube Learning Buddy

Browser extension and FastAPI backend for learning from YouTube captions. The source
folder is named `learnacross`; the extension, packages and existing GitHub repository
currently use **Tutorly**.

[Architecture](ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Privacy](docs/PRIVACY.md) · [Release checklist](RELEASE_CHECKLIST.md)

> Name is provisional; no trademark/domain check has been done.

A premium learning companion for YouTube lessons. Stuck on a passage? Click **Stuck here?** and
get a short explanation in your learning language (default Bengali, 20 languages available) for
the current caption or the 15–30 s you selected, with the exact timestamp. Practise with one
question at a time; wrong answers become private revision cards linked to the video timestamp.
Save cards, and share a lesson card only when you choose to. The original video and audio are
never changed.

* `extension/` — Chrome Manifest V3 extension (WXT · React 19 · TypeScript · Tailwind 4)
* `backend/` — FastAPI service (Google Cloud Translation, Gemini, Supabase Auth/Postgres)
* `tools/` — Playwright end-to-end harness, live-page probe, secret scan
* `docs/` — PRIVACY, TESTING (support matrix), QUOTAS, BILLING, STORE_LISTING, SAFARI, sale/ (sale package)
* `ARCHITECTURE.md` · `PHASES.md` (status + evidence) · `RELEASE_CHECKLIST.md`

**Status:** development source, not a production release. Fixture mode lets you explore
the app without paid API credentials. Live AI, cloud accounts and billing require your
own services and configuration. Earlier verification results are recorded in
[PHASES.md](PHASES.md) and [docs/TESTING.md](docs/TESTING.md); they are historical
evidence, not a guarantee that every provider or language works today.

## Features

- Explain a selected caption passage in a learning language, with examples and timestamps.
- Translate captions, practise a question, and build quizzes from the selected material.
- Save notes and vocabulary; revisit mistakes as revision cards.
- Read explanations aloud with available system voices, and preview lesson cards before sharing.
- Use local guest storage, or configure Supabase sign-in and cloud storage.
- Build for Chrome or Safari; Safari opens the learning panel in a separate window.

## Requirements

Python 3.11+, Node.js and npm compatible with the extension dependencies, and
Chrome 116+ for the Chrome build. Safari packaging additionally requires macOS and
Xcode; see [the Safari guide](docs/SAFARI.md).

Clone this repository and open its folder before following the commands below:

```bash
git clone https://github.com/iostanay/tutorly.git
cd tutorly
```

## 1. Backend — local run

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"            # or: pip install -r requirements.lock.txt
cp -n .env.example .env            # preserve an existing local configuration
# For the no-key demo, keep PROVIDER_MODE=fixture in .env
uvicorn app.main:app --reload --port 8000
curl localhost:8000/healthz        # {"status":"ok","providerMode":"fixture",...}
python -m pytest -q
```

Fixture mode returns responses prefixed `[FIXTURE]`; the panel shows a yellow **FIXTURE** badge
and fixture responses are never substituted silently in production (`APP_ENV=production` refuses
fixture mode). To go live, set `PROVIDER_MODE=live` and `GEMINI_API_KEY` (plus
`GOOGLE_TRANSLATE_API_KEY` for Cloud Translation; without it translations go through Gemini and are
labelled `gemini-translate`) and run `PROVIDER_MODE=live python scripts/live_check.py`.

Credits and billing: every learner gets a one-time free trial (`FREE_TRIAL_CREDITS`), then buys
credit packs (`CREDIT_PACKS_JSON`, USD by default) through Razorpay Payment Links; credits are
granted only by the signed `payment.captured` webhook. Checkout stays disabled until
`BILLING_PROVIDER=razorpay` and the Razorpay keys/webhook secret exist (docs/BILLING.md). The older
monthly/yearly subscription model is still available with `BILLING_MODEL=subscription`.

For accounts and cloud notes: create a Supabase project, apply all SQL files in `backend/migrations/` in order:
`0001_init.sql`, `0002_revision_plans.sql`, then `0003_credits.sql`
(SQL editor or `psql`), create the `tutorly_api` role as described at the bottom of that
file, and set `SUPABASE_URL` and `DATABASE_URL` in `.env`.

Container: `docker compose up --build` (Dockerfile + compose in `backend/`; the image runs as a
non-root user and exposes `/healthz`). Note: `docker build` was not executed in the development
sandbox (no daemon); the lockfile install was verified in a clean virtualenv.

## 2. Extension — build and load

```bash
cd extension
npm ci                                        # also runs `wxt prepare`
TUTORLY_BACKEND_ORIGIN=http://localhost:8000 \
TUTORLY_SUPABASE_URL= TUTORLY_SUPABASE_ANON_KEY= \
npm run build                                 # → dist/chrome-mv3
npm run typecheck && npm test
npm run zip                                   # → dist/tutorly-extension-0.1.0-chrome.zip
```

**Safari (macOS):** `npm run build:safari` → `dist/safari-mv3`, then wrap with Xcode — double-click
`Build Safari.command` in the repo root or follow `docs/SAFARI.md`. Safari has no side panel, so the
same panel opens in its own window bound to the YouTube tab. See the Safari guide and release checklist for recorded packaging checks and remaining manual validation.

Load it in Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
choose `extension/dist/chrome-mv3`. Pin the icon; on a YouTube video click it → **Open
learning panel**.

The backend origin and Supabase values are baked in at build time (`wxt.config.ts`); the
manifest's only host permission is that backend origin. Leave the Supabase values empty to
build without accounts (guest mode only).

## 3. Using it

The side panel has five tabs: **Learn · Practice · Revision · Saved · Settings**. The header
strip always shows the video, transcript source and scope, the current timestamp, the learning
language and your remaining daily quota.

1. Open a YouTube video. In the video description click **…more → Show transcript** (YouTube's
   own panel). In the Tutorly panel click **Collect from transcript panel**.
   * No transcript button? The uploader disabled captions — use **Record live captions** (turn
     CC on in the player; only cues shown while recording are collected and the panel says
     "Partial"), or **Import SRT / VTT**, or **Paste text**. Pasted text is explained without
     timestamps — none are invented.
2. Click **Stuck here?**. It explains the current caption, or the lines you selected (click a
   cue; shift-click for a range; arrow keys to move), expanded to a 15–30 s window. The card
   shows the original passage, where it came from, the exact ⏱ timestamp (click to seek), the
   explanation in your learning language, one example, and **Simpler / More detailed**
   toggles. Extra examples and assumptions, when the model adds them, are kept in separate
   collapsible sections; the card is labelled *AI-generated* with the provider name.
   **🔊 Listen** reads the explanation aloud with the voice your operating system has for that
   language (free, offline, no quota); the video pauses first, code is skipped, and if no voice
   for the language is installed the card says so instead of using an English voice.
3. **Practise this** asks one question based only on that passage, with feedback in your
   language. A wrong answer becomes a private **revision card** linked to the timestamp.
   **Revision** lists due cards: retry (correct → mastered), mark mastered, reopen, delete.
   Cards live on this device as a guest, and are mirrored to your account when signed in.
4. **Save card** stores the passage, explanation and timestamp under **Saved** (with vocabulary
   and export). **Share lesson** opens a preview first; only the video link + timestamp, the
   passage, the explanation, one example and one question are included — never notes, answers,
   history or your identity. The copied link is a plain YouTube URL, not a hosted page.
5. **Settings**: learning language (20), interface language (English, বাংলা), theme (system /
   light / dark), what works in the chosen language, account, credits & packs, usage, server.
6. **Translate captions as I watch** (opt-in) translates 20-cue batches around the playhead
   and shows them under the original — no per-tick API calls.

## 4. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "Backend unreachable" in Settings | Start the backend; check `TUTORLY_BACKEND_ORIGIN` used at build time matches |
| "Tutorly is not running on this tab yet" | Reload the YouTube tab after installing/updating the extension |
| "Open YouTube's transcript panel first" | Expand the description and click **Show transcript**; we never click it for you |
| "This video does not seem to offer a transcript" | Captions are disabled for that video — use live captions / import / paste |
| Timestamps don't seek, panel says "An ad is playing" | Wait for the ad to end |
| `[FIXTURE …]` text everywhere | Backend is in fixture mode — set keys and `PROVIDER_MODE=live` |
| "Cloud sync is not configured in this build" | Build the extension with `TUTORLY_SUPABASE_URL/ANON_KEY` |
| "Your free credits are used up" | The one-time trial is spent — Settings → Credits → buy a pack (needs sign-in). Revision and saved cards keep working |
| "Daily limit reached" | Abuse cap on top of credits (docs/QUOTAS.md); resets at 00:00 UTC |
| "The AI provider reports a billing problem on the server" | The Gemini key's prepaid credits are depleted — top up at https://ai.studio/projects or use a key from a project with billing/free tier |
| "Explanations are not available for <language>" | That capability is switched off in `backend/app/languages.py`; nothing falls back to English silently |
| "No বাংলা voice is installed on this computer" | Listen uses system voices. macOS: System Settings → Accessibility → Spoken Content → System Voice → Manage Voices → add Bangla; Windows: Settings → Time & Language → Speech → Add voices |
| Urdu/Arabic text looks mirrored or mis-aligned | The explanation block is `dir="rtl"`; code stays LTR by design. Report the video + language |
| Bengali/Hindi/Japanese show boxes | Install a system font for the script (Windows: Nirmala UI ships by default; macOS: built in) |

## 5. Verification

See `docs/TESTING.md` (automated vs. real-browser vs. manual) and `PHASES.md` (per-phase
evidence and blockers). Run everything with:

```bash
cd extension && npm run typecheck && npm test && npm run build && npm run zip
cd ../backend && . .venv/bin/activate && python -m pytest -q
cd ../tools/e2e && npm install && node load.mjs && node e2e.mjs    # backend on :8000 (start it with QUOTA_GUEST_AI_REQUESTS=60)
cd ../.. && ./tools/secret_scan.sh
```

## Configuration and deployment

The complete backend settings template is [backend/.env.example](backend/.env.example).
Keep `.env`, provider keys, database passwords and payment secrets outside Git. The
`TUTORLY_*` extension variables are build-time configuration: rebuild after changing
them. Only the Supabase public anon key belongs in the extension; provider credentials
and Supabase service-role keys belong on the server.

For a live deployment, configure `PROVIDER_MODE=live`, a usable `GEMINI_API_KEY`,
Supabase authentication, PostgreSQL, a random `GUEST_TOKEN_SECRET` and explicit
`CORS_ALLOWED_ORIGINS`, then use `APP_ENV=production`. Google Cloud Translation is
optional; Gemini handles translation when its key is absent. Select a model available
to your account with `GEMINI_MODEL`; the checked-in default is configuration, not a
guarantee of current provider availability.

Billing defaults to disabled. Enable Razorpay only after configuring the merchant
credentials and signed webhook; see [billing](docs/BILLING.md). For deployment and
handover details, see [the deployment guide](docs/sale/BUYER_DEPLOY_GUIDE.md).

## Limitations

YouTube transcript and live-caption adapters depend on page markup and can break when
YouTube changes it. Some videos have no accessible captions; paste text or import
SRT/WebVTT instead. Live captions cover only cues observed while watching. AI output
may be incorrect, and voice/language availability depends on the configured services
and operating system. Store submission and production readiness require the manual
checks in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
