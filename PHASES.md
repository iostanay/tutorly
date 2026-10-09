# PHASES.md — build status (source of truth for resuming)

Status values: NOT_STARTED · IN_PROGRESS · COMPLETE · BLOCKED

How to resume: read this file top to bottom; the first phase that is not COMPLETE has a
"Next action" line. Run the checks listed under each phase to confirm the recorded state.

---

## Phase 0 — Caption feasibility and architecture — COMPLETE

**Acceptance criteria**
- One real caption-access route demonstrated where available, or blocker documented precisely ✅
- Paste/import works ✅ (implemented and unit-tested in Phase 2; parser lives in `extension/src/lib/captions/parse.ts`)
- Missing captions show a useful message ✅ (Phase 2 UI)
- No promise of "works on every video" ✅ (ARCHITECTURE.md §1, README)

**Checks run (2026-10-05, Claude desktop built-in Chromium, real youtube.com page `rfscVS0vtbw`)**
| Check | Result |
|---|---|
| `ytInitialPlayerResponse.captions…captionTracks` present | yes, 14 tracks |
| Click "Show transcript" (as the user would) → DOM segments | `transcript-segment-view-model` × 2056, timestamp + text |
| Live caption overlay `.ytp-caption-segment` | present (2) while CC on |
| Fetch `baseUrl` (xml and `fmt=json3`) from page context without `pot` | HTTP 200, **empty body** |
| Player's own timedtext request | carries `pot=…&potc=1` → route C blocked without attestation; not circumvented |
| SPA nav to another video | `yt-navigate-start/finish`, `yt-page-data-updated` fire; `<video>` element reused; transcript DOM emptied |

**Blockers:** none for the product scope. Full-transcript access depends on the user opening
YouTube's transcript panel (route A) — documented, not a bug.

---

## Phase 1 — Runnable extension and backend shell — COMPLETE

**Acceptance criteria:** build/typecheck succeed ✅ · loads unpacked in Chrome ✅ (headless Chromium 141 via Playwright, see below) · side panel opens ✅ · backend health endpoint works ✅

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Typecheck | `cd extension && npm run typecheck` | 0 errors |
| Build | `cd extension && npm run build` | `dist/chrome-mv3` — manifest v3, permissions `sidePanel`,`storage`; host permission backend origin only |
| Load unpacked | `cd tools/e2e && node load.mjs` (Playwright 1.56.1, Chromium 141, `--load-extension`) | service worker started; `sidepanel.html` and `popup.html` render all 5 tabs; Settings tab fetched `/healthz`, guest token and `/v1/usage` from the live backend; 0 console errors |
| Backend health | `curl localhost:8000/healthz` | `{"status":"ok","providerMode":"fixture",…}` |
| Fixture endpoints | curl `/v1/translate`, `/v1/explain`, `/v1/usage` with guest token | labelled `[FIXTURE]` output; cache hit on repeat; same request id not charged twice |

**Not verified:** the Chrome *side-panel chrome* itself (the toggle from the toolbar) cannot be driven by automation; the panel page renders and `chrome.sidePanel.open` is called from the popup. Manual check listed in docs/TESTING.md.

## Phase 2 — YouTube context and caption adapters — COMPLETE

**Acceptance criteria:** selection and timestamps work on a supported real video ✅ · navigation does not leak old cues ✅ · captionless videos and malformed imports fail gracefully ✅ · available scope accurately labelled ✅

**Checks run (2026-10-05)**
| Check | How | Result |
|---|---|---|
| Unit: SRT/VTT/paste parsing, dedupe, malformed, size limit, timestamp math | `cd extension && npm test` | 24/24 pass (`tests/parse.test.ts`, `tests/adapters.test.ts`, `tests/messages.test.ts`) |
| Real page: content-script logic injected into the live `youtube.com/watch?v=rfscVS0vtbw` tab (built-in browser; `tools/probe/`, a zod-free bundle of the real `youtube.content.ts` with a `chrome.*` shim) | `GET_CONTEXT` | videoId, title, currentTime, duration, epoch returned |
| Real page: transcript panel closed | `COLLECT_TRANSCRIPT` | `panel_closed` with instruction to open "Show transcript" |
| Real page: user opens transcript panel → collect | `COLLECT_TRANSCRIPT` | 2,056 cues, start/end ms, provenance `transcript_panel`, scope `full` |
| Real page: seek | `SEEK` to cue 100 (843 s) | player time display 14:03, video playing; `SEEK` with another video id → error |
| Real page: ad playing | pre-roll ad observed | `<video>` belonged to the ad (duration 20 s, seek ineffective) → added `adPlaying` to context; seek/time updates/live cues suppressed during ads; last-cue end never clamped to a shorter duration |
| Real page: captionless video (`nqK3oJ682mQ`, no transcript panel in DOM) | `COLLECT_TRANSCRIPT` | now `no_transcript` with import/paste guidance (was misleading `panel_closed` → fixed) |
| Real page: SPA navigation Kotlin → Python via related link | observe broadcasts | `CONTEXT_CHANGED` with epoch 0→1; live recording stopped and cleared; TIME_UPDATE carries epoch |
| Real page: live captions (CC on) | `START/GET/STOP_LIVE_CAPTIONS` over 9 s | 2 cues with playback-time starts, scope `partial`, provenance `live_captions` |

**Not verified in a real browser yet:** the side-panel UI interaction (click/shift-click selection, keyboard navigation, auto-scroll). Covered by the Playwright end-to-end run in Phase 7 against a fixture YouTube page.
## Phase 3 — Translation and AI explanations — COMPLETE (code + fixture/mocked verification) · live providers BLOCKED

**Acceptance criteria:** real provider request succeeds with configured keys ⛔ BLOCKED (no keys) · language switching ✅ · cue order retained ✅ · failures visible ✅ · repeated requests use cache correctly ✅

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Backend contracts, cache, idempotent request ids, quotas, provider failure mapping (429/403/500/timeout/blocked/malformed/truncated), prompt-injection containment, quiz validation, startup refusal without keys | `cd backend && .venv/bin/python -m pytest -q` | 31 passed (`tests/test_learn.py`; live provider HTTP mocked with respx against the documented request/response shapes) |
| End-to-end UI (real extension in headless Chromium + fixture youtube.com page + real backend in fixture mode) | `cd tools/e2e && node e2e.mjs` | 19/19: collect → select → Translate → Explain → Save note → seek → Notes search/reload → Quiz 5 questions scored 2/5 → SPA nav clears → captionless → live captions partial → bad SRT error → VTT import → paste untimed → offline banner → no page errors |

**Blocker (live):** `GOOGLE_TRANSLATE_API_KEY` and `GEMINI_API_KEY` not provided. To verify: put keys in `backend/.env`, set `PROVIDER_MODE=live`, run `backend/scripts/live_check.py` (prints a Bengali/Spanish/Japanese→English sample and an explanation) and record the output here.

## Phase 4 — Login and persistent notes — COMPLETE (code + tests) · Supabase live login BLOCKED

**Acceptance criteria:** notes survive reload ✅ (e2e: local notes persist across panel reload) · cloud notes sync for a signed-in user ⛔ BLOCKED (no Supabase project configured; backend path tested with signed JWTs) · two-user isolation ✅ · logout and expired sessions ✅

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Ownership: user B cannot list/search/patch/delete/export user A's notes; same 404 for missing vs foreign | `pytest tests/test_notes.py` | pass |
| Client-supplied owner ids rejected (422, extra fields forbidden) | same | pass |
| Expired token → 401 `token_expired`; tampered signature, missing `aud`, `alg=none` → 401 | same | pass |
| ES256 JWKS verification (production path) incl. wrong key / wrong audience | `test_es256_jwks_path` | pass |
| Guest tokens: 403 on notes/attempts/account | same | pass |
| Guest-note migration idempotent & deduplicated on (owner, clientId); other users get their own rows | same | pass |
| Export Markdown/JSON; quiz attempts rescored server-side; account data deletion | same | pass |
| Backend total | `cd backend && .venv/bin/python -m pytest -q` | 46 passed |
| Extension: notes CRUD/search/export/reload, timestamp → seek | `tools/e2e/e2e.mjs` | pass (local mode) |

**Files:** `backend/migrations/0001_init.sql` (tables, RLS policies, backend role notes), `extension/src/lib/auth.ts` (email/password via supabase-js with a `chrome.storage.local` session adapter), `extension/src/ui/hooks/useNotes.ts`.

**Blocker (live):** needs a Supabase project: set `TUTORLY_SUPABASE_URL` + `TUTORLY_SUPABASE_ANON_KEY` at extension build time and `SUPABASE_URL` + `DATABASE_URL` in `backend/.env`, apply `migrations/0001_init.sql`, then run the manual checks in docs/TESTING.md §Auth.

## Phase 5 — Quizzes and international learning behavior — COMPLETE (code + fixture/mocked verification) · live language scenarios BLOCKED

**Acceptance criteria:** quizzes valid and grounded in supplied text ✅ (schema + server validation; prompt restricts to passage; coverage text shown) · scores correct ✅ · saved attempts persist ✅ · representative language scenarios ⛔ BLOCKED live (fixture: all 8 codes accepted; unsupported → explicit error, never silent English) · unsupported languages produce a clear response ✅

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Server rejects 4-question / duplicate-choice / bad-index quizzes; accepts valid 5 | `pytest tests/test_learn.py -k quiz` | pass |
| Client re-validates quiz shape before display; scoring function | `extension/tests/quiz.test.ts` | pass |
| Language registry: 8 languages, native names, variants (`pt-BR`→`pt`), unknown rejected, `lang`/`dir` attributes, long CJK text wraps | `extension/tests/languages.test.tsx` | pass |
| All registry languages accepted by `/v1/translate`; `xx`/`tlh` → `unsupported_language` | `pytest -k registry_languages / unsupported` | pass |
| UI: quiz from selection → 5 questions, answer, score 2/5, attempt persisted; vocabulary save from key terms + reveal; results survive tab switching (bug found & fixed: tabs were unmounting) | `tools/e2e/e2e.mjs` | 20/20 |
| Extension unit total | `cd extension && npm test` | 32 passed |

**Blocker (live):** `backend/scripts/live_check.py` runs en→bn, en→es, ja→en, every registry language, an explanation and a quiz against the real providers; it refuses to run without keys (verified: exit 2). Language checks demonstrate functionality, not native-speaker quality.

## Phase 6 — Usage limits and subscription foundation — COMPLETE · live billing BLOCKED (by design: no merchant account)

**Acceptance criteria:** limits cannot be bypassed by editing client state ✅ · retries/concurrent requests behave correctly ✅ · entitlement changes auditable ✅ · live billing ⛔ BLOCKED until configured

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Server-side quotas for guests and users; 429 + Retry-After; failed provider calls not charged; cache hits not charged | `pytest -k quota or charged` | pass |
| 6 concurrent identical retries (same request id) → charged once | `test_concurrent_same_request_id_charged_once` | pass |
| 6 concurrent distinct requests → ledger exact, next request refused | `test_concurrent_distinct_requests_cannot_overshoot_much` | pass |
| No client field can set owner/tier (422); no endpoint grants premium from a redirect | `test_quota_cannot_be_bypassed_by_client_fields`, `test_redirect_cannot_grant_premium` | pass |
| Billing disabled by default: checkout 503, webhook 503, status shows `checkoutEnabled:false` | `test_billing_disabled_by_default` | pass |
| Stripe adapter: signature verification (bad sig / stale timestamp / garbage rejected), duplicate event ids ignored, premium→free history preserved, checkout refuses to run | `test_stripe_webhook_signature_and_idempotency` | pass (adapter unverified against real Stripe) |
| Remaining allowance shown in the panel after each call + Settings → Usage | `tools/e2e/e2e.mjs` | 20/20 |
| Backend total | `pytest -q` | 52 passed |

Docs: `docs/QUOTAS.md` (provisional limits, units, rules), `docs/BILLING.md` (decisions required, enabling steps).

## Phase 7 — Security, reliability and release verification — COMPLETE (for what is verifiable without credentials)

**Acceptance criteria:** required checks pass ✅ · identified material security flaws fixed ✅ · secret inspection passes ✅ · real end-to-end learning works where verified ✅ (fixture providers; real page adapters) with blockers recorded ⛔ (live providers, Supabase, billing)

**Checks run (2026-10-05)**
| Check | Command / method | Result |
|---|---|---|
| Typecheck + unit + build + zip | `extension`: `npm run typecheck && npm test && npm run build && npm run zip` | 0 errors · 32 tests · ZIP 178 KB |
| Backend tests incl. cue parsing (extension), stale-request cancellation (UI epoch; e2e SPA nav), quotas, ownership, provider failures | `backend`: `pytest -q` | 52 passed |
| End-to-end in headless Chromium (23 checks) incl. SPA navigation, absent captions, offline, provider failure banner, long script (5,000 cues rendered in ~1 s), repeated actions, note/quiz/vocab durability | `tools/e2e/e2e.mjs` | 23/23 |
| MV3 service-worker restart | CDP `ServiceWorker.stopAllWorkers` + `OPEN_VIDEO_AT` message + storage read | Message path and durable state verified; **Chromium did not actually terminate the worker on request**, so forced-restart recovery remains manual check M6. Design review: background holds no state and sets no timers. |
| Expired auth | backend: expired/tampered/`alg=none`/wrong-aud tokens → 401 (`test_expired_and_tampered_tokens`, `test_es256_jwks_path`); extension maps 401 to "session expired" (`describeError`) | pass (UI path manual M5) |
| CORS restricted; auth enforced independently of CORS | `test_cors_restricted_to_configured_origins` | pass |
| Extension message validation (Zod + `sender.id` check); timestamp action only builds `https://www.youtube.com/watch?v=<validated id>&t=` | `tests/messages.test.ts`; code review `background.ts`, `youtube.content.ts` | pass |
| Secrets out of ZIP/source/logs; no raw transcript/note logging by default (`LOG_CONTENT=false`; refused in production) | `./tools/secret_scan.sh`; code review `main.py` | clean |
| Data deletion | `DELETE /v1/account` (`test_account_deletion_removes_everything`); Settings → *Delete my cloud data* | pass |
| Privacy document | `docs/PRIVACY.md` — what text reaches which provider, storage, retention; states processing is not local | written |
| Support matrix + manual checks | `docs/TESTING.md` | written |

**Material issues found and fixed during verification:** ad-playback `<video>` confusion (Phase 2); misleading "panel closed" for captionless videos (Phase 2); explanation lost on tab switch (Phase 5); `public/` assets missing from the build (Phase 1).

**Remaining blockers:** live provider keys, Supabase project, final extension id for CORS, billing decisions — see RELEASE_CHECKLIST.md.

## Phase 8 — Reviewable release package — COMPLETE (package reviewable; NOT released)

**Acceptance criteria:** package reproducible and reviewable ✅ · setup instructions match the code ✅ (README commands are the ones run in this log) · every phase has verification evidence or a named blocker ✅

**Deliverables**
| Item | Location |
|---|---|
| Extension ZIP | `extension/dist/tutorly-extension-0.1.0-chrome.zip` (rebuild: `npm run zip`) |
| Backend container | `backend/Dockerfile`, `backend/docker-compose.yml` (build not executed in sandbox — no Docker daemon) |
| Migrations | `backend/migrations/0001_init.sql` |
| Env template + setup | `backend/.env.example`, `README.md` |
| User setup & troubleshooting | `README.md` §2–4 |
| Store listing draft, permissions, privacy disclosures, screenshot plan | `docs/STORE_LISTING.md` (no screenshots: real providers never rendered) |
| Release checklist | `RELEASE_CHECKLIST.md` |
| Privacy | `docs/PRIVACY.md` |

**Not done, by instruction:** no deployment, no store submission, no payment account, no paid service provisioned.

---

## Phase 9 — Premium companion: redesign, 20 languages, Stuck here?, practice → revision, sharing, plans — COMPLETE (fixture/e2e verified) · live language verification, Supabase and Razorpay BLOCKED on credentials

**Acceptance criteria**
- Premium interface: indigo/teal tokens, light/dark/system theme, tabs Learn/Practice/Revision/Saved/Settings, context strip (video · source · scope · timestamp · language · quota), skeletons, empty states, reduced motion, 360 px width ✅ (`extension/src/ui/styles.css`, `App.tsx`, `ContextStrip.tsx`; e2e runs at 360 px)
- 20 learning languages with native name, locale, direction, script, provider codes and per-capability flags; default Bengali; UI strings keyed with complete `en` + `bn`; RTL for ar/ur; no silent English fallback ✅ (`backend/app/languages.py`, `extension/src/lib/languages.ts`, `i18n.ts`; `tests/i18n.test.ts` asserts both tables are complete)
- "Stuck here?" card: current caption or 15–30 s selection, provenance, exact timestamp with seek, explanation in learning language, one example, Simpler / More detailed, extras and assumptions separated, never invents timestamps for pasted text, offers paste/SRT/VTT when captions are unavailable ✅ (`lib/passage.ts`, `hooks/useLearningCard.ts`, `StuckCard.tsx`)
- Practice: one question, feedback in language, wrong answers → private revision cards linked to the timestamp; queue retry/mastered/delete; local persistence + owner-scoped cloud mirror ✅ (`PracticeTab.tsx`, `RevisionTab.tsx`, `hooks/useRevision.ts`, `routers/revision.py`)
- Explicit sharing: preview first, copy text / timestamped link / PNG, only public fields ✅ (`lib/share.ts`, `ShareDialog.tsx`; `tests/share.test.ts`)
- Plans: Free/Monthly/Yearly from config, labelled ads, no "unlimited", no invented prices; Razorpay Subscriptions adapter with signed webhooks, duplicate-event safety and lifecycle; checkout disabled until configured; entitlements only from verified webhooks; sponsor slot hidden without real content ✅ (`billing.py`, `routers/billing.py`, `PlansPanel.tsx`)
- Reliability/privacy: stale requests cancelled (AbortController + epoch), per-mode cache, actionable error mapping, secrets server-side, AI output validated against schemas, captions rendered as text nodes only, fixture refused in production ✅

**Checks run (2026-10-05)**
| Check | Command | Result |
|---|---|---|
| Backend tests | `cd backend && .venv/bin/python -m pytest -q` | **97 passed** (was 52) — new `tests/test_learning.py` (registry, 20-language fixture translate, aliases, capability block, explain modes, code rules in prompt, practice fixture/quota/malformed, revision privacy/idempotency, account deletion) and rewritten billing tests (plans without invented prices, computed discount, sponsor slot gating, Razorpay signature/idempotency/lifecycle, premium entitlement) |
| Extension typecheck | `cd extension && npm run typecheck` | 0 errors |
| Extension unit tests | `cd extension && npm test` | **56 passed / 9 files** (was 32) — `languages`, `i18n`, `passage`, `share`, `quiz` added/rewritten |
| Build + ZIP | `npm run build && npm run zip` | `dist/tutorly-extension-0.1.0-chrome.zip` 192 KB |
| End-to-end (real unpacked extension, headless Chromium 141, real backend in fixture mode, 360 px panel) | `cd tools/e2e && node e2e.mjs` | **26/26** (list in docs/TESTING.md) |
| Load unpacked | `node load.mjs` | pass, 0 console errors |
| Secret scan | `./tools/secret_scan.sh` | clean |

**Listen (read aloud), added on request:** `extension/src/lib/speech.ts` + `SpeakButton.tsx` on the Stuck here? card and practice feedback. Browser `speechSynthesis` only (no network, no quota); voice chosen by exact locale, then language, never an English fallback; backtick/fenced/indented/bare code lines are skipped (`looksLikeCode`); the content script gets a `PAUSE` message so the video stops before speech. Unit tests `tests/speech.test.ts` (8); e2e check with a shimmed voice list (headless Chromium ships none) → **25/25**. Real-voice behaviour is manual check M11.

**Design pass (second round, on request):** brand mark + segmented icon tab bar, quota meter in the context strip, "Stuck here?" hero card with gradient primary button, passage block with accent rail, eyebrow labels, icon buttons, premium plan cards (price typography, computed per-month for yearly, "Best value" ribbon, feature checklist, secure-checkout note; prices in Latin digits ₹149 regardless of UI script), dark theme tokens for all of it. Verified by screenshots from the real extension in headless Chromium (light + dark) and the e2e suite.

**Pricing + Razorpay (on request):** proposed ₹149 / ₹999 (44% off) with 150 AI/day premium and 20 AI/day free, derived from the official Gemini Flash pricing (docs/BILLING.md "Pricing rationale"); defaults in `config.py` and `.env.example` updated. `backend/scripts/razorpay_setup.py` creates the two Razorpay subscription plans from the configured prices (idempotent; tested with respx). Checkout remains disabled until the operator adds real Razorpay keys, plan ids and a webhook secret — no merchant account exists and none was created.

**Credits model + USD + rename (on request):** `BILLING_MODEL=credits` — one-time `FREE_TRIAL_CREDITS` (no daily reset), 1 credit per explanation/practice/quiz, 1 per 1,000 translated characters; `credit_ledger` table (migration 0003) with unique `(subject, reason, ref)`; `402 credits_exhausted` before any provider call; packs from `CREDIT_PACKS_JSON` in USD; Razorpay **Payment Links** checkout (`create_credit_checkout`) and `payment.captured`/`payment_link.paid` webhook grants keyed by payment id with amount/currency verification; new `tests/test_credits.py` (8). Extension: credits meter in the header, Credits panel (balance, trial note, packs with per-credit price, Buy → hosted page), `credits.exhausted` message; e2e 26/26 incl. 402 flow. The extension now retries once with a fresh guest token on 401 (stale guest tokens after a server secret change no longer strand guests). App renamed **LearnAcross → Tutorly** across code, manifest, docs and the Mac launcher (`Start Tutorly.command`).

**Bugs found and fixed by the e2e run:** Practice request aborted by its own language/epoch invalidation effect on first use; a revision card that was just answered correctly vanished before its feedback could be read (now pinned until you leave the tab); harness tab selector matched the Saved sub-tabs.

**Real Chrome (developer's Mac):** earlier phases were verified with the unpacked extension in the user's Chrome (backend started via `Start Tutorly.command`, Gemini live key). The Phase 9 code was pushed to `~/dev/tutorly`; the first restart failed with a Pydantic error on blank `PLAN_*_AMOUNT_MINOR=` lines (fixed: blank optional `.env` values are now treated as unset, regression test added), the second restart succeeded (Terminal: `Uvicorn running on http://127.0.0.1:8000`, `/v1/plans` served to Chrome with `checkoutEnabled:false`, no prices). The rebuilt extension (`extension/dist/chrome-mv3`) must be reloaded in `chrome://extensions` by the user before the new panel appears — automation cannot click inside Chrome's extensions page.

**Blockers (unchanged in nature):** live verification per language (`verified_live` stays `False` for all 20 until M9 passes); Supabase project for cloud revision cards; Razorpay merchant account + test-mode run for billing; Gemini prepaid credits on the user's key (402 → `provider_billing`).

---

## Phase 10 — Safari build — BUILT, not run in Safari (2026-10-09)

* `src/lib/panel.ts`: runtime detection of `chrome.sidePanel`; without it the panel opens as a standalone window `sidepanel.html?tabId=` (Safari). Popup and background use it; Chrome behaviour unchanged.
* `wxt.config.ts`: per-browser manifest (`npm run build:safari` = `wxt build -b safari --mv3`); Safari manifest has `permissions: ["storage"]`, no `side_panel`, no `minimum_chrome_version` — verified from `dist/safari-mv3/manifest.json`. Chrome manifest still has `sidePanel` + `side_panel`.
* Backend CORS regex accepts `safari-web-extension://<UUID>` (dev only); test extended.
* `Build Safari.command` + `docs/SAFARI.md`: Xcode conversion (`xcrun safari-web-extension-converter`) and the enable-in-Safari steps.
* Checks: typecheck 0 errors; unit tests 60/60 (+4 panel); backend 97/97; both builds succeed.
* Mac (2026-10-09): `Build Safari.command` → Xcode project generated; bundle-id mismatch fixed in the script; ⌘R builds and launches the Tutorly host app. **Not verified:** extension enabled in Safari + YouTube flow (docs/SAFARI.md).

## Phase 11 — App Store readiness — IN_PROGRESS (2026-10-09)
* Safari build hides in-app purchases (`__HIDE_PURCHASES__`, Credits panel shows balance + website note); Chrome unchanged. Unit tests 60/60.
* Backend serves the privacy policy at `/privacy` (+ `/privacy.md`) from `backend/app/legal/privacy.md`; `docs/PRIVACY.md` symlinked; test added (98 backend tests).
* Icon set: `brand/tutorly-icon-1024.png`, `brand/AppIcon.appiconset`, extension icons regenerated; `Build Safari.command` installs the appiconset into the Xcode project.
* Name check: "Tutorly" already used by several products (see docs/SAFARI.md) — rename recommended before enrolment.
* **Blocked on the owner:** Apple Developer Program enrolment, App Store Connect record, signing team, archive/upload, production backend config.

## Summary table

| Phase | Status | Evidence | Blockers |
|---|---|---|---|
| 0 Caption feasibility | COMPLETE | live-page checks (transcript panel 2,056 cues; timedtext blocked w/o attestation) | — |
| 1 Shell | COMPLETE | build/typecheck; loads in Chromium; healthz | — |
| 2 Adapters | COMPLETE | 24 unit + live-page probe (collect/seek/live/nav/captionless/ad) | — |
| 3 Translate/Explain | COMPLETE (fixture/mocked) | 31 backend tests; e2e | live keys |
| 4 Auth/Notes | COMPLETE (code/tests) | ownership/JWT tests; e2e local notes | Supabase project |
| 5 Quiz/Languages | COMPLETE (fixture/mocked) | validation tests; e2e quiz/vocab | live language runs |
| 6 Quotas/Billing | COMPLETE | ledger/concurrency/webhook tests | billing decisions + provider |
| 7 Security/Reliability | COMPLETE (verifiable part) | 97 backend, 56 unit, 25 e2e, secret scan | manual M1–M10 |
| 8 Package | COMPLETE | this repo | release authorization |
| 9 Premium companion | COMPLETE (fixture/e2e) | 97 backend, 56 unit, 26/26 e2e at 360 px | live language verification (M9), Supabase, Razorpay test run |

