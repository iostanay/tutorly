# LearnAcross / Tutorly — Architecture

> Name is provisional. No trademark or domain availability has been checked or claimed.

Tutorly is a Chrome (Manifest V3) extension plus a small FastAPI backend that helps a
viewer understand a YouTube educational video in their preferred language: translate
caption passages, ask for a grounded explanation, save timestamped notes, build a quiz.
The original video and its audio are never modified.

```mermaid
flowchart TD
    Y[YouTube tab] <-->|Typed extension messages| P[React learning panel]
    P <-->|Open panel / video navigation| W[MV3 background worker]
    U[Toolbar popup] --> P
    P <--> L[chrome.storage.local]
    P -->|JSON API + bearer token| B[FastAPI backend]
    P -->|Sign-in when configured| A[Supabase Auth]
    B -->|JWT verification| A
    B --> D[(PostgreSQL / local SQLite)]
    B --> G[Gemini]
    B --> T[Optional Google Cloud Translation]
    B --> R[Razorpay checkout]
    R -->|Signed webhook| B
```

The panel owns the API client and authentication state. The background worker handles
panel opening and video navigation; API requests do not pass through it. Chrome uses
a side panel; Safari uses a standalone panel window. Local UI actions such as speech
and lesson-card previews run in the extension.

Paid provider credentials live only in the backend. The extension never contacts Google
Translation or Gemini directly.

## 1. Caption acquisition — what was actually verified (Phase 0)

Checked on 2026-10-05 in the Claude desktop app's built-in Chromium browser against
`https://www.youtube.com/watch?v=rfscVS0vtbw` ("Learn Python – Full Course for Beginners",
4h26m, 14 caption tracks) and an in-page navigation to `nqK3oJ682mQ`.

| Route | What it is | Verified result | Status |
|---|---|---|---|
| **A. Transcript panel (DOM)** | The user clicks YouTube's own "Show transcript" button; the panel renders every segment as `transcript-segment-view-model` (new layout) or `ytd-transcript-segment-renderer` (older layout) with a timestamp and text. | 2,056 segments rendered for the 4h26m video, each with `0:10`-style start time and full text. Only **start** times are exposed; end time = next segment's start (last segment: video duration). | **Supported — primary full-transcript route** |
| **B. Live caption overlay (DOM)** | When the viewer turns captions on, the player renders the current cue in `.ytp-caption-segment`. A `MutationObserver` can record cues as they appear. | 2 segments present while playing with CC on; cleared on navigation. Only the *currently displayed* cue is available; scope is labeled "live cues" in the UI, never "full transcript". | **Supported — partial scope** |
| **C. Player caption-track URL (`/api/timedtext`)** | `ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks[].baseUrl` is present in the page. | The player's own requests carry `pot=…&potc=1` (a proof-of-origin attestation token). Fetching the same signed URL **without** that token returns HTTP 200 with an **empty body** (both XML and `fmt=json3`). Reusing the player's attestation token would be circumventing an access control, so we do not. | **Not used (blocked)** |
| **D. YouTube Data API `captions.download`** | Official API. | Requires OAuth with permission to **edit the video** ("This method requires the user to have permission to edit the video"). Not usable for arbitrary public videos. | **Not used** |
| **E. Third-party transcript downloaders** | Unofficial libraries/scrapers. | Not installed. They rely on route C internals and break/get blocked; they also do not establish permission. | **Not used** |
| **F. Paste text** | User pastes any text. | Works offline. No timestamps unless the user supplies SRT/VTT. We never invent timing. | **Supported** |
| **G. Import SRT / WebVTT file** | User imports a local caption file. | Parsed to typed cues with start/end. Malformed/oversized files produce visible errors. | **Supported** |

Other facts observed on the live page that the implementation relies on:

* SPA navigation fires `yt-navigate-start`, `yt-navigate-finish` and `yt-page-data-updated`
  on `document`; the `<video class="html5-main-video">` element is **reused** across videos,
  so video identity must come from the URL (`?v=`), not from the element.
* After navigation the transcript panel and caption overlay DOM are emptied, so cached cues
  keyed by the previous video ID must be discarded.
* An isolated-world content script can read `video.currentTime`/`duration` and set
  `video.currentTime` to seek. The `#movie_player` JS API (`getCurrentTime`, `seekTo`) exists
  only in the page's main world and is not needed.

### Source adapter contract

Every route produces the same typed shape (`extension/src/lib/captions/types.ts`):

```ts
interface CaptionSource {
  videoId: string | null;        // null for pasted text not tied to a video
  sourceLanguage: string | null; // BCP-47 if known, else null (never guessed)
  cues: Cue[];                   // ordered by start
  provenance: Provenance;        // 'transcript_panel' | 'live_captions' | 'srt_import' | 'vtt_import' | 'pasted_text'
  scope: 'full' | 'partial' | 'untimed';
  capturedAt: number;
}
interface Cue { id: string; index: number; startMs: number | null; endMs: number | null; text: string }
```

`scope` is represented with a readable label in the panel ("Full transcript", "Live cues
(partial)", "Imported text (no timestamps)") and sent to the backend so prompts can say
what was available.

### Known fragility

* Routes A and B depend on YouTube's DOM class/tag names, which change without notice.
  Selectors are centralised in `extension/src/lib/captions/selectors.ts` with both the
  current and previous layout, and a failing selector surfaces as "Transcript panel not
  detected — open it from the video description, or import captions" rather than a crash.
* Route A requires the user to open the transcript panel themselves (we do not click
  YouTube UI on their behalf). Some videos have no transcript button (captions disabled by
  the uploader, live streams, some music videos).
* Auto-generated (ASR) transcripts contain recognition errors; the panel label says
  "auto-generated" when YouTube does.
* Nothing here works on DRM/paywalled/membership-only content or private videos the viewer
  cannot already see — and we do not try.

**We do not promise "works on every YouTube video."** When no route yields cues, the panel
offers paste/import and explains why.

## 2. Extension

* **WXT** (0.21) + React 19 + TypeScript 5.9, Tailwind CSS 4.
* Entrypoints: `background.ts`, `youtube.content.ts` (`matches: ["https://www.youtube.com/*", "https://m.youtube.com/*"]`,
  `run_at: document_idle`), `sidepanel/`, `popup/`.
* Permissions: Chrome requests `sidePanel` and `storage`; Safari requests `storage`.
  Neither target requests `activeTab` or `scripting`;
  host permission only for the backend origin configured at build time. See
  `extension/PERMISSIONS.md`.
* All messages are validated with Zod on both sides (`src/lib/messages.ts`).
* No remote code: everything is bundled; CSP is the MV3 default.
* Guest state (preferences, local notes, vocabulary) is in `chrome.storage.local`.
* The side panel holds a `requestEpoch` that increments on video change; responses whose
  epoch no longer matches are dropped and in-flight fetches aborted.

## 3. Backend

* FastAPI + Pydantic v2, async httpx clients with per-call timeouts and bounded retries
  (max 2 retries, exponential backoff, only on 429/5xx/timeouts).
* Auth: Supabase JWT verified against the project JWKS (`/auth/v1/.well-known/jwks.json`,
  ES256/RS256); legacy HS256 secret supported via `SUPABASE_JWT_SECRET` for local dev.
  Identity is always derived from the token; client-supplied owner IDs are ignored.
* Guest flow: a server-issued, signed guest token with a tight quota.
* Providers: Google Cloud Translation v2 (`/language/translate/v2`, API key),
  Gemini `models/{model}:generateContent` with `responseMimeType: application/json` and a
  JSON schema. Model name comes from `GEMINI_MODEL`; use a model available to the
  deployed account. The checked-in default is not a claim of current availability.
  When the Cloud Translation key is absent, live translation uses Gemini and is
  labelled `gemini-translate`.
* **Fixture mode** (`PROVIDER_MODE=fixture`) returns clearly labelled canned responses
  (`[FIXTURE]` prefix + `provider: "fixture"` in the payload). In `PROVIDER_MODE=live` the
  backend refuses to start if a required key is missing — it never silently substitutes.
* Translation cache keyed by `sha256(normalized_text | src | tgt | provider | model | format)`;
  explanations/quizzes/notes are user-scoped, never globally cached.
* Usage ledger: one row per request ID; quota is charged only on provider success and
  the request ID makes retries idempotent.
* Storage: PostgreSQL (Supabase) via SQLAlchemy; SQLite fallback for local tests.

## 4. Data flow for the headline example

1. User opens an English Python tutorial, opens YouTube's transcript panel, and in the side
   panel clicks **Collect transcript**. The content script reads route A and returns 2,056
   cues labelled `transcript_panel / full`.
2. User selects cues 34–37 (a passage about loops) and clicks **Explain** with content
   language = Bengali.
3. Side panel API client → `POST /v1/explain` with the passage, up to N surrounding cues
   as context, `targetLanguage: "bn"`, `scope: "full"`.
4. Backend checks quota, calls Gemini with a system prompt that marks the transcript as
   untrusted data, validates the JSON, charges usage, returns `{translation, explanation, grounding}`.
5. Panel shows original, Bengali translation, explanation (marked "AI-generated"), and a
   **Save note** button that stores `videoId`, `startMs` and the texts.


## 5. Code map and API boundaries

| Area | Source | Responsibility |
|---|---|---|
| Caption acquisition | `extension/src/lib/captions/`, `entrypoints/youtube.content.ts` | DOM adapters, parsing and video context |
| Panel and state | `extension/src/ui/`, `entrypoints/sidepanel/` | Learning UI, hooks, cancellation and local state |
| API and identity | `extension/src/lib/api.ts`, `auth.ts` | Fetch, response validation, Supabase and guest sessions |
| Browser integration | `extension/src/lib/panel.ts`, `entrypoints/background.ts` | Chrome side panel / Safari window and video navigation |
| API assembly | `backend/app/main.py`, `routers/` | Startup validation, CORS, errors and routes |
| AI and translation | `backend/app/ai.py`, `providers/`, `deps.py` | Prompts, schemas, fixture/live provider selection |
| Persistence | `backend/app/db.py`, `backend/migrations/` | SQLAlchemy models and PostgreSQL migrations |
| Accounting | `backend/app/usage.py`, `billing.py` | Quotas, credit ledger, entitlements and webhooks |

Paths in the first four rows are relative to `extension/src/` where shortened.

| API | Purpose |
|---|---|
| `GET /healthz`, `POST /v1/auth/guest` | Health and guest identity |
| `GET /v1/languages`, `GET /v1/usage` | Capabilities and account usage |
| `POST /v1/translate`, `/v1/explain`, `/v1/practice`, `/v1/quiz` | Caption-based learning |
| `/v1/notes`, `/v1/notes/migrate`, `/v1/notes/export` | Authenticated notes and guest-note migration/export |
| `/v1/revision`, `/v1/quiz/attempts` | Revision cards and quiz history |
| `GET /v1/plans`, `/v1/billing/*` | Plans, status, checkout, cancellation and webhook |
| `DELETE /v1/account` | Account data deletion |
| `/privacy` | Served privacy policy |

FastAPI also exposes its generated API documentation at `/docs`.

## 6. Storage, credits and deployment

Guest notes, revision cards and preferences are kept locally; authenticated API
operations scope cloud records to the verified identity. PostgreSQL migrations define
profiles, notes, quiz attempts, revision cards, translation cache, usage events,
entitlements, credit ledger and billing events. Apply `0001_init.sql`,
`0002_revision_plans.sql` and `0003_credits.sql` in order. Startup table creation
is useful locally, but does not replace the migrations' Supabase RLS policies.

The default billing model is prepaid credits with a one-time trial; daily quotas add
limits on usage. Usage records use request IDs to avoid duplicate charges on retries.
Checkout creates a hosted payment URL; a verified payment webhook grants credits.
Billing event IDs and credit ledger references support duplicate-event handling.
The older subscription mode remains selectable through `BILLING_MODEL`.

Backend secrets are loaded from environment settings, never from extension messages.
Production startup requires live providers, configured authentication, PostgreSQL,
a non-default guest-token secret and explicit CORS origins. The backend container
and Compose file live in `backend/`. Extension origin and Supabase public settings
are compiled by `extension/wxt.config.ts`, so configuration changes require a rebuild.
Safari builds hide purchase buttons by default; see `docs/SAFARI.md` for packaging.

## 7. Validation and limits

Extension unit tests use Vitest; backend tests use pytest with fixture providers.
`tools/e2e/` exercises a built extension with browser fixtures. These checks do not
establish current live-provider availability, complete language coverage, successful
payments, or store approval. Historical caption observations above are retained as
implementation context; YouTube DOM behavior must be rechecked when adapters change.
See [testing](docs/TESTING.md) and [the release checklist](RELEASE_CHECKLIST.md).
