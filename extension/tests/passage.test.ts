import { describe, expect, it } from 'vitest';
import { parsePlainText, parseSrt } from '@/lib/captions/parse';
import type { CaptionSource } from '@/lib/captions/types';
import { WINDOW_MAX_MS, WINDOW_MIN_MS, choosePassage, contextAround, passageAround, passageFromSelection } from '@/lib/passage';

function srt(n: number, step = 5): string {
  let out = '';
  for (let i = 0; i < n; i++) {
    const s = i * step;
    const f = (x: number) => `00:${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')},000`;
    out += `${i + 1}\n${f(s)} --> ${f(s + step)}\nline ${i}\n\n`;
  }
  return out;
}
const timed: CaptionSource = { videoId: 'rfscVS0vtbw', sourceLanguage: 'en', cues: parseSrt(srt(40)), provenance: 'transcript_panel', scope: 'full', capturedAt: 0 };
const untimed: CaptionSource = { videoId: null, sourceLanguage: null, cues: parsePlainText('a\n\nb\n\nc'), provenance: 'pasted_text', scope: 'untimed', capturedAt: 0 };

describe('passageAround', () => {
  it('builds a 15–30 s window around the current cue, preferring context just heard', () => {
    const p = passageAround(timed, 100_000); // cue 20 (100–105 s)
    expect(p.basis).toBe('current');
    const span = p.endMs! - p.startMs!;
    expect(span).toBeGreaterThanOrEqual(WINDOW_MIN_MS);
    expect(span).toBeLessThanOrEqual(WINDOW_MAX_MS);
    expect(p.cues.some((c) => c.text === 'line 20')).toBe(true);
    expect(p.cues[0]!.startMs).toBeLessThanOrEqual(100_000);
    expect(p.startMs).toBe(p.cues[0]!.startMs); // exact source timestamp, not invented
  });
  it('clamps at the start and end of the transcript', () => {
    expect(passageAround(timed, 0).cues[0]!.index).toBe(0);
    const tail = passageAround(timed, 199_000);
    expect(tail.cues[tail.cues.length - 1]!.index).toBe(39);
  });
  it('never invents timestamps for untimed text', () => {
    const p = passageAround(untimed, 12_000);
    expect(p.basis).toBe('none');
    expect(p.startMs).toBeNull();
    expect(choosePassage(untimed, [], 12_000).cues).toEqual([]);
    const sel = passageFromSelection(untimed.cues.slice(0, 2));
    expect(sel.startMs).toBeNull();
    expect(sel.endMs).toBeNull();
    expect(sel.basis).toBe('selection');
  });
  it('explicit selection wins over the playhead', () => {
    const p = choosePassage(timed, timed.cues.slice(3, 6), 150_000);
    expect(p.basis).toBe('selection');
    expect(p.startMs).toBe(15_000);
    expect(p.endMs).toBe(30_000);
  });
  it('returns nothing without a position or source', () => {
    expect(passageAround(timed, null).basis).toBe('none');
    expect(choosePassage(null, [], 10).basis).toBe('none');
  });
  it('provides surrounding context that excludes the passage', () => {
    const p = choosePassage(timed, timed.cues.slice(10, 12), null);
    const ctx = contextAround(timed, p, 2);
    expect(ctx.before.map((c) => c.index)).toEqual([8, 9]);
    expect(ctx.after.map((c) => c.index)).toEqual([12, 13]);
  });
});
