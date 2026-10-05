import { describe, expect, it } from 'vitest';
import { liveCuesToSource, observeLiveCaptions, readTranscriptPanel, readVideoTitle } from '@/lib/captions/adapters';

/** Markup captured from the live youtube.com watch page on 2026-10-05 (new layout). */
const NEW_LAYOUT = `
<ytd-engagement-panel-section-list-renderer target-id="PAmodern_transcript_view">
<div>
<transcript-segment-view-model class="ytwTranscriptSegmentViewModelHost">
  <div aria-hidden="true" class="ytwTranscriptSegmentViewModelTimestamp">0:00</div>
  <div class="ytwTranscriptSegmentViewModelTimestampA11yLabel">0 seconds</div>
  <span class="ytAttributedStringHost" role="text">In this course, I'm going to teach you everything</span>
</transcript-segment-view-model>
<transcript-segment-view-model class="ytwTranscriptSegmentViewModelHost">
  <div aria-hidden="true" class="ytwTranscriptSegmentViewModelTimestamp">0:10</div>
  <div class="ytwTranscriptSegmentViewModelTimestampA11yLabel">10 seconds</div>
  <span class="ytAttributedStringHost" role="text">one of the most sought after for jobs.</span>
</transcript-segment-view-model>
<transcript-segment-view-model class="ytwTranscriptSegmentViewModelHost">
  <div aria-hidden="true" class="ytwTranscriptSegmentViewModelTimestamp">1:02:19</div>
  <div class="ytwTranscriptSegmentViewModelTimestampA11yLabel">1 hour 2 minutes 19 seconds</div>
  <span class="ytAttributedStringHost" role="text">things, then Python's for you.</span>
</transcript-segment-view-model>
</div>
</ytd-engagement-panel-section-list-renderer>`;

const OLD_LAYOUT = `
<ytd-engagement-panel-section-list-renderer target-id="engagement-panel-searchable-transcript">
<ytd-transcript-segment-renderer><div class="segment-timestamp">0:03</div><yt-formatted-string class="segment-text">Old layout one</yt-formatted-string></ytd-transcript-segment-renderer>
<ytd-transcript-segment-renderer><div class="segment-timestamp">0:07</div><yt-formatted-string class="segment-text">Old layout two</yt-formatted-string></ytd-transcript-segment-renderer>
<ytd-transcript-footer-renderer>English (auto-generated)</ytd-transcript-footer-renderer>
</ytd-engagement-panel-section-list-renderer>`;

describe('readTranscriptPanel', () => {
  it('reads the 2026 layout, derives end times from the next start and video duration', () => {
    document.body.innerHTML = NEW_LAYOUT;
    const r = readTranscriptPanel(document, 'rfscVS0vtbw', 16011561);
    expect(r.status).toBe('ok');
    const cues = r.source!.cues;
    expect(cues).toHaveLength(3);
    expect(cues[0]).toMatchObject({ startMs: 0, endMs: 10000, text: "In this course, I'm going to teach you everything" });
    expect(cues[1]).toMatchObject({ startMs: 10000, endMs: 3739000 });
    expect(cues[2]).toMatchObject({ startMs: 3739000, endMs: 16011561 });
    expect(r.source).toMatchObject({ provenance: 'transcript_panel', scope: 'full', videoId: 'rfscVS0vtbw', sourceLanguage: null });
  });
  it('reads the older Polymer layout and the track label', () => {
    document.body.innerHTML = OLD_LAYOUT;
    const r = readTranscriptPanel(document, 'rfscVS0vtbw', null);
    expect(r.status).toBe('ok');
    expect(r.source!.cues.map((c) => c.text)).toEqual(['Old layout one', 'Old layout two']);
    expect(r.source!.cues[1]!.endMs).toBeNull(); // no duration known
    expect(r.source!.trackLabel).toBe('English (auto-generated)');
  });
  it('explains when the panel is closed vs empty', () => {
    document.body.innerHTML = '<div></div>';
    expect(readTranscriptPanel(document, 'rfscVS0vtbw', null)).toMatchObject({ status: 'no_transcript' });
    document.body.innerHTML = '<ytd-engagement-panel-section-list-renderer target-id="PAmodern_transcript_view" visibility="ENGAGEMENT_PANEL_VISIBILITY_HIDDEN"></ytd-engagement-panel-section-list-renderer>';
    expect(readTranscriptPanel(document, 'rfscVS0vtbw', null)).toMatchObject({ status: 'panel_closed' });
    document.body.innerHTML = '<ytd-engagement-panel-section-list-renderer target-id="PAmodern_transcript_view" visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"></ytd-engagement-panel-section-list-renderer>';
    expect(readTranscriptPanel(document, 'rfscVS0vtbw', null)).toMatchObject({ status: 'no_segments' });
  });
});

describe('observeLiveCaptions', () => {
  it('records each distinct displayed cue with the playback time', async () => {
    document.body.innerHTML = '<div class="ytp-caption-window-container"></div>';
    const container = document.querySelector('.ytp-caption-window-container')!;
    let t = 1000;
    const seen: Array<{ startMs: number | null; text: string }> = [];
    const stop = observeLiveCaptions(document, () => t, (c) => seen.push(c));
    container.innerHTML = '<span class="ytp-caption-segment">Hello</span>';
    await new Promise((r) => setTimeout(r, 0));
    t = 2000;
    container.innerHTML = '<span class="ytp-caption-segment">Hello</span>'; // same text → ignored
    await new Promise((r) => setTimeout(r, 0));
    container.innerHTML = '<span class="ytp-caption-segment">Hello</span><span class="ytp-caption-segment">again</span>';
    await new Promise((r) => setTimeout(r, 0));
    stop();
    container.innerHTML = '<span class="ytp-caption-segment">after stop</span>';
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([
      { startMs: 1000, text: 'Hello' },
      { startMs: 2000, text: 'Hello again' },
    ]);
    const src = liveCuesToSource('rfscVS0vtbw', seen);
    expect(src).toMatchObject({ scope: 'partial', provenance: 'live_captions' });
    expect(src.cues[0]!.endMs).toBe(2000);
  });
});

describe('readVideoTitle', () => {
  it('falls back to document.title without the YouTube suffix', () => {
    document.body.innerHTML = '';
    document.title = 'Learn Python - YouTube';
    expect(readVideoTitle(document)).toBe('Learn Python');
  });
});
