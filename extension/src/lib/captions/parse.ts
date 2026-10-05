import { type CaptionSource, type Cue, LIMITS } from './types';

export class CaptionParseError extends Error {
  constructor(
    message: string,
    public readonly code: 'EMPTY' | 'TOO_LARGE' | 'MALFORMED' | 'NO_CUES',
  ) {
    super(message);
    this.name = 'CaptionParseError';
  }
}

/** Normalise whitespace inside a cue without touching non-Latin text. */
export function normaliseCueText(raw: string): string {
  return raw
    .replace(/\r/g, '')
    .replace(/<[^>]+>/g, '') // strip <i>, <c.colour>, <00:00:01.000> inline tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, LIMITS.maxCueChars);
}

/** Parse "HH:MM:SS,mmm" / "HH:MM:SS.mmm" / "MM:SS.mmm" / "M:SS" into ms. Returns null if invalid. */
export function parseTimestamp(ts: string): number | null {
  const m = ts.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const s = Number(m[3]);
  const frac = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  if (min > 59 || s > 59) return null;
  return ((h * 60 + min) * 60 + s) * 1000 + frac;
}

export function formatTimestamp(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`;
}

function assertSize(text: string) {
  if (!text || !text.trim()) throw new CaptionParseError('The file or text is empty.', 'EMPTY');
  if (new TextEncoder().encode(text).byteLength > LIMITS.maxImportBytes) {
    throw new CaptionParseError(
      `Input is larger than ${Math.round(LIMITS.maxImportBytes / 1024 / 1024)} MB.`,
      'TOO_LARGE',
    );
  }
}

/**
 * Finalise a cue list: sort by start, drop exact duplicates (same start+text), renumber.
 * Order is stable for cues without timing.
 */
export function finaliseCues(cues: Array<Omit<Cue, 'id' | 'index'>>): Cue[] {
  const seen = new Set<string>();
  const timed = cues.every((c) => c.startMs !== null);
  const sorted = timed ? [...cues].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0)) : cues;
  const out: Cue[] = [];
  for (const c of sorted) {
    if (!c.text) continue;
    const key = `${c.startMs ?? 'u'}|${c.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: `c${out.length}`, index: out.length, ...c });
    if (out.length >= LIMITS.maxCues) break;
  }
  return out;
}

const TIMING_LINE = /^\s*(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/;

/** Parse SubRip (.srt). Lenient about missing sequence numbers and CRLF. */
export function parseSrt(text: string): Cue[] {
  assertSize(text);
  const body = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!body.includes('-->')) throw new CaptionParseError('No SRT timing lines ("-->") found.', 'MALFORMED');
  const blocks = body.split(/\n{2,}/);
  const cues: Array<Omit<Cue, 'id' | 'index'>> = [];
  let malformed = 0;
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    let i = 0;
    if (/^\d+$/.test(lines[0]!.trim()) && lines.length > 1 && TIMING_LINE.test(lines[1]!)) i = 1;
    const timing = lines[i]?.match(TIMING_LINE);
    if (!timing) {
      malformed++;
      continue;
    }
    const start = parseTimestamp(timing[1]!);
    const end = parseTimestamp(timing[2]!);
    if (start === null || end === null || end < start) {
      malformed++;
      continue;
    }
    const cueText = normaliseCueText(lines.slice(i + 1).join('\n'));
    if (cueText) cues.push({ startMs: start, endMs: end, text: cueText });
  }
  if (cues.length === 0) throw new CaptionParseError(`No valid cues (${malformed} malformed blocks).`, 'NO_CUES');
  return finaliseCues(cues);
}

/** Parse WebVTT (.vtt). Skips NOTE/STYLE/REGION blocks; ignores cue settings. */
export function parseVtt(text: string): Cue[] {
  assertSize(text);
  const body = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!/^WEBVTT/.test(body.trimStart())) throw new CaptionParseError('Missing "WEBVTT" header.', 'MALFORMED');
  const blocks = body.split(/\n{2,}/).slice(1);
  const cues: Array<Omit<Cue, 'id' | 'index'>> = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[0]!)) continue;
    let i = 0;
    if (!TIMING_LINE.test(lines[0]!) && lines.length > 1 && TIMING_LINE.test(lines[1]!)) i = 1; // cue identifier
    const timing = lines[i]?.match(TIMING_LINE);
    if (!timing) continue;
    const start = parseTimestamp(timing[1]!);
    const end = parseTimestamp(timing[2]!);
    if (start === null || end === null || end < start) continue;
    const cueText = normaliseCueText(lines.slice(i + 1).join('\n'));
    if (cueText) cues.push({ startMs: start, endMs: end, text: cueText });
  }
  if (cues.length === 0) throw new CaptionParseError('No valid cues found in the WebVTT file.', 'NO_CUES');
  return finaliseCues(cues);
}

/**
 * Plain pasted text: split into paragraph/sentence-sized cues with NO timing.
 * We never invent timestamps.
 */
export function parsePlainText(text: string): Cue[] {
  assertSize(text);
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}|\n(?=\S)/)
    .map((p) => normaliseCueText(p))
    .filter(Boolean);
  if (paragraphs.length === 0) throw new CaptionParseError('No text found.', 'NO_CUES');
  return finaliseCues(paragraphs.map((p) => ({ startMs: null, endMs: null, text: p })));
}

export function detectFormat(filename: string, content: string): 'srt' | 'vtt' | 'text' {
  const ext = filename.toLowerCase().split('.').pop();
  if (ext === 'vtt' || /^﻿?WEBVTT/.test(content)) return 'vtt';
  if (ext === 'srt' || /-->\s*\d/.test(content)) return 'srt';
  return 'text';
}

export function importCaptions(
  filename: string,
  content: string,
  videoId: string | null,
): CaptionSource {
  const format = detectFormat(filename, content);
  const capturedAt = Date.now();
  if (format === 'srt') return { videoId, sourceLanguage: null, cues: parseSrt(content), provenance: 'srt_import', scope: 'full', capturedAt };
  if (format === 'vtt') return { videoId, sourceLanguage: null, cues: parseVtt(content), provenance: 'vtt_import', scope: 'full', capturedAt };
  return { videoId, sourceLanguage: null, cues: parsePlainText(content), provenance: 'pasted_text', scope: 'untimed', capturedAt };
}

/** Find the cue active at a playback position (binary search; cues sorted by start). */
export function findActiveCueIndex(cues: Cue[], positionMs: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = cues[mid]!.startMs;
    if (start === null) return -1;
    if (start <= positionMs) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (best === -1) return -1;
  const end = cues[best]!.endMs;
  if (end !== null && positionMs > end && best + 1 < cues.length) return best; // between cues: keep last
  return best;
}
