/**
 * Typed, validated messages between side panel / popup, background and the YouTube content
 * script. Every inbound message is parsed with Zod before use; unknown messages are ignored.
 */
import { z } from 'zod';

import { VIDEO_ID_RE, extractVideoId } from './messages-core';

export { VIDEO_ID_RE, extractVideoId };
export const videoIdSchema = z.string().regex(VIDEO_ID_RE, 'invalid video id');

export const cueSchema = z.object({
  id: z.string().max(32),
  index: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative().nullable(),
  endMs: z.number().int().nonnegative().nullable(),
  text: z.string().max(4000),
});

export const captionSourceSchema = z.object({
  videoId: videoIdSchema.nullable(),
  sourceLanguage: z.string().max(16).nullable(),
  cues: z.array(cueSchema).max(10_000),
  provenance: z.enum(['transcript_panel', 'live_captions', 'srt_import', 'vtt_import', 'pasted_text']),
  scope: z.enum(['full', 'partial', 'untimed']),
  capturedAt: z.number(),
  trackLabel: z.string().max(80).optional(),
});

export const videoContextSchema = z.object({
  videoId: videoIdSchema.nullable(),
  title: z.string().max(300),
  url: z.string().url().max(2000),
  currentTimeMs: z.number().nonnegative().nullable(),
  durationMs: z.number().nonnegative().nullable(),
  /** True while the player shows an ad: the <video> element then belongs to the ad, not the content. */
  adPlaying: z.boolean(),
  /** Increments on every SPA navigation; the panel uses it to drop stale responses. */
  epoch: z.number().int().nonnegative(),
});
export type VideoContext = z.infer<typeof videoContextSchema>;

/** Panel → content script (via chrome.tabs.sendMessage) */
export const toContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('GET_CONTEXT') }),
  z.object({ type: z.literal('COLLECT_TRANSCRIPT') }),
  z.object({ type: z.literal('START_LIVE_CAPTIONS') }),
  z.object({ type: z.literal('STOP_LIVE_CAPTIONS') }),
  z.object({ type: z.literal('GET_LIVE_CAPTIONS') }),
  z.object({ type: z.literal('SEEK'), videoId: videoIdSchema, ms: z.number().int().nonnegative() }),
  z.object({ type: z.literal('PAUSE') }),
]);
export type ToContent = z.infer<typeof toContentSchema>;

/** Content script → panel/background (via chrome.runtime.sendMessage) */
export const fromContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CONTEXT_CHANGED'), context: videoContextSchema }),
  z.object({ type: z.literal('TIME_UPDATE'), videoId: videoIdSchema, currentTimeMs: z.number().nonnegative(), epoch: z.number().int() }),
]);
export type FromContent = z.infer<typeof fromContentSchema>;

/** Responses from the content script */
export const contentResponseSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CONTEXT'), context: videoContextSchema }),
  z.object({ type: z.literal('TRANSCRIPT'), status: z.enum(['ok', 'panel_closed', 'no_segments', 'no_transcript', 'no_video']), source: captionSourceSchema.optional(), reason: z.string().optional(), epoch: z.number().int() }),
  z.object({ type: z.literal('LIVE_CAPTIONS'), source: captionSourceSchema.nullable(), active: z.boolean(), epoch: z.number().int() }),
  z.object({ type: z.literal('OK') }),
  z.object({ type: z.literal('ERROR'), message: z.string() }),
]);
export type ContentResponse = z.infer<typeof contentResponseSchema>;

/** Panel/popup → background */
export const toBackgroundSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('OPEN_VIDEO_AT'), videoId: videoIdSchema, ms: z.number().int().nonnegative() }),
  z.object({ type: z.literal('OPEN_SIDE_PANEL') }),
]);
export type ToBackground = z.infer<typeof toBackgroundSchema>;

export function safeParse<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const r = schema.safeParse(value);
  return r.success ? r.data : null;
}

/** Only ever build YouTube URLs from a validated video id + integer seconds. */
export function buildWatchUrl(videoId: string, ms: number): string {
  videoIdSchema.parse(videoId);
  const secs = Math.max(0, Math.floor(ms / 1000));
  return `https://www.youtube.com/watch?v=${videoId}&t=${secs}s`;
}
