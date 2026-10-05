export type Provenance =
  | 'transcript_panel'
  | 'live_captions'
  | 'srt_import'
  | 'vtt_import'
  | 'pasted_text';

/**
 * full     — every cue of the video, in order, with timestamps (transcript panel, SRT/VTT)
 * partial  — only cues observed so far (live caption overlay)
 * untimed  — text with no timing information (pasted text)
 */
export type Scope = 'full' | 'partial' | 'untimed';

export interface Cue {
  id: string;
  index: number;
  startMs: number | null;
  endMs: number | null;
  text: string;
}

export interface CaptionSource {
  videoId: string | null;
  sourceLanguage: string | null;
  cues: Cue[];
  provenance: Provenance;
  scope: Scope;
  capturedAt: number;
  /** Free-form label from the source, e.g. "English (auto-generated)". Display only. */
  trackLabel?: string;
}

export const PROVENANCE_LABEL: Record<Provenance, string> = {
  transcript_panel: 'YouTube transcript panel',
  live_captions: 'Live captions (observed while playing)',
  srt_import: 'Imported SRT file',
  vtt_import: 'Imported WebVTT file',
  pasted_text: 'Pasted text',
};

export const SCOPE_LABEL: Record<Scope, string> = {
  full: 'Full transcript',
  partial: 'Partial — only cues seen so far',
  untimed: 'No timestamps',
};

export const LIMITS = {
  /** Max bytes accepted for a pasted/imported file. */
  maxImportBytes: 2 * 1024 * 1024,
  /** Max cues retained from any source. */
  maxCues: 10_000,
  /** Max characters per cue after normalisation. */
  maxCueChars: 2_000,
  /** Max characters in one translate/explain request (also enforced server-side). */
  maxRequestChars: 6_000,
} as const;
