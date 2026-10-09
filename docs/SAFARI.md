# Safari (macOS) build — status: BUILT, Xcode app builds and runs; extension not yet enabled in Safari

Safari runs the same WebExtension code as Chrome, wrapped in a tiny native app that Xcode
generates. Two things differ and are handled in code:

| Difference | How Tutorly handles it |
|---|---|
| **No side panel API** (`chrome.sidePanel` does not exist in Safari) | `src/lib/panel.ts` detects the API at runtime. Without it, the toolbar popup / content script opens `sidepanel.html?tabId=<youtube tab>` in a small standalone window (420×760, `windows.create type:"popup"`, tab fallback). The `?tabId=` binding already existed for the e2e harness, so the panel talks to that one YouTube tab and ignores tab switches. An existing panel window for the same tab is focused instead of duplicated. |
| **Manifest** | `wxt.config.ts` builds per browser: for `safari` the `sidePanel` permission, the `side_panel` key and `minimum_chrome_version` are dropped (`build:manifestGenerated` hook). Everything else (MV3, service worker, content script on youtube.com, host permission = backend origin only) is unchanged. Safari 16.4+ supports MV3 service workers. |
| **Extension origin** | Safari pages run from `safari-web-extension://<UUID>`; the backend CORS regex now accepts that (and `moz-extension://`) outside production. In production list the exact origin in `CORS_ALLOWED_ORIGINS`. |
| **Permissions UX** | Safari asks the user per site. After enabling the extension: Safari → Settings → Extensions → Tutorly → allow **youtube.com** and the **backend origin** (or "Always Allow on Every Website"). Until then the content script does not run and the panel says "not a YouTube video". |
| **Speech (Listen)** | `speechSynthesis` works in Safari with macOS voices; same as Chrome. |

Unit tests: `extension/tests/panel.test.ts` (4) cover side-panel vs window fallback, tab
fallback and window reuse. Backend: `test_cors_restricted_to_configured_origins` covers the Safari
origin.

## Build (macOS with Xcode)

```bash
cd extension && TUTORLY_BACKEND_ORIGIN=https://<backend> npm run build:safari   # → dist/safari-mv3
xcrun safari-web-extension-converter extension/dist/safari-mv3 --project-location safari \
  --app-name Tutorly --bundle-identifier app.tutorly.safari --swift --macos-only --copy-resources --no-prompt --no-open --force
open safari/Tutorly/Tutorly.xcodeproj
```

Or double-click **`Build Safari.command`** in the repo root — it does all of the above and prints
the Xcode/Safari steps. The generated `safari/` folder is build output and is git-ignored.

In Xcode: set your Team under *Signing & Capabilities* (a free Personal Team works locally), ⌘R,
then in Safari: *Settings → Developer → Allow unsigned extensions* (needs *Advanced → Show features
for web developers*; the switch resets when Safari quits), *Settings → Extensions → Tutorly* on,
grant the two sites. Open a YouTube video, click the toolbar icon, **Stuck here?** → the panel
window opens next to Safari.

## App Store submission checklist (what is done, what needs the owner's Apple account)

Done in the repository:
* **No external checkout in the Safari build** (App Store Review Guideline 3.1.1): `wxt.config.ts`
  defines `__HIDE_PURCHASES__` = true for `-b safari` (override with `TUTORLY_HIDE_PURCHASES=0/1`);
  the Credits panel then shows the balance plus "buy on the website" (`TUTORLY_CREDITS_URL` adds the
  link) and no Buy buttons. The Chrome build is unchanged.
* **Privacy policy URL**: the backend serves `backend/app/legal/privacy.md` at `/privacy` (HTML, no
  scripts) and `/privacy.md`; `docs/PRIVACY.md` is a symlink to that file. Use
  `https://<backend>/privacy` in App Store Connect.
* **App icon**: `brand/tutorly-icon-1024.png` with a macOS `brand/AppIcon.appiconset`, copied into
  the Xcode project by `Build Safari.command`; extension icons regenerated from the same master.
* Bundle ids `app.tutorly.safari` / `app.tutorly.safari.Extension`, Swift host app, macOS only.

Needs the owner (cannot be done without the Apple account):
1. Enroll in the Apple Developer Program (developer.apple.com/programs, $99/year).
2. App Store Connect → New App (macOS, bundle id `app.tutorly.safari`).
3. Xcode → both targets → Signing & Capabilities → Team = the paid team.
4. Product → Archive → Distribute App → App Store Connect → Upload.
5. Fill the listing (`docs/STORE_LISTING.md`), real screenshots (`docs/sale/DEMO_SCRIPT.md`),
   privacy questionnaire, Privacy Policy URL above → Submit for Review.
6. Before that: `APP_ENV=production` on the backend (Supabase + `CORS_ALLOWED_ORIGINS` with the
   Safari extension origin), Razorpay live keys + webhook test.

**Name check (2026-10-09):** a web search for "Tutorly app" finds existing products using the name
(tutorly.ai, Tutorly Inc. at Stanford, tutorly.sg). An App Store name clash or trademark objection
is likely; pick a distinct name before paying for the developer account, or be ready to rename.

## Distribution

* **Local / testing:** the unsigned-extension route above.
* **Mac App Store / notarised download:** needs an Apple Developer Program membership
  ($99/year), App Store Connect listing, and Apple's review. Safari extensions can only be
  distributed inside a Mac app — there is no sideload-from-zip path for end users.
* **iOS/iPadOS Safari:** the same converter can target iOS (`--ios-only` or omit `--macos-only`).
  The panel is 360 px wide and would work, but `windows.create` does not exist on iOS — the
  fallback already opens a tab instead. Not attempted; treat as future work.

## Verified so far (2026-10-09, developer's Mac, Xcode installed)
* `Build Safari.command` ran: `dist/safari-mv3` built, manifest check passed, converter produced
  `safari/Tutorly/Tutorly.xcodeproj` (macOS, Swift) with the extension resources copied in.
* First Xcode build failed: "Embedded binary's bundle identifier is not prefixed with the parent
  app's bundle identifier" — the converter named the app `app.tutorly.Tutorly` and the extension
  `app.tutorly.safari.Extension`. The script now rewrites the app id to `app.tutorly.safari`
  after conversion; the second ⌘R built and launched the Tutorly host app ("Running Tutorly").

## Not verified yet
The extension has not yet been enabled inside Safari (Allow unsigned extensions → Extensions →
Tutorly → site permissions) and nothing has been exercised on a YouTube page there. First
real-Safari checks to record in PHASES.md: extension loads, youtube.com content script runs after
site permission, panel window opens from the toolbar popup, **Stuck here?** returns an explanation
from the cloud backend (CORS), Listen speaks, credits meter updates.
