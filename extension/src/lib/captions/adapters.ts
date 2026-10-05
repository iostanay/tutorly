/**
 * DOM caption adapters. Pure functions over a Document so they can be unit-tested with jsdom
 * and executed from the content script. Nothing here clicks YouTube UI — the user opens the
 * transcript panel or turns captions on themselves.
 */
import { finaliseCues, normaliseCueText, parseTimestamp } from './parse';
import { SELECTORS, queryAllFirstMatching, queryFirst } from './selectors';
import type { CaptionSource, Cue } from './types';

export interface TranscriptPanelResult {
  status: 'ok' | 'panel_closed' | 'no_segments' | 'no_transcript';
  source?: CaptionSource;
  /** Human-readable reason when status != ok */
  reason?: string;
}

/**
 * Route A: read the transcript panel the user has opened.
 * Only start times are exposed by YouTube; end = next start (or durationMs for the last cue).
 */
export function readTranscriptPanel(doc: Document, videoId: string, durationMs: number | null): TranscriptPanelResult {
  const segments = queryAllFirstMatching<HTMLElement>(doc, SELECTORS.transcriptSegment);
  if (segments.length === 0) {
    const panel = queryFirst<HTMLElement>(doc, SELECTORS.transcriptPanel);
    if (!panel) {
      // YouTube renders the (hidden) transcript panel element whenever a transcript exists.
      // No element at all means the video offers no transcript (captions disabled, live, etc.).
      return {
        status: 'no_transcript',
        reason: 'This video does not seem to offer a transcript (captions may be disabled by the uploader). You can record live captions if CC is available, or import/paste text.',
      };
    }
    const open = panel.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED';
    return {
      status: open ? 'no_segments' : 'panel_closed',
      reason: open
        ? 'The transcript panel is open but has no segments yet. Wait a moment and try again.'
        : 'Open YouTube’s transcript panel first: expand the video description and click "Show transcript".',
    };
  }
  const raw: Array<Omit<Cue, 'id' | 'index'>> = [];
  for (const seg of segments) {
    const tsEl = queryFirst<HTMLElement>(seg, SELECTORS.transcriptTimestamp);
    const textEl = queryFirst<HTMLElement>(seg, SELECTORS.transcriptText);
    const startMs = tsEl ? parseTimestamp(tsEl.textContent ?? '') : null;
    const text = normaliseCueText(textEl?.textContent ?? '');
    if (!text) continue;
    raw.push({ startMs, endMs: null, text });
  }
  // Derive end times from the next cue's start.
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i]!;
    const next = raw[i + 1];
    if (cur.startMs !== null) {
      cur.endMs = next?.startMs ?? durationMs ?? null;
      if (cur.endMs !== null && cur.endMs < cur.startMs) cur.endMs = null; // duration unknown/unreliable (e.g. ad playing)
    }
  }
  const cues = finaliseCues(raw);
  if (cues.length === 0) return { status: 'no_segments', reason: 'Transcript segments were found but contained no text.' };
  const labelEl = queryFirst<HTMLElement>(doc, SELECTORS.transcriptTrackLabel);
  const trackLabel = labelEl?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || undefined;
  return {
    status: 'ok',
    source: {
      videoId,
      sourceLanguage: null, // YouTube does not expose the code in the DOM; the backend auto-detects.
      cues,
      provenance: 'transcript_panel',
      scope: 'full',
      capturedAt: Date.now(),
      trackLabel,
    },
  };
}

/**
 * Route B: observe the live caption overlay. Returns a disposer.
 * Each distinct displayed cue is recorded with the playback time at which it appeared.
 */
export function observeLiveCaptions(
  doc: Document,
  getPositionMs: () => number | null,
  onCue: (cue: { startMs: number | null; text: string }) => void,
): () => void {
  let lastText = '';
  const read = () => {
    const parts = Array.from(doc.querySelectorAll<HTMLElement>(SELECTORS.liveCaptionSegment))
      .map((s) => normaliseCueText(s.textContent ?? ''))
      .filter(Boolean);
    const text = parts.join(' ').trim();
    if (!text || text === lastText) return;
    lastText = text;
    onCue({ startMs: getPositionMs(), text });
  };
  const observer = new MutationObserver(read);
  const target = doc.querySelector(SELECTORS.liveCaptionContainer) ?? doc.body;
  observer.observe(target, { childList: true, subtree: true, characterData: true });
  read();
  return () => observer.disconnect();
}

/** Turn an accumulated list of live cues into a CaptionSource with 'partial' scope. */
export function liveCuesToSource(
  videoId: string,
  cues: Array<{ startMs: number | null; text: string }>,
): CaptionSource {
  const raw = cues.map((c, i) => ({
    startMs: c.startMs,
    endMs: cues[i + 1]?.startMs ?? null,
    text: c.text,
  }));
  return {
    videoId,
    sourceLanguage: null,
    cues: finaliseCues(raw),
    provenance: 'live_captions',
    scope: 'partial',
    capturedAt: Date.now(),
  };
}

export function readVideoTitle(doc: Document): string {
  const el = queryFirst<HTMLElement>(doc, SELECTORS.title);
  const t = el?.textContent?.trim();
  if (t) return t.slice(0, 300);
  return doc.title.replace(/\s*-\s*YouTube\s*$/, '').trim().slice(0, 300);
}
