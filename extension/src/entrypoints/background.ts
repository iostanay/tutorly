import { buildWatchUrl, safeParse, toBackgroundSchema } from '@/lib/messages';
import { hasSidePanel, openPanelWindow } from '@/lib/panel';

/**
 * MV3 service worker. Deliberately tiny: it can be terminated at any time, so nothing
 * here holds state. Durable state lives in chrome.storage; UI state lives in the panel.
 */
export default defineBackground(() => {
  // The toolbar icon opens the popup (manifest default_popup); the popup opens the side panel
  // from a user gesture. No background timers: the worker may be terminated at any time.

  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    // Only accept messages from our own extension pages / content scripts.
    if (sender.id !== chrome.runtime.id) return;
    const msg = safeParse(toBackgroundSchema, raw);
    if (!msg) return;
    if (msg.type === 'OPEN_VIDEO_AT') {
      const url = buildWatchUrl(msg.videoId, msg.ms);
      chrome.tabs.create({ url }).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
      return true;
    }
    if (msg.type === 'OPEN_SIDE_PANEL') {
      const windowId = sender.tab?.windowId;
      if (!hasSidePanel()) {
        // Safari: no side panel API → standalone panel window bound to the sender's tab.
        openPanelWindow(sender.tab?.id ?? null).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
        return true;
      }
      if (windowId !== undefined) {
        chrome.sidePanel.open({ windowId }).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
        return true;
      }
      sendResponse({ ok: false, error: 'no window' });
    }
  });
});
