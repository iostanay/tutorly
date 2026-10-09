/**
 * Opens the learning panel in the way the current browser supports.
 *
 * Chrome/Edge (MV3 ≥ 116): the side panel (`chrome.sidePanel`), docked next to the video.
 * Safari (and any browser without `sidePanel`): a small standalone window showing the same
 * `sidepanel.html`, pinned to the YouTube tab it was opened from via `?tabId=`. The panel code
 * already honours that parameter (it is what the e2e harness uses), so nothing else changes:
 * messages still go to that one tab's content script, and the panel ignores tab switches.
 *
 * Nothing here reads tab URLs — only the active tab's id, which `tabs.query` returns without
 * the `tabs` permission.
 */

const PANEL_WINDOW = { width: 420, height: 760 } as const;

export function hasSidePanel(): boolean {
  return typeof chrome !== 'undefined' && typeof (chrome as { sidePanel?: unknown }).sidePanel === 'object' && typeof chrome.sidePanel?.open === 'function';
}

async function activeTabId(windowId?: number): Promise<number | null> {
  try {
    const tabs = await chrome.tabs.query(windowId !== undefined ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
    return tabs[0]?.id ?? null;
  } catch {
    return null;
  }
}

/** Standalone-window fallback. Reuses an existing panel window for the same tab when one is open. */
export async function openPanelWindow(forTabId: number | null): Promise<void> {
  const base = chrome.runtime.getURL('/sidepanel.html');
  const url = forTabId !== null ? `${base}?tabId=${forTabId}` : base;
  // Reuse: an extension page with the same URL already open → focus it instead of stacking windows.
  try {
    const open = await chrome.tabs.query({ url: `${base}*` });
    const same = open.find((t) => t.url === url || (forTabId === null && t.url === base));
    if (same?.id !== undefined) {
      await chrome.tabs.update(same.id, { active: true });
      if (same.windowId !== undefined) await chrome.windows.update(same.windowId, { focused: true });
      return;
    }
  } catch {
    /* tabs.query by URL needs host access to our own pages only; ignore and open a new one */
  }
  try {
    await chrome.windows.create({ url, type: 'popup', ...PANEL_WINDOW, focused: true });
  } catch {
    await chrome.tabs.create({ url });
  }
}

/**
 * Open the panel for the window the gesture came from. `windowId` is the window of the toolbar
 * popup / content script; it is required for the Chrome side panel and used to find the active
 * tab for the Safari window fallback.
 */
export async function openPanel(windowId?: number): Promise<void> {
  if (hasSidePanel()) {
    const id = windowId ?? (await chrome.windows.getCurrent()).id;
    if (id === undefined) throw new Error('no window');
    await chrome.sidePanel.open({ windowId: id });
    return;
  }
  await openPanelWindow(await activeTabId(windowId));
}
