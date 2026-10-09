# Tutorly — marketplace listing copy

Use this text for Acquire.com, Flippa, CodeCanyon ("Chrome extension + backend" category), Indie
Hackers / Twitter DMs, or a direct email to an ed-tech or language-learning company. Everything
below is true of the code as of 2026-10-06 (git `aaec926`). Edit the bracketed parts; never add a
claim that is not in `FEATURE_SHEET.md`.

> **Before you list:** the name "Tutorly" has **not** been trademark- or domain-checked. Either
> check it (USPTO TESS, domain registrar) or tell the buyer the name is provisional.

---

## Title (≤ 60 chars)

Tutorly — AI YouTube tutor Chrome extension + FastAPI backend (full source)

## One-liner

A production-grade Chrome extension that explains any YouTube lesson in the learner's own
language, quizzes them, and turns mistakes into revision cards — with a prepaid-credits
billing system already wired to Razorpay. Full source, tests, docs, and a live demo backend.

## Short description (≤ 300 chars)

Chrome MV3 extension (React/TypeScript) + FastAPI backend. Click "Stuck here?" on any YouTube
video → explanation in 20 languages with the exact timestamp, one practice question, revision
cards, read-aloud. One-time free trial then credit packs via Razorpay. 150+ automated tests.

## Full description

**What it is.** Tutorly is a learning companion that lives in Chrome's side panel next to a
YouTube video. The learner opens YouTube's own transcript, clicks a line (or a 15–30 second
range) and presses **Stuck here?**. Tutorly explains that passage in the learner's language —
Bengali by default, 20 languages enabled — shows the exact timestamp (click to seek), one
example, and lets them ask for a simpler or more detailed version. **Practise this** asks one
question about that passage; a wrong answer becomes a private revision card tied to the moment
in the video. **Listen** reads the explanation aloud with the operating system's voice (free, no
API cost). Captions can also be recorded live, imported (SRT/VTT), or pasted.

**Why it sells.** Most "YouTube AI summary" extensions summarise the whole video in English.
Tutorly is built for the learner who thinks in another language and is stuck on *this* line —
a much larger and under-served market (South Asia, LATAM, MENA, SE Asia learning from English
tutorials). The product is narrow, explainable in one sentence, and already monetised.

**Monetisation (built and tested).** Every learner — even a guest without an account — gets a
one-time free trial of 15 credits. One explanation, question or quiz costs 1 credit;
translation costs 1 credit per 1,000 characters. When the trial is spent the backend refuses
AI calls with a clear "buy a credit pack" message before any provider cost is incurred. Packs
(Starter 50 / $1.99, Plus 200 / $4.99, Pro 600 / $9.99 — all configurable) are sold through
**Razorpay Payment Links**; credits are granted only by the signed webhook, once per payment
id, and only if the paid amount and currency match. Provider cost is ≈ $0.003 per credit at
2026 Gemini Flash prices, so the default packs carry a 10×+ gross margin. A monthly/yearly
subscription model is also included behind a config flag (`BILLING_MODEL=subscription`).

**Tech stack.**
- Extension: WXT 0.21 · React 19 · TypeScript · Tailwind 4 · zod · Vitest (56 unit tests).
  Manifest V3, side panel, only two host permissions (youtube.com + your backend). No remote code.
- Backend: FastAPI · Pydantic v2 · SQLAlchemy 2 · Postgres (or SQLite for dev) · Google Gemini
  (`gemini-3.8-flash`) · optional Google Cloud Translation · optional Supabase Auth · Razorpay.
  97 backend tests, Dockerfile, Render-ready.
- QA: Playwright end-to-end harness that loads the **real built extension** in headless Chromium
  against a fixture YouTube page — 26/26 checks; a "fixture" provider mode so the whole product
  runs with zero API keys; a secret scanner.
- Docs: architecture, privacy policy draft, quota policy, billing guide, testing matrix,
  Chrome Web Store listing draft, release checklist, and a phase-by-phase evidence log.

**What the buyer gets.**
- Full source code of extension, backend and tooling (private GitHub repo transfer or zip).
- A working cloud deployment recipe (Render + Postgres) that we have run ourselves — the demo
  backend is live at `[demo URL]` for the buyer to try during due diligence.
- The Razorpay integration code and setup script (`scripts/razorpay_setup.py`) — the buyer
  connects **their own** Razorpay, Gemini and (optionally) Supabase accounts; no third-party
  accounts, keys or customer data are transferred.
- 30-minute deploy guide (`BUYER_DEPLOY_GUIDE.md`), demo script and feature sheet.
- `[N]` days of email support for setup questions (set your own term).

**What it is not (say this plainly — it builds trust and avoids refunds).**
- Not published on the Chrome Web Store yet; no users, no revenue, no reviews. This is a
  code/asset sale, not a business sale.
- Not verified live in all 20 languages — the language table is enabled, and Bengali and English
  have been exercised against the live Gemini API; the other 18 are configured but should be
  spot-checked by the buyer (`docs/TESTING.md` M9).
- Depends on third-party APIs the buyer must pay for: Google Gemini (required), Razorpay
  (for payments; USD requires international payments enabled on the merchant account), Supabase
  (only for accounts/cloud sync — guest mode works without it).
- The icon set is a generated placeholder; a final 128×128 icon is needed before store submission.
- The name is provisional (no trademark check).

**Ideal buyer.** An ed-tech or language-learning company that wants a YouTube companion feature
without 3–4 months of build time; an indie developer with Chrome Web Store experience who wants
a finished, monetised product to launch and market; an agency reselling white-label learning
tools in South Asia, MENA, LATAM or SE Asia.

**Price.** `[Set a price. Reference points: 8,700 lines of typed source, 150+ tests, billing and
cloud deploy done. Comparable "finished SaaS starter / extension with backend" listings on
Acquire/Flippa in 2026 trade in the low-to-mid four figures USD without revenue; CodeCanyon
items of this scope list at $49–$149 per licence but need the marketplace's review and ongoing
support.]`

## Tags

chrome-extension, manifest-v3, react, typescript, fastapi, python, gemini, ai, edtech,
language-learning, youtube, razorpay, credits, saas-starter, full-source

## Suggested FAQ answers

**Can I change the AI provider?** Yes — providers are behind an interface in
`backend/app/providers/`; the fixture provider shows the contract. Gemini is the only live one
today.

**Can I use Stripe instead of Razorpay?** The billing provider is an adapter
(`backend/app/billing.py`, `make_provider`). Razorpay is implemented and tested; Stripe would be
a new adapter following the same webhook-grants-credits pattern (we estimate 1–2 days).

**Does it work on every YouTube video?** Only where YouTube offers a transcript or captions (or
the learner imports/pastes text). It never scrapes blocked caption endpoints or alters the
video. This is documented honestly in the README and store listing draft.

**Is there user data in the sale?** No. There are no users. The demo database contains only
test rows and is not transferred.

**Why are you selling?** `[Your reason — one honest sentence.]`
