/**
 * Passage selection for "Stuck here?": either the explicit selection or a 15–30 s window
 * around the current playback position. Pure functions (unit-tested).
 */
import { findActiveCueIndex } from './captions/parse';
import type { CaptionSource, Cue } from './captions/types';

export const WINDOW_MIN_MS = 15_000;
export const WINDOW_MAX_MS = 30_000;

export interface Passage {
  cues: Cue[];
  /** Exact timestamp of the first cue; null when the source is untimed (never invented). */
  startMs: number | null;
  endMs: number | null;
  basis: 'selection' | 'current' | 'none';
}

/** Expand from the active cue until the window covers ≥15 s (capped at 30 s), never inventing time. */
export function passageAround(source: CaptionSource, positionMs: number | null): Passage {
  const cues = source.cues;
  if (cues.length === 0) return { cues: [], startMs: null, endMs: null, basis: 'none' };
  if (source.scope === 'untimed' || positionMs === null) {
    return { cues: [], startMs: null, endMs: null, basis: 'none' };
  }
  const idx = findActiveCueIndex(cues, positionMs);
  if (idx < 0) return { cues: [], startMs: null, endMs: null, basis: 'none' };
  let lo = idx;
  let hi = idx;
  const span = () => (cues[hi]!.endMs ?? cues[hi]!.startMs ?? 0) - (cues[lo]!.startMs ?? 0);
  // Prefer extending backwards (context the learner just heard), then forwards.
  while (span() < WINDOW_MIN_MS) {
    const canBack = lo > 0 && cues[lo - 1]!.startMs !== null;
    const canFwd = hi + 1 < cues.length && cues[hi + 1]!.startMs !== null;
    if (!canBack && !canFwd) break;
    const backSpan = canBack ? (cues[hi]!.endMs ?? cues[hi]!.startMs ?? 0) - (cues[lo - 1]!.startMs ?? 0) : Infinity;
    if (canBack && backSpan <= WINDOW_MAX_MS) lo--;
    else if (canFwd) {
      const fwdSpan = (cues[hi + 1]!.endMs ?? cues[hi + 1]!.startMs ?? 0) - (cues[lo]!.startMs ?? 0);
      if (fwdSpan <= WINDOW_MAX_MS) hi++;
      else break;
    } else break;
  }
  const slice = cues.slice(lo, hi + 1);
  return { cues: slice, startMs: slice[0]!.startMs, endMs: slice[slice.length - 1]!.endMs ?? slice[slice.length - 1]!.startMs, basis: 'current' };
}

export function passageFromSelection(cues: Cue[]): Passage {
  if (cues.length === 0) return { cues: [], startMs: null, endMs: null, basis: 'none' };
  const first = cues[0]!;
  const last = cues[cues.length - 1]!;
  return { cues, startMs: first.startMs, endMs: last.endMs ?? last.startMs, basis: 'selection' };
}

/** Selection wins; otherwise the current-position window. */
export function choosePassage(source: CaptionSource | null, selected: Cue[], positionMs: number | null): Passage {
  if (selected.length > 0) return passageFromSelection(selected);
  if (!source) return { cues: [], startMs: null, endMs: null, basis: 'none' };
  return passageAround(source, positionMs);
}

export function passageText(p: Passage): string {
  return p.cues.map((c) => c.text).join('\n');
}

/** Surrounding context cues (not part of the passage) for grounding. */
export function contextAround(source: CaptionSource, p: Passage, n = 4): { before: Cue[]; after: Cue[] } {
  if (p.cues.length === 0) return { before: [], after: [] };
  const first = p.cues[0]!.index;
  const last = p.cues[p.cues.length - 1]!.index;
  return { before: source.cues.slice(Math.max(0, first - n), first), after: source.cues.slice(last + 1, last + 1 + n) };
}
