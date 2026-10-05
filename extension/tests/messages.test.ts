import { describe, expect, it } from 'vitest';
import { buildWatchUrl, extractVideoId, safeParse, toContentSchema } from '@/lib/messages';

describe('extractVideoId', () => {
  it('accepts watch, shorts, embed and mobile URLs', () => {
    expect(extractVideoId('https://www.youtube.com/watch?v=rfscVS0vtbw&t=10s')).toBe('rfscVS0vtbw');
    expect(extractVideoId('https://m.youtube.com/watch?v=rfscVS0vtbw')).toBe('rfscVS0vtbw');
    expect(extractVideoId('https://www.youtube.com/shorts/rfscVS0vtbw')).toBe('rfscVS0vtbw');
    expect(extractVideoId('https://www.youtube.com/embed/rfscVS0vtbw')).toBe('rfscVS0vtbw');
  });
  it('rejects other hosts, playlists and malformed ids', () => {
    expect(extractVideoId('https://evil.example/watch?v=rfscVS0vtbw')).toBeNull();
    expect(extractVideoId('https://www.youtube.com/playlist?list=PL123')).toBeNull();
    expect(extractVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(extractVideoId('https://www.youtube.com/')).toBeNull();
    expect(extractVideoId('not a url')).toBeNull();
  });
});

describe('buildWatchUrl', () => {
  it('builds only youtube.com URLs from validated ids', () => {
    expect(buildWatchUrl('rfscVS0vtbw', 61500)).toBe('https://www.youtube.com/watch?v=rfscVS0vtbw&t=61s');
    expect(() => buildWatchUrl('javascript:alert(1)', 0)).toThrow();
    expect(() => buildWatchUrl('../../etc', 0)).toThrow();
  });
});

describe('message validation', () => {
  it('rejects unknown and malformed messages', () => {
    expect(safeParse(toContentSchema, { type: 'EVIL' })).toBeNull();
    expect(safeParse(toContentSchema, { type: 'SEEK', videoId: 'x', ms: 1 })).toBeNull();
    expect(safeParse(toContentSchema, { type: 'SEEK', videoId: 'rfscVS0vtbw', ms: -1 })).toBeNull();
    expect(safeParse(toContentSchema, { type: 'SEEK', videoId: 'rfscVS0vtbw', ms: 1000 })).toEqual({ type: 'SEEK', videoId: 'rfscVS0vtbw', ms: 1000 });
    expect(safeParse(toContentSchema, null)).toBeNull();
    expect(safeParse(toContentSchema, 'GET_CONTEXT')).toBeNull();
  });
});
