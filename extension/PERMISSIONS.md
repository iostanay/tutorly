# Extension permissions

| Entry | Why |
|---|---|
| `sidePanel` | The learning panel is a Chrome Side Panel. |
| `storage` | Preferences, guest notes, vocabulary, quiz attempts and the auth session are kept in `chrome.storage.local`. |
| `host_permissions: <backend origin>/*` | The only network destination the extension contacts. Set at build time via `TUTORLY_BACKEND_ORIGIN`. |
| `content_scripts.matches: https://www.youtube.com/*, https://m.youtube.com/*` | The content script reads the transcript panel / caption overlay the user has opened and the `<video>` element position. Match patterns are *not* host permissions: the side panel cannot read tab URLs (no `tabs` permission) and instead asks the active tab's content script for its context; a tab without the script simply reports "not a YouTube video". |

Not requested: `tabs`, `scripting`, `webRequest`, `<all_urls>`, `identity`, `cookies`, `history`, `downloads`.

Nothing is fetched or evaluated remotely; all code ships in the ZIP.
