import { describe, expect, it } from 'vitest';
import { looksLikeCode, pickVoice, speakableText } from '@/lib/speech';

describe('speakableText', () => {
  it('drops inline and fenced code so the voice never reads Python syntax', () => {
    const t = 'একটি লুপ `for i in range(3)` তিনবার চলে।\n```python\nfor i in range(3):\n    print(i)\n```\nশেষ।';
    const out = speakableText(t);
    expect(out).not.toMatch(/range|print/);
    expect(out).toMatch(/একটি লুপ/);
    expect(out).toMatch(/শেষ।/);
  });
  it('drops indented code lines but keeps prose', () => {
    expect(speakableText('Try this:\n    x = 5\nThen x is five.')).toBe('Try this:\nThen x is five.');
  });
  it('drops bare code lines even after a provider tag, keeps Bengali prose with "=" in words', () => {
    expect(looksLikeCode('[FIXTURE] for i in range(3): print(i)')).toBe(true);
    expect(looksLikeCode('x = 5')).toBe(true);
    expect(looksLikeCode('print(total)')).toBe(true);
    expect(looksLikeCode('range মানে একটি সংখ্যার ধারা।')).toBe(false);
    expect(looksLikeCode('For loops repeat a block.')).toBe(false);
    expect(looksLikeCode('if the condition is true, it runs')).toBe(false);
    expect(speakableText('[FIXTURE] A simple explanation.\n[FIXTURE] for i in range(3): print(i)')).toBe('[FIXTURE] A simple explanation.');
  });
  it('returns empty for code-only text', () => {
    expect(speakableText('`print(1)`')).toBe('');
  });
});

describe('pickVoice', () => {
  const voices = [
    { lang: 'en-US', name: 'Samantha', localService: true, default: true },
    { lang: 'bn-IN', name: 'Lekha', localService: true },
    { lang: 'bn-BD', name: 'Remote Bangla', localService: false },
    { lang: 'hi-IN', name: 'Lekha Hindi', localService: true },
    { lang: 'ur-PK', name: 'Urdu', localService: false },
  ];
  it('prefers an exact locale match (registry: bn → bn-BD), then a local voice in the same language', () => {
    expect(pickVoice(voices, 'bn')?.name).toBe('Remote Bangla');
    const noExact = voices.filter((v) => v.lang !== 'bn-BD');
    expect(pickVoice(noExact, 'bn')?.name).toBe('Lekha');
  });
  it('never falls back to English for a language with no voice', () => {
    expect(pickVoice(voices, 'ta')).toBeNull();
    expect(pickVoice(voices, 'ja')).toBeNull();
  });
  it('matches by language prefix when the locale differs', () => {
    expect(pickVoice(voices, 'ur')?.lang).toBe('ur-PK');
    expect(pickVoice(voices, 'hi')?.name).toBe('Lekha Hindi');
  });
  it('is case/underscore tolerant', () => {
    expect(pickVoice([{ lang: 'BN_in', name: 'x' }], 'bn')?.name).toBe('x');
  });
});
