# Tutorly — Architecture

> Name is provisional. No trademark or domain availability has been checked or claimed.

Tutorly is a Chrome (Manifest V3) extension plus a small FastAPI backend that helps a
viewer understand a YouTube educational video in their preferred language: translate
caption passages, ask for a grounded explanation, save timestamped notes, build a quiz.
The original video and its audio are never modified.

```
┌──────────────────────────── Chrome ────────────────────────────┐
│  youtube.com/watch tab                                         │
│   └─ content script (isolated world, narrow match)             │
│        • video context (id, title, currentTime)                │
│        • caption source adapters (see §2)                      │
│        • seek-to-timestamp                                     │
│             ▲ typed messages (runtime.sendMessage / Port)      │
│  background service worker (MV3)                               │
│        • message validation + routing                          │
│        • opens side panel on action click                      │
│        • backend API client (auth header, timeouts, abort)     │
│             ▲                                                  │
│  side panel (React) ── popup (React) ── chrome.storage.local   │
└──────────────┬─────────────────────────────────────────────────┘
               │ HTTPS (JSON, Bearer Supabase JWT or guest token)
┌──────────────▼──────────── backend (FastAPI) ──────────────────┐
│  /healthz  /v1/translate  /v1/explain  /v1/quiz  /v1/notes…    │
│  auth (Supabase JWKS)  quotas + usage ledger  cache            │
│  providers: Google Cloud Translation v2 · Gemini generateContent│
│  PostgreSQL (Supabase) with row-level security                 │
└────────────────────────────────────────────────────────────────┘
```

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

`scope` is shown to the user verbatim in the panel ("Full transcript", "Live cues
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
* Permissions: `sidePanel`, `storage`, `activeTab`, `scripting` is **not** requested;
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
  JSON schema. Model name from `GEMINI_MODEL` (default `gemini-3.8-flash`, verified against
  the models page on 2026-10-05).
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
3. Side panel → background → `POST /v1/explain` with the passage, up to N surrounding cues
   as context, `targetLanguage: "bn"`, `scope: "full"`.
4. Backend checks quota, calls Gemini with a system prompt that marks the transcript as
   untrusted data, validates the JSON, charges usage, returns `{translation, explanation, grounding}`.
5. Panel shows original, Bengali translation, explanation (marked "AI-generated"), and a
   **Save note** button that stores `videoId`, `startMs` and the texts.
