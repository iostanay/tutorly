import { liveCuesToSource, observeLiveCaptions, readTranscriptPanel, readVideoTitle } from '@/lib/captions/adapters';
import { SELECTORS } from '@/lib/captions/selectors';
import { LIMITS } from '@/lib/captions/types';
import { type ContentResponse, type VideoContext, extractVideoId, safeParse, toContentSchema } from '@/lib/messages';

/**
 * Narrow content script for youtube.com. Runs in the isolated world: it reads DOM the user
 * can already see and the <video> element; it never injects page scripts or clicks YouTube
 * UI on the user's behalf.
 */
export default defineContentScript({
  matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    let epoch = 0;
    let currentVideoId: string | null = extractVideoId(location.href);
    let video: HTMLVideoElement | null = null;
    let liveStop: (() => void) | null = null;
    let liveCues: Array<{ startMs: number | null; text: string }> = [];
    let liveVideoId: string | null = null;
    let lastTimeSent = -1;

    const getVideo = (): HTMLVideoElement | null => {
      if (!video || !video.isConnected) video = document.querySelector<HTMLVideoElement>(SELECTORS.video);
      return video;
    };
    const positionMs = (): number | null => {
      const v = getVideo();
      return v && Number.isFinite(v.currentTime) ? Math.round(v.currentTime * 1000) : null;
    };
    const adPlaying = (): boolean => document.querySelector(SELECTORS.player)?.classList.contains(SELECTORS.adShowingClass) ?? false;
    const durationMs = (): number | null => {
      if (adPlaying()) return null; // the <video> element currently carries the ad's duration
      const v = getVideo();
      return v && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null;
    };

    const context = (): VideoContext => ({
      videoId: currentVideoId,
      title: currentVideoId ? readVideoTitle(document) : '',
      url: location.href.slice(0, 2000),
      currentTimeMs: adPlaying() ? null : positionMs(),
      durationMs: durationMs(),
      adPlaying: adPlaying(),
      epoch,
    });

    const broadcast = (payload: unknown) => {
      chrome.runtime.sendMessage(payload).catch(() => {
        /* no listener (panel closed) — fine */
      });
    };

    const stopLive = () => {
      liveStop?.();
      liveStop = null;
    };

    /** Called on every SPA navigation. Clears everything tied to the previous video. */
    const onNavigate = () => {
      const next = extractVideoId(location.href);
      if (next === currentVideoId) return;
      epoch++;
      currentVideoId = next;
      video = null;
      lastTimeSent = -1;
      stopLive();
      liveCues = [];
      liveVideoId = null;
      // Title renders slightly after yt-navigate-finish; send now and again shortly after.
      broadcast({ type: 'CONTEXT_CHANGED', context: context() });
      setTimeout(() => broadcast({ type: 'CONTEXT_CHANGED', context: context() }), 1200);
    };
    document.addEventListener('yt-navigate-finish', onNavigate);
    document.addEventListener('yt-page-data-updated', onNavigate);
    window.addEventListener('popstate', onNavigate);

    // Throttled playback position for cue sync (1 Hz, only while a panel may be listening).
    const timeTimer = window.setInterval(() => {
      const v = getVideo();
      if (!v || !currentVideoId || v.paused || adPlaying()) return;
      const ms = Math.round(v.currentTime * 1000);
      if (Math.abs(ms - lastTimeSent) < 900) return;
      lastTimeSent = ms;
      broadcast({ type: 'TIME_UPDATE', videoId: currentVideoId, currentTimeMs: ms, epoch });
    }, 1000);

    const startLive = (): boolean => {
      if (!currentVideoId) return false;
      if (liveStop && liveVideoId === currentVideoId) return true;
      stopLive();
      liveCues = [];
      liveVideoId = currentVideoId;
      liveStop = observeLiveCaptions(document, positionMs, (cue) => {
        if (liveCues.length >= LIMITS.maxCues || adPlaying()) return;
        liveCues.push(cue);
      });
      return true;
    };

    chrome.runtime.onMessage.addListener((raw, sender, sendResponse: (r: ContentResponse) => void) => {
      if (sender.id !== chrome.runtime.id) return;
      const msg = safeParse(toContentSchema, raw);
      if (!msg) return;
      switch (msg.type) {
        case 'GET_CONTEXT':
          sendResponse({ type: 'CONTEXT', context: context() });
          return;
        case 'COLLECT_TRANSCRIPT': {
          if (!currentVideoId) {
            sendResponse({ type: 'TRANSCRIPT', status: 'no_video', reason: 'No video on this page.', epoch });
            return;
          }
          const r = readTranscriptPanel(document, currentVideoId, durationMs());
          sendResponse({ type: 'TRANSCRIPT', status: r.status, source: r.source, reason: r.reason, epoch });
          return;
        }
        case 'START_LIVE_CAPTIONS': {
          const ok = startLive();
          sendResponse({ type: 'LIVE_CAPTIONS', active: ok, source: ok && currentVideoId ? liveCuesToSource(currentVideoId, liveCues) : null, epoch });
          return;
        }
        case 'STOP_LIVE_CAPTIONS':
          stopLive();
          sendResponse({ type: 'LIVE_CAPTIONS', active: false, source: liveVideoId ? liveCuesToSource(liveVideoId, liveCues) : null, epoch });
          return;
        case 'GET_LIVE_CAPTIONS':
          sendResponse({ type: 'LIVE_CAPTIONS', active: !!liveStop, source: liveVideoId ? liveCuesToSource(liveVideoId, liveCues) : null, epoch });
          return;
        case 'PAUSE': {
          // Used before reading an explanation aloud so two audio streams never overlap.
          const v = getVideo();
          if (v && !v.paused) v.pause();
          sendResponse({ type: 'OK' });
          return;
        }
        case 'SEEK': {
          if (msg.videoId !== currentVideoId) {
            sendResponse({ type: 'ERROR', message: 'This tab is showing a different video.' });
            return;
          }
          const v = getVideo();
          if (!v) {
            sendResponse({ type: 'ERROR', message: 'Video element not found.' });
            return;
          }
          if (adPlaying()) {
            sendResponse({ type: 'ERROR', message: 'An ad is playing. Try the timestamp again when it finishes.' });
            return;
          }
          v.currentTime = msg.ms / 1000;
          if (v.paused) v.play().catch(() => {});
          sendResponse({ type: 'OK' });
          return;
        }
      }
    });

    // Clean up if the extension is reloaded/updated while the page stays open
    // (chrome.runtime.id becomes undefined when the context is invalidated).
    const cleanup = () => {
      clearInterval(timeTimer);
      clearInterval(healthTimer);
      stopLive();
      document.removeEventListener('yt-navigate-finish', onNavigate);
      document.removeEventListener('yt-page-data-updated', onNavigate);
      window.removeEventListener('popstate', onNavigate);
    };
    const healthTimer = window.setInterval(() => {
      if (!chrome.runtime?.id) cleanup();
    }, 5000);
    window.addEventListener('pagehide', cleanup, { once: true });

    broadcast({ type: 'CONTEXT_CHANGED', context: context() });
  },
});
