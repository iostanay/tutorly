# Testing & verification

Automated checks and real-browser checks are listed separately. "Verified" means it was run on
2026-10-05 with the result shown; "manual" means it still needs a human in Chrome.

## Automated (run these before every release)

| Suite | Command | Last result |
|---|---|---|
| Extension typecheck | `cd extension && npm run typecheck` | 0 errors |
| Extension unit tests (parsers, DOM adapters, messages, 20-language registry, i18n completeness, passage window, share privacy, quiz) | `cd extension && npm test` | 56 passed (9 files) |
| Extension build + ZIP | `cd extension && npm run build && npm run zip` | `dist/tutorly-extension-0.1.0-chrome.zip` (192 KB) |
| Backend tests (contracts, providers mocked with respx, auth, ownership, quotas, language registry/capabilities, explain modes, practice, revision cards, plans, Razorpay webhooks) | `cd backend && .venv/bin/python -m pytest -q` | 97 passed |
| End-to-end (real unpacked extension in headless Chromium 141 + fixture youtube.com + real backend in fixture mode) | `cd tools/e2e && node e2e.mjs` (backend on :8000 started with `QUOTA_GUEST_AI_REQUESTS=60`) | 26/26 |
| Extension loads unpacked + pages render | `cd tools/e2e && node load.mjs` | pass |
| Secret scan (dist, ZIP, source, tracked .env) | `./tools/secret_scan.sh` | clean |

### What the e2e harness covers (all against the real built extension, not mocks of the UI)
Context strip (title, source chips, Bengali default, quota) · Stuck here? with no source → honest
caption hint · transcript collection → 15–30 s window around the current caption with exact
timestamps · More detailed / Simpler with separated extras + assumptions · seek from the card ·
shift-click selection overrides the playhead · Listen (shimmed `speechSynthesis` with a Bangla voice: speaks the explanation with the Bangla voice, pauses the video, skips code; Stop; Tamil without a voice → honest message, no English fallback) · Save card → Saved tab, survives reload · Practise
this → one question → wrong answer creates a revision card (badge) → correct answer does not ·
Revision retry/mastered/reopen/delete, survives reload · Share dialog preview, copied text contains
only public fields, timestamped plain YouTube link, PNG download · quota 429, credits-exhausted 402 and provider-billing
503 messages · Urdu/Arabic RTL rendering and card invalidation on language change · Bengali
interface (complete key table) · Credits screen (one-time trial, USD packs from config in Latin digits, checkout
disabled, subscription cards hidden, no sponsor slot without content) · theme toggle · SPA navigation clears state ·
captionless video message · live-caption partial scope · bad SRT error, VTT import, pasted text
has **no timestamp** · 5,000-cue script renders < 5 s · offline banner disables Stuck here? ·
background opens a timestamped tab · zero page errors. Only `/v1/explain` is intercepted, and
only in the two error-message checks; everything else hits the real backend.

## Real-browser checks (built-in Chromium on the developer's Mac, live youtube.com)

Done with the real content-script logic injected into a live tab (`tools/probe/`), because
unpacked extensions cannot be installed into that browser by automation.

| Scenario | Video | Result |
|---|---|---|
| Transcript panel route (user opens "Show transcript") | `rfscVS0vtbw` (4h26m) | 2,056 timed cues collected |
| Seek to cue timestamp | same | player at 14:03, playing |
| Live caption recording with CC on | same | cues recorded with playback times, labelled partial |
| Pre-roll ad | same | ad detected; seek/time sync suppressed until it ends |
| Captionless video | `nqK3oJ682mQ` | "does not seem to offer a transcript" |
| SPA navigation between videos | Kotlin → Python | epoch bump, stale cues/live recording cleared |
| Direct `timedtext` fetch without attestation | `rfscVS0vtbw` | HTTP 200, empty body → route not used |

## Manual checks still required (not automatable here)

| # | Check | How |
|---|---|---|
| M1 | Side panel opens from the toolbar popup button and stays open across tab switches | Load unpacked (`chrome://extensions` → Developer mode → Load unpacked → `extension/dist/chrome-mv3`), open a YouTube video, click the icon → *Open learning panel* |
| M2 | Live translation/explanation with real keys | `backend/.env` with `PROVIDER_MODE=live` + keys; `python scripts/live_check.py`; then Translate/Explain in the panel; confirm no `[FIXTURE]` and that Settings shows "providers: live" |
| M3 | Sign up / sign in / sign out with Supabase | Build with `TUTORLY_SUPABASE_URL/ANON_KEY`; Settings → Create account → confirm email → Sign in; save a note; reload panel; sign out → Notes shows "On this device" only |
| M4 | Two-account isolation in the real database | Sign in as A, save note; sign in as B in another profile; B's Notes empty; `psql` as `tutorly_api` shows both rows; PostgREST with B's JWT returns only B's rows (RLS) |
| M5 | Expired session | Set Supabase JWT expiry to 1 minute, wait, click Translate → "Your session has expired" |
| M6 | Service-worker termination | `chrome://serviceworker-internals` → Stop the Tutorly worker → click a note timestamp → new tab opens at `&t=` |
| M7 | Fonts | Switch learning language to Bengali/Hindi/Japanese/Arabic on Windows and macOS; glyphs render (system fonts), RTL lays out right-to-left |
| M8 | Chrome Web Store screenshots | Take from a real session after M2 |
| M9 | Live language verification (20 languages) | `PROVIDER_MODE=live`, run `python scripts/live_check.py` once per language; set `verified_live=True` in `backend/app/languages.py` only for languages whose translate + explain + practice calls returned non-fixture, correctly scripted output. Until then the Settings card says "Enabled, not yet verified with live providers". |
| M11 | Listen with a real system voice | macOS with a Bangla voice installed: Stuck here? → 🔊 Listen → video pauses, Bengali is spoken, code is not read; Stop halts it. Headless Chromium ships no voices, so e2e uses a shim |
| M10 | Razorpay test-mode checkout | Follow docs/BILLING.md with test keys; confirm entitlement appears only after the signed webhook, not after the redirect |

## Support matrix (honest)

| Area | Supported | Not supported / unknown |
|---|---|---|
| Browser | Chrome / Chromium ≥ 116 (desktop), Manifest V3, Side Panel API | Firefox, Safari, Android Chrome (no side panel / no extensions) |
| YouTube pages | `www.youtube.com/watch`, `m.youtube.com/watch` (content script runs; m.youtube DOM untested), shorts/live/embed ids are parsed but their transcript DOM is untested | youtube.com/embed inside other sites (content script does not match other origins), YouTube Music, YouTube Kids, TV UI |
| Transcript source | Videos where YouTube shows a transcript panel (uploader captions or auto-generated); live caption overlay while playing; SRT/VTT/plain-text import | Videos with captions disabled, DRM/paywalled/members-only content, private videos, YouTube's own translated caption tracks (the panel shows one track at a time — the user picks it in YouTube) |
| Languages | 20 learning languages enabled (en, bn, hi, ur, ta, te, mr, gu, kn, ml, pa, es, pt, fr, de, ar, ja, ko, zh-CN, id); interface in English and Bengali; RTL for ar/ur | None of the 20 is marked *verified live* yet (M9); any other code → explicit `unsupported_language` error, never a silent English fallback |
| Accounts | Email + password via Supabase | Social login, SSO |
| Billing | Plans screen, Razorpay adapter + signed webhooks (tests only) | Live checkout (disabled until configured; no merchant account) |
| Offline | Saved cards/notes/vocab, revision queue; UI shows an offline banner and disables Stuck here? | Any translation/explanation/practice |
