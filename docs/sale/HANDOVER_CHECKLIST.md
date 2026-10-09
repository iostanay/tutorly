# Tutorly — sale & handover checklist (for the seller)

## Before listing
- [ ] Decide what you sell: **code + rights** (this package) vs. a running business (you have no users/revenue yet — do not list as a business).
- [ ] Trademark/domain check for "Tutorly" **or** state clearly that the name is provisional.
- [ ] Finish the Razorpay webhook test (paste the webhook secret in the dashboard, click Create Webhook, run one test purchase, confirm `+50` credits). Then move item 3 of `FEATURE_SHEET.md §4` to "Verified live".
- [ ] Take the 5 real screenshots and record the 3-minute video (`DEMO_SCRIPT.md`).
- [ ] Rotate every secret you pasted during development (GitHub password, Razorpay test keys, Gemini key, `GUEST_TOKEN_SECRET`, Render env vars). Keep the demo backend running on the *new* values.
- [ ] Run `./tools/secret_scan.sh` and `git log -p | grep -i "rzp_\|AIza"` to be sure no key was ever committed. If one was, rotate it (history rewriting is not enough).
- [ ] Pick the price and licence terms (exclusive sale with full copyright transfer vs. non-exclusive licence). Exclusive sells for more; non-exclusive lets you sell again.
- [ ] Write one honest sentence for "Why are you selling?".

## Where to list / who to contact
| Channel | Fits | Notes |
|---|---|---|
| **Acquire.com** | exclusive sale of the whole project | expects a product, screenshots, tech stack; no-revenue "pre-revenue startup" category exists |
| **Flippa** | same | more browsers, more low-ball offers; use "Starter site / app" |
| **CodeCanyon (Envato)** | non-exclusive licences, $49–$149 each | requires passing their review; you give ongoing support; Chrome extension + backend items are accepted under "JavaScript / Chrome extensions" |
| **Direct outreach** | ed-tech & language apps, YouTube-educator tool companies, agencies in BD/IN/PK/ID/LATAM/MENA | a 5-line email + the demo video + `FEATURE_SHEET.md` works better than any marketplace |
| **Indie Hackers / X / LinkedIn / r/SideProject** | finding a developer-buyer | post the video, link a private demo, DM interested people |

## During due diligence
- [ ] Give read access to the private repo (or a zip) under NDA if the buyer asks for it; most buyers accept the live demo + feature sheet + a screen-share walkthrough of the code.
- [ ] Offer a 30-minute call: run `pytest`, `npm test`, `node e2e.mjs` live; show the Render dashboard (blur env values); show one real purchase in Razorpay test mode.
- [ ] Never share your `.env`, Render env values or Razorpay secrets — the buyer creates their own (`BUYER_DEPLOY_GUIDE.md`).

## Closing
- [ ] Use escrow for anything above a few hundred dollars (Escrow.com; Acquire/Flippa have it built in).
- [ ] Deliverables: GitHub repo **transfer** (Settings → Danger zone → Transfer) or a zip of `git bundle create tutorly.bundle --all`; the five docs in `docs/sale/`; the demo video and screenshots; optionally the icon/design source.
- [ ] Written assignment of copyright (exclusive) or licence text (non-exclusive); state third-party components (open-source licences: React, WXT, FastAPI, SQLAlchemy, Tailwind — all permissive).
- [ ] After payment clears: transfer the repo, then **delete your Render service and database** (or hand them over) and revoke your Gemini/Razorpay test keys. Do not transfer accounts — the buyer makes their own.
- [ ] Support window: write down exactly what you promised (e.g. "14 days of email support for setup questions, no new features").
