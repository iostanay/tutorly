import { describe, expect, it } from 'vitest';
import { CaptionParseError, detectFormat, findActiveCueIndex, formatTimestamp, importCaptions, parsePlainText, parseSrt, parseTimestamp, parseVtt } from '@/lib/captions/parse';
import { LIMITS } from '@/lib/captions/types';

describe('parseTimestamp', () => {
  it('parses SRT and VTT forms', () => {
    expect(parseTimestamp('00:01:02,345')).toBe(62345);
    expect(parseTimestamp('00:01:02.345')).toBe(62345);
    expect(parseTimestamp('01:02.5')).toBe(62500);
    expect(parseTimestamp('1:02')).toBe(62000);
    expect(parseTimestamp('1:02:03')).toBe(3723000);
  });
  it('rejects garbage', () => {
    expect(parseTimestamp('abc')).toBeNull();
    expect(parseTimestamp('00:99:00,000')).toBeNull();
    expect(parseTimestamp('')).toBeNull();
  });
  it('formats back', () => {
    expect(formatTimestamp(62345)).toBe('1:02');
    expect(formatTimestamp(3723000)).toBe('1:02:03');
    expect(formatTimestamp(0)).toBe('0:00');
  });
});

const SRT = `1
00:00:00,000 --> 00:00:02,500
Hello <i>world</i>

2
00:00:02,500 --> 00:00:05,000
Second line
continues here

3
00:00:02,500 --> 00:00:05,000
Second line
continues here

broken block without timing

4
00:00:06,000 --> 00:00:05,000
end before start
`;

describe('parseSrt', () => {
  it('parses multiline cues, strips tags, drops duplicates and malformed blocks', () => {
    const cues = parseSrt(SRT);
    expect(cues.map((c) => c.text)).toEqual(['Hello world', 'Second line continues here']);
    expect(cues[0]).toMatchObject({ id: 'c0', index: 0, startMs: 0, endMs: 2500 });
    expect(cues[1]).toMatchObject({ startMs: 2500, endMs: 5000 });
  });
  it('handles CRLF and BOM', () => {
    const cues = parseSrt('﻿1\r\n00:00:00,000 --> 00:00:01,000\r\nHi\r\n');
    expect(cues).toHaveLength(1);
  });
  it('sorts by start time', () => {
    const cues = parseSrt('1\n00:00:05,000 --> 00:00:06,000\nB\n\n2\n00:00:01,000 --> 00:00:02,000\nA\n');
    expect(cues.map((c) => c.text)).toEqual(['A', 'B']);
  });
  it('errors on empty / no cues / too large', () => {
    expect(() => parseSrt('')).toThrow(CaptionParseError);
    expect(() => parseSrt('just text')).toThrowError(/-->/);
    expect(() => parseSrt('1\n00:00:00,000 --> 00:00:01,000\n\n')).toThrow(/No valid cues/);
    expect(() => parseSrt('x'.repeat(LIMITS.maxImportBytes + 1))).toThrow(/larger than/);
  });
});

const VTT = `WEBVTT

NOTE this is a comment

STYLE
::cue { color: red }

intro
00:00.000 --> 00:02.000 align:start
<c.yellow>Hello</c> &amp; welcome

00:02.000 --> 00:04.000
ありがとう ございます
`;

describe('parseVtt', () => {
  it('parses WebVTT with headers, notes, styles, ids and settings', () => {
    const cues = parseVtt(VTT);
    expect(cues.map((c) => c.text)).toEqual(['Hello & welcome', 'ありがとう ございます']);
    expect(cues[1]!.startMs).toBe(2000);
  });
  it('requires the WEBVTT header', () => {
    expect(() => parseVtt('00:00.000 --> 00:01.000\nx')).toThrow(/WEBVTT/);
  });
});

describe('parsePlainText', () => {
  it('splits paragraphs and never invents timing', () => {
    const cues = parsePlainText('First para\nmore of it\n\nSecond para  with   spaces');
    expect(cues).toHaveLength(3);
    expect(cues.every((c) => c.startMs === null && c.endMs === null)).toBe(true);
    expect(cues[2]!.text).toBe('Second para with spaces');
  });
  it('keeps Unicode intact', () => {
    const cues = parsePlainText('বাংলা পাঠ\nहिन्दी पाठ');
    expect(cues.map((c) => c.text)).toEqual(['বাংলা পাঠ', 'हिन्दी पाठ']);
  });
});

describe('importCaptions / detectFormat', () => {
  it('detects by extension and content', () => {
    expect(detectFormat('a.srt', '')).toBe('srt');
    expect(detectFormat('a.VTT', '')).toBe('vtt');
    expect(detectFormat('a.txt', 'WEBVTT\n')).toBe('vtt');
    expect(detectFormat('a.txt', '1\n00:00:00,000 --> 00:00:01,000\nx')).toBe('srt');
    expect(detectFormat('a.txt', 'plain')).toBe('text');
  });
  it('labels provenance and scope', () => {
    expect(importCaptions('x.srt', SRT, 'dQw4w9WgXcQ')).toMatchObject({ provenance: 'srt_import', scope: 'full', videoId: 'dQw4w9WgXcQ' });
    expect(importCaptions('x.txt', 'hello', null)).toMatchObject({ provenance: 'pasted_text', scope: 'untimed', videoId: null });
  });
});

describe('findActiveCueIndex', () => {
  const cues = parseSrt('1\n00:00:00,000 --> 00:00:02,000\nA\n\n2\n00:00:02,000 --> 00:00:04,000\nB\n\n3\n00:00:10,000 --> 00:00:12,000\nC\n');
  it('finds the cue at a position', () => {
    expect(findActiveCueIndex(cues, 0)).toBe(0);
    expect(findActiveCueIndex(cues, 2500)).toBe(1);
    expect(findActiveCueIndex(cues, 7000)).toBe(1); // gap: keeps last
    expect(findActiveCueIndex(cues, 11000)).toBe(2);
  });
  it('returns -1 for untimed cues', () => {
    expect(findActiveCueIndex(parsePlainText('a\n\nb'), 1000)).toBe(-1);
  });
});
