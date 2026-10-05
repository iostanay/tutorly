import { useCallback, useEffect, useRef, useState } from 'react';
import { type ContentResponse, type ToContent, type VideoContext, contentResponseSchema, fromContentSchema, safeParse } from '@/lib/messages';

export interface VideoState {
  tabId: number | null;
  context: VideoContext | null;
  /** True when the active tab is a youtube.com page with our content script. */
  isYouTube: boolean;
  currentTimeMs: number | null;
  send: <T extends ContentResponse['type']>(msg: ToContent, expect: T) => Promise<Extract<ContentResponse, { type: T }>>;
  refresh: () => void;
}

const YT_RE = /^https:\/\/(www|m)\.youtube\.com\//;

async function activeTab(): Promise<chrome.tabs.Tab | null> {
  // Automated tests open sidepanel.html as a normal tab and pass ?tabId=<youtube tab id>.
  // Harmless in production: only extension pages can set their own URL.
  const forced = new URLSearchParams(location.search).get('tabId');
  if (forced && /^\d+$/.test(forced)) {
    try {
      return await chrome.tabs.get(Number(forced));
    } catch {
      return null;
    }
  }
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0] ?? null;
}

/**
 * Tracks the active tab's video context. Listens for CONTEXT_CHANGED (SPA navigation),
 * TIME_UPDATE, and tab activation/URL changes. Context from a different epoch is ignored.
 */
export function useVideoContext(): VideoState {
  const [tabId, setTabId] = useState<number | null>(null);
  const [context, setContext] = useState<VideoContext | null>(null);
  const [isYouTube, setIsYouTube] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState<number | null>(null);
  const tabIdRef = useRef<number | null>(null);

  const send = useCallback(
    async <T extends ContentResponse['type']>(msg: ToContent, expect: T): Promise<Extract<ContentResponse, { type: T }>> => {
      const id = tabIdRef.current;
      if (id === null) throw new Error('No active tab');
      let raw: unknown;
      try {
        raw = await chrome.tabs.sendMessage(id, msg);
      } catch {
        throw new Error('Tutorly is not running on this tab yet. Reload the YouTube page and try again.');
      }
      const parsed = safeParse(contentResponseSchema, raw);
      if (!parsed) throw new Error('Unexpected response from the page.');
      if (parsed.type === 'ERROR') throw new Error(parsed.message);
      if (parsed.type !== expect) throw new Error('Unexpected response type.');
      return parsed as Extract<ContentResponse, { type: T }>;
    },
    [],
  );

  const refresh = useCallback(() => {
    activeTab().then(async (tab) => {
      const id = tab?.id ?? null;
      tabIdRef.current = id;
      setTabId(id);
      // tab.url is only visible for hosts we have permission for (youtube.com via content
      // script matches). If it is undefined we still probe the content script.
      const maybeYt = tab?.url === undefined || YT_RE.test(tab.url);
      if (!maybeYt || id === null) {
        setIsYouTube(false);
        setContext(null);
        setCurrentTimeMs(null);
        return;
      }
      try {
        const r = await send({ type: 'GET_CONTEXT' }, 'CONTEXT');
        setIsYouTube(true);
        setContext(r.context);
        setCurrentTimeMs(r.context.currentTimeMs);
      } catch {
        setIsYouTube(false);
        setContext(null);
      }
    });
  }, [send]);

  useEffect(() => {
    refresh();
    const onMsg = (raw: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.id !== chrome.runtime.id || sender.tab?.id !== tabIdRef.current) return;
      const msg = safeParse(fromContentSchema, raw);
      if (!msg) return;
      if (msg.type === 'CONTEXT_CHANGED') {
        setContext(msg.context);
        setCurrentTimeMs(msg.context.currentTimeMs);
      } else if (msg.type === 'TIME_UPDATE') {
        setContext((c) => (c && c.videoId === msg.videoId && c.epoch === msg.epoch ? c : c));
        setCurrentTimeMs(msg.currentTimeMs);
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    const onActivated = () => refresh();
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabIdRef.current && (info.url || info.status === 'complete')) refresh();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.windows.onFocusChanged.addListener(onActivated);
    return () => {
      chrome.runtime.onMessage.removeListener(onMsg);
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.windows.onFocusChanged.removeListener(onActivated);
    };
  }, [refresh]);

  return { tabId, context, isYouTube, currentTimeMs, send, refresh };
}
