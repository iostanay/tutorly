# Live-page probe

Bundles the real `extension/src/entrypoints/youtube.content.ts` (with a `chrome.*` shim and
without zod, to keep it ~7 KB) so it can be pasted into a real youtube.com tab's console and
driven by `window.__ask({type: 'COLLECT_TRANSCRIPT'})` etc. Used for the real-page checks in
PHASES.md Phase 2. Build: `ln -s ../../extension/node_modules node_modules && node build.mjs`.
Never shipped.
