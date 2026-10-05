import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findActiveCueIndex, importCaptions, parsePlainText } from '@/lib/captions/parse';
import type { CaptionSource, Cue } from '@/lib/captions/types';
import type { VideoState } from './useVideoContext';

export interface CaptionState {
  source: CaptionSource | null;
  status: 'idle' | 'loading' | 'error';
  message: string | null;
  liveActive: boolean;
  activeCueIndex: number;
  selection: number[]; // sorted contiguous cue indices
  selectedCues: Cue[];
  collectTranscript: () => Promise<void>;
  toggleLive: () => Promise<void>;
  importFile: (file: File) => Promise<void>;
  pasteText: (text: string) => void;
  clear: () => void;
  select: (index: number, mode: 'single' | 'range' | 'toggle') => void;
  clearSelection: () => void;
}

/**
 * Holds the caption source for the *current* video. When the video id or epoch changes the
 * source is dropped (sources from imports/paste are tied to the video they were loaded on,
 * or to no video at all).
 */
export function useCaptions(video: VideoState): CaptionState {
  const [source, setSource] = useState<CaptionSource | null>(null);
  const [status, setStatus] = useState<CaptionState['status']>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [liveActive, setLiveActive] = useState(false);
  const [selection, setSelection] = useState<number[]>([]);
  const anchorRef = useRef<number | null>(null);
  const videoId = video.context?.videoId ?? null;
  const epoch = video.context?.epoch ?? -1;
  const boundRef = useRef<{ videoId: string | null; epoch: number }>({ videoId, epoch });

  // Drop stale source on navigation.
  useEffect(() => {
    const prev = boundRef.current;
    if (prev.videoId !== videoId || (videoId !== null && prev.epoch !== epoch)) {
      boundRef.current = { videoId, epoch };
      // Keep the source only if it belongs to the video we are now on (or both are "no video").
      setSource((s) => (s && s.videoId === videoId ? s : null));
      setSelection([]);
      anchorRef.current = null;
      setLiveActive(false);
      setMessage(null);
      setStatus('idle');
    }
  }, [videoId, epoch]);

  // Poll live cues while recording.
  useEffect(() => {
    if (!liveActive) return;
    const id = setInterval(async () => {
      try {
        const r = await video.send({ type: 'GET_LIVE_CAPTIONS' }, 'LIVE_CAPTIONS');
        if (r.epoch !== (video.context?.epoch ?? -1)) return;
        if (!r.active) setLiveActive(false);
        if (r.source) setSource(r.source);
      } catch {
        setLiveActive(false);
      }
    }, 2000);
    return () => clearInterval(id);
  }, [liveActive, video]);

  const collectTranscript = useCallback(async () => {
    setStatus('loading');
    setMessage(null);
    const startEpoch = video.context?.epoch ?? -1;
    try {
      const r = await video.send({ type: 'COLLECT_TRANSCRIPT' }, 'TRANSCRIPT');
      if (r.epoch !== startEpoch) return; // navigated meanwhile
      if (r.status === 'ok' && r.source) {
        setSource(r.source);
        setSelection([]);
        setStatus('idle');
        setMessage(r.source.trackLabel ? `Track: ${r.source.trackLabel}` : null);
      } else {
        setStatus('error');
        setMessage(r.reason ?? 'Could not read the transcript.');
      }
    } catch (e) {
      setStatus('error');
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [video]);

  const toggleLive = useCallback(async () => {
    setMessage(null);
    try {
      if (liveActive) {
        const r = await video.send({ type: 'STOP_LIVE_CAPTIONS' }, 'LIVE_CAPTIONS');
        setLiveActive(false);
        if (r.source && r.source.cues.length > 0) setSource(r.source);
      } else {
        const r = await video.send({ type: 'START_LIVE_CAPTIONS' }, 'LIVE_CAPTIONS');
        setLiveActive(r.active);
        if (!r.active) setMessage('No video on this page.');
        else if (r.source) setSource(r.source);
      }
    } catch (e) {
      setStatus('error');
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [liveActive, video]);

  const importFile = useCallback(
    async (file: File) => {
      setStatus('loading');
      setMessage(null);
      try {
        const text = await file.text();
        const src = importCaptions(file.name, text, videoId);
        setSource(src);
        setSelection([]);
        setStatus('idle');
        setMessage(`Imported ${src.cues.length} cues from ${file.name}.`);
      } catch (e) {
        setStatus('error');
        setMessage(e instanceof Error ? e.message : String(e));
      }
    },
    [videoId],
  );

  const pasteText = useCallback(
    (text: string) => {
      setMessage(null);
      try {
        const cues = parsePlainText(text);
        setSource({ videoId, sourceLanguage: null, cues, provenance: 'pasted_text', scope: 'untimed', capturedAt: Date.now() });
        setSelection([]);
        setStatus('idle');
      } catch (e) {
        setStatus('error');
        setMessage(e instanceof Error ? e.message : String(e));
      }
    },
    [videoId],
  );

  const clear = useCallback(() => {
    setSource(null);
    setSelection([]);
    setMessage(null);
    setStatus('idle');
  }, []);

  const select = useCallback(
    (index: number, mode: 'single' | 'range' | 'toggle') => {
      setSelection((cur) => {
        if (mode === 'range' && anchorRef.current !== null) {
          const a = Math.min(anchorRef.current, index);
          const b = Math.max(anchorRef.current, index);
          return Array.from({ length: b - a + 1 }, (_, i) => a + i);
        }
        if (mode === 'toggle') {
          // Toggle keeps the selection contiguous: extend/shrink at the edges only.
          if (cur.includes(index)) {
            if (cur.length === 1) return [];
            if (index === cur[0]) return cur.slice(1);
            if (index === cur[cur.length - 1]) return cur.slice(0, -1);
            return [index];
          }
          if (cur.length && (index === cur[0]! - 1 || index === cur[cur.length - 1]! + 1)) {
            return [...cur, index].sort((x, y) => x - y);
          }
        }
        anchorRef.current = index;
        return [index];
      });
    },
    [],
  );

  const clearSelection = useCallback(() => {
    setSelection([]);
    anchorRef.current = null;
  }, []);

  const activeCueIndex = useMemo(() => {
    if (!source || video.currentTimeMs === null || source.scope === 'untimed' || source.videoId !== videoId) return -1;
    return findActiveCueIndex(source.cues, video.currentTimeMs);
  }, [source, video.currentTimeMs, videoId]);

  const selectedCues = useMemo(() => (source ? selection.map((i) => source.cues[i]).filter((c): c is Cue => !!c) : []), [source, selection]);

  return { source, status, message, liveActive, activeCueIndex, selection, selectedCues, collectTranscript, toggleLive, importFile, pasteText, clear, select, clearSelection };
}
