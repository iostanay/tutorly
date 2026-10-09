import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasSidePanel, openPanel, openPanelWindow } from '@/lib/panel';

function fakeChrome(withSidePanel: boolean) {
  const c = {
    runtime: { getURL: (p: string) => `safari-web-extension://ABC${p}` },
    tabs: {
      query: vi.fn(async (q: Record<string, unknown>) => (q.url ? [] : [{ id: 42, windowId: 7 }])),
      update: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    windows: { create: vi.fn(async () => ({})), update: vi.fn(async () => ({})), getCurrent: vi.fn(async () => ({ id: 7 })) },
    sidePanel: withSidePanel ? { open: vi.fn(async () => undefined) } : undefined,
  };
  vi.stubGlobal('chrome', c);
  return c;
}

afterEach(() => vi.unstubAllGlobals());

describe('openPanel', () => {
  it('uses the Chrome side panel when the API exists', async () => {
    const c = fakeChrome(true);
    expect(hasSidePanel()).toBe(true);
    await openPanel(7);
    expect(c.sidePanel!.open).toHaveBeenCalledWith({ windowId: 7 });
    expect(c.windows.create).not.toHaveBeenCalled();
  });

  it('Safari: opens sidepanel.html in a popup window bound to the active tab', async () => {
    const c = fakeChrome(false);
    expect(hasSidePanel()).toBe(false);
    await openPanel(7);
    expect(c.windows.create).toHaveBeenCalledTimes(1);
    const arg = (c.windows.create.mock.calls as unknown as [[{ url: string; type: string }]])[0][0];
    expect(arg.url).toBe('safari-web-extension://ABC/sidepanel.html?tabId=42');
    expect(arg.type).toBe('popup');
  });

  it('falls back to a tab when windows.create is unavailable', async () => {
    const c = fakeChrome(false);
    c.windows.create.mockRejectedValueOnce(new Error('no windows API'));
    await openPanelWindow(42);
    expect(c.tabs.create).toHaveBeenCalledWith({ url: 'safari-web-extension://ABC/sidepanel.html?tabId=42' });
  });

  it('focuses an already-open panel for the same tab instead of opening another', async () => {
    const c = fakeChrome(false);
    c.tabs.query.mockImplementation(async (q: Record<string, unknown>) => (q.url ? [{ id: 9, windowId: 3, url: 'safari-web-extension://ABC/sidepanel.html?tabId=42' }] : [{ id: 42, windowId: 7 }]));
    await openPanelWindow(42);
    expect(c.tabs.update).toHaveBeenCalledWith(9, { active: true });
    expect(c.windows.update).toHaveBeenCalledWith(3, { focused: true });
    expect(c.windows.create).not.toHaveBeenCalled();
  });
});
