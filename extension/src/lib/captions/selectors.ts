/**
 * YouTube DOM selectors. These are the fragile part of the product; keep every selector here.
 * Each entry lists the layout generation it was verified against (see ARCHITECTURE.md §1).
 */
export const SELECTORS = {
  video: 'video.html5-main-video',
  /** The player root carries class "ad-showing" while an ad plays (verified 2026-10-05). */
  player: '#movie_player',
  adShowingClass: 'ad-showing',
  /** Transcript panel segment hosts. 2026-10 layout first, pre-2025 Polymer layout second. */
  transcriptSegment: ['transcript-segment-view-model', 'ytd-transcript-segment-renderer'],
  transcriptTimestamp: ['.ytwTranscriptSegmentViewModelTimestamp', '.segment-timestamp'],
  transcriptText: ['.ytAttributedStringHost', '.segment-text', 'yt-formatted-string.segment-text'],
  /** Footer that shows the track language, e.g. "English (auto-generated)" */
  transcriptTrackLabel: [
    'ytd-transcript-footer-renderer tp-yt-paper-dropdown-menu',
    'ytd-transcript-footer-renderer',
    '.ytwTranscriptFooterViewModelHost',
  ],
  /** The engagement panel that hosts the transcript (open state detection) */
  transcriptPanel: [
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]',
    'ytd-engagement-panel-section-list-renderer[target-id="PAmodern_transcript_view"]',
  ],
  /** Live caption overlay segments inside the player */
  liveCaptionSegment: '.ytp-caption-segment',
  liveCaptionContainer: '.ytp-caption-window-container',
  title: ['h1.ytd-watch-metadata yt-formatted-string', 'h1.ytd-watch-metadata', '#title h1', 'h1'],
} as const;

export function queryFirst<T extends Element = Element>(root: ParentNode, selectors: readonly string[]): T | null {
  for (const s of selectors) {
    const el = root.querySelector<T>(s);
    if (el) return el;
  }
  return null;
}

export function queryAllFirstMatching<T extends Element = Element>(root: ParentNode, selectors: readonly string[]): T[] {
  for (const s of selectors) {
    const list = root.querySelectorAll<T>(s);
    if (list.length > 0) return Array.from(list);
  }
  return [];
}
