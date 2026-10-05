# Tutorly privacy document (draft for review)

This describes exactly what the extension and backend do with data, as implemented in this
repository. It is not a substitute for legal review. **Processing is not all local**: text you
choose to translate or explain is sent to the Tutorly backend, which forwards it to
third-party providers.

## What leaves your browser, and when

| Data | When | Sent to | Then to | Retained |
|---|---|---|---|---|
| The caption/transcript passage you **select** (or the 15–30 s window around the current caption when you click **Stuck here?**), plus up to 4 neighbouring cues as context, the video title, your chosen language and explain mode | Only when you click an action — Stuck here?, Simpler / More detailed, Practise this, Translate (or enable "Translate captions as I watch", which sends batches of 20 cues around the playback position) | Tutorly backend (`BACKEND_ORIGIN`) | Google Cloud Translation (translate) · Google Gemini API (explain, practice, quiz) | Backend: translations are cached by content hash with **no user identity** (indefinitely, for cost control); explanations/quizzes are **not** stored unless you save a note/attempt. Provider retention: per Google's terms for the Cloud Translation API and Gemini API (paid tier data is not used to train models per Google's published policy — verify current terms). |
| Notes (original text, translation, explanation, video id/URL/title, timestamp, language) | When you click **Save note** | Guest: nowhere — stays in `chrome.storage.local` on this device. Signed in: Tutorly backend | Supabase PostgreSQL (your project) | Until you delete the note or your account data |
| Quiz attempts (questions, your answers, score) | When you submit a quiz | Local always; backend too if signed in | Supabase PostgreSQL | Until deleted |
| Revision cards (the question you got wrong, your chosen answer, the feedback, the passage, video id/title, timestamp, status, attempt count) | When you answer a practice question incorrectly | Guest: local only. Signed in: Tutorly backend (`/v1/revision`) | Supabase PostgreSQL, owner-scoped (RLS) | Until you delete the card or your account data |
| Shared lesson card (video link + timestamp, the passage, the explanation, one example, one question with its choices) | Only when you open **Share lesson** and click *Copy lesson text* / *Copy timestamped video link* / *Download image* — it goes to your clipboard or a PNG on your disk, nowhere else | — | — | — |
| Vocabulary items | When you save a word | Local only (`chrome.storage.local`) | — | Until removed |
| Email address + password | When you sign in / sign up | Supabase Auth (directly from the extension) | — | Per Supabase Auth |
| Usage counters (characters translated, AI requests per day), request ids, credit ledger rows (trial grant, per-request debits, purchases keyed by the payment id) | Every backend call; purchases | Tutorly backend | — | Ledger rows kept for quota/credit accounting; deleted with account data |
| Payment details (card, UPI, etc.) | When you buy a credit pack | Razorpay's hosted page only — never the extension or the Tutorly backend | Razorpay | Per Razorpay's policy; the backend stores only the payment id and amount |
| Guest token (random id signed by the backend) | First backend call as a guest | Tutorly backend | — | 7 days in local storage |

**Listen (read aloud):** uses the browser's built-in `speechSynthesis` with voices installed on your
computer. Nothing is sent anywhere; no audio is recorded; no microphone is requested.

**Never in a shared lesson:** your notes, your answers or attempt history, revision cards, your
email/identity, or the correct-answer index. The "timestamped link" is a plain YouTube URL, not
a hosted Tutorly page.

**Never sent to advertisers or sponsors:** anything. The free-tier sponsorship slot is a static
first-party link configured by the operator; no ad SDK is loaded and no request is made on the
learner's behalf.

**Never sent anywhere:** your YouTube account, watch history, cookies, the full transcript
(only what you select or opt into batch-translating), audio, or page content from non-YouTube
tabs. The extension only runs its content script on `youtube.com` and only reads the
transcript panel / caption overlay you opened and the player's playback position.

## Who can see what
* Backend operators can see request metadata and, if they enable `LOG_CONTENT=true` (off by
  default; refused in production), request bodies. Default logs contain paths, status codes,
  error codes and event ids — not transcript or note text.
* Database rows are protected by row-level security (`backend/migrations/0001_init.sql`,
  `0002_revision_plans.sql`);
  the API only ever returns rows whose `owner_id` matches the verified token.
* The translation cache is global and anonymous by design: identical source text in the same
  language pair yields the same cached output for everyone. Do not translate secrets.

## Your controls
* **Delete cloud data:** Settings → *Delete my cloud data* calls `DELETE /v1/account`, which
  removes notes, quiz attempts, revision cards, usage ledger rows and the profile row. The Supabase Auth user
  itself is removed by the operator via the Supabase dashboard/Admin API (document the
  contact address in the store listing), or you can ask for it to be deleted.
* **Delete local data:** remove the extension, or clear its storage in `chrome://extensions`.
* **Export:** Saved → Export (.md / .json).
* **Sign out** clears the session token and guest token from local storage; local notes and
  vocabulary and revision cards stay on the device.

## Third-party providers (verify terms before launch)
* Google Cloud Translation API — https://cloud.google.com/translate/docs
* Google Gemini API — https://ai.google.dev/gemini-api/terms
* Supabase (Auth + PostgreSQL) — https://supabase.com/privacy

## Not collected
No analytics, telemetry, crash reporting, advertising identifiers or fingerprinting are
included in this build.
