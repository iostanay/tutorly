# Tutorly — demo script (screenshots + 3-minute video)

Rule: **only real captures.** No mock-ups, no edited text in screenshots, no fixture-mode output
(the yellow `FIXTURE` badge must not appear in anything a buyer sees). Record against the live
cloud backend with a real Gemini key.

## Setup (10 minutes, once)

1. Backend: the cloud deployment (Render) with `PROVIDER_MODE=live`, `GEMINI_API_KEY` set,
   `BILLING_PROVIDER=razorpay` with **test** keys. Confirm `GET /healthz` → `providerMode: "live"`.
2. Extension: build with `TUTORLY_BACKEND_ORIGIN=https://<your-backend>` and load
   `dist/chrome-mv3` unpacked. Fresh Chrome profile so the guest starts with 15 credits.
3. Video: a clear English programming or maths tutorial with YouTube's own transcript
   (we used `rfscVS0vtbw`). Avoid videos with pre-roll ads for recording; if an ad plays, wait.
4. Browser window 1280×800 (Chrome Web Store screenshot size), side panel open, light theme for
   shots 1–4, dark theme for shot 5. Interface language English; learning language Bengali (the
   non-Latin script makes the value visible instantly) — or Spanish if the buyer's market is LATAM.
5. Install the OS voice for the learning language so **Listen** works in the video.

## Screenshots (five, in this order)

| # | What is on screen | Caption for listing |
|---|---|---|
| 1 | YouTube transcript panel open on the left; Tutorly panel shows "Collected 2,056 cues · transcript panel · full", a cue range selected, context strip with timestamp | "Pick the line you're stuck on" |
| 2 | **Stuck here?** card: original passage, ⏱ timestamp, Bengali explanation, one example, Simpler / More detailed buttons, 🔊 Listen, "AI-generated · gemini" label, credits meter showing 14 | "Explained in your language, at the exact second" |
| 3 | Practice tab: one multiple-choice question with Bengali feedback after a wrong answer, "Added to revision" notice | "One question at a time — mistakes become revision cards" |
| 4 | Revision tab: due card with video thumbnail/timestamp, Retry / Mastered buttons | "Come back and retry until mastered" |
| 5 | Settings → Credits (dark theme): balance, three packs with USD prices, Buy Plus highlighted | "One-time free trial, then prepaid credits via Razorpay" |

Optional 6th (for technical buyers): Razorpay test Payment Link page showing "Starter pack —
50 credits · USD 1.99" (we have one real capture: `razorpay-test-payment-link.jpg`).

Existing development captures (`panel-learn-light.png`, `panel-practice-dark.png`,
`panel-settings-plans-light.png`) are 360 px panel-only shots from the e2e harness — fine for a
technical appendix, **not** for the listing hero.

## Video (≈ 3 minutes, screen + voice, no music)

**0:00–0:20 — Problem.** YouTube video playing. Voice: "Millions learn from English tutorials
but think in another language. When they get stuck on one sentence, pausing and translating the
whole thing doesn't help. Tutorly explains *this* line, in *your* language."

**0:20–0:50 — Collect & select.** Open "Show transcript", click **Collect from transcript panel**.
Show the cue count and provenance. Click a cue, shift-click two more. Voice: "It reads the
transcript YouTube already shows you — nothing is scraped or downloaded."

**0:50–1:30 — Stuck here?** Click it. Wait for the real response (2–5 s; don't cut the wait,
it shows it's live). Point at the timestamp, click it to seek. Click **Simpler**. Click
**Listen** — the video pauses and the Bengali voice reads. Voice: "Explanation, one example,
the exact second in the video, and it can read it to you with your computer's own voice —
no extra API cost."

**1:30–2:05 — Practice & revision.** Click **Practise this**, answer wrong on purpose, show the
feedback and "added to revision". Open **Revision**, retry, get it right, card becomes
mastered. Voice: "One question at a time. Mistakes become revision cards tied to that moment."

**2:05–2:40 — Money.** Open Settings → Credits. Show the meter went 15 → 12. Click **Buy
Starter**; the Razorpay test page opens with USD 1.99. Voice: "Every learner gets one free
trial. After that they buy credits. Checkout and the webhook that grants credits are already
built on Razorpay; the backend never calls the AI when the balance is zero, so your costs are
capped." (Do **not** complete the payment on camera unless you have finished the webhook test;
never show live keys.)

**2:40–3:00 — Under the hood.** Quick cut to the terminal: `npm test` (56 passed), `pytest`
(97 passed), `node e2e.mjs` (26/26). Voice: "React, TypeScript, FastAPI, Postgres, Gemini.
150-plus tests, Docker, deployed on Render in under an hour. Full source, docs and a deploy
guide are included."

## Checklist before publishing the demo

- [ ] No API keys, tokens, email addresses or dashboard URLs visible (blur Render/Razorpay tabs).
- [ ] No `[FIXTURE]` text or yellow badge anywhere.
- [ ] The video shown has a transcript; captions were not scraped from a blocked endpoint.
- [ ] You did not claim store presence, users, or revenue.
- [ ] Frame rate and resolution: 1280×800 or 1920×1200, 30 fps, MP4.
