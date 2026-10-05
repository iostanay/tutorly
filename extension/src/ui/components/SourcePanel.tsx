import { useRef, useState } from 'react';
import { useApp } from '../AppContext';
import type { CaptionState } from '../hooks/useCaptions';
import type { VideoState } from '../hooks/useVideoContext';
import { Banner, Button, Card, Chip } from './primitives';

export function SourcePanel({ video, captions }: { video: VideoState; captions: CaptionState }) {
  const { tr } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const src = captions.source;
  const hasVideo = video.isYouTube && !!video.context?.videoId;

  return (
    <Card
      title={tr('source.heading')}
      aside={
        src && (
          <Button variant="ghost" size="sm" onClick={captions.clear}>
            {tr('source.clear')}
          </Button>
        )
      }
    >
      {src ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Chip>{tr(`source.prov.${src.provenance}` as const)}</Chip>
          <Chip tone={src.scope === 'full' ? 'teal' : 'warn'}>{tr(`source.scope.${src.scope}` as const)}</Chip>
          <span className="text-xs" style={{ color: 'var(--text-3)' }}>
            {tr('source.cues', { n: src.cues.length })}
            {src.trackLabel ? ` · ${src.trackLabel}` : ''}
          </span>
        </div>
      ) : (
        <p className="mb-2 text-[13px]" style={{ color: 'var(--text-2)' }}>
          {hasVideo ? tr('source.unavailable') : tr('source.notYouTube')}
        </p>
      )}
      {video.context?.adPlaying && (
        <div className="mb-2">
          <Banner tone="info">{tr('context.ad')}</Banner>
        </div>
      )}
      {captions.message && (
        <div className="mb-2">
          <Banner tone={captions.status === 'error' ? 'error' : 'info'}>{captions.message}</Banner>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {hasVideo && (
          <>
            <Button variant="primary" size="sm" onClick={captions.collectTranscript} busy={captions.status === 'loading'} title={tr('source.collectHint')}>
              {tr('source.collect')}
            </Button>
            <Button size="sm" onClick={captions.toggleLive} aria-pressed={captions.liveActive} title={tr('source.liveHint')}>
              {captions.liveActive ? tr('source.liveStop') : tr('source.live')}
            </Button>
          </>
        )}
        <Button size="sm" onClick={() => fileRef.current?.click()}>
          {tr('source.import')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".srt,.vtt,text/vtt,text/plain"
          className="sr-only"
          aria-label={tr('source.import')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) captions.importFile(f);
            e.target.value = '';
          }}
        />
        <Button size="sm" onClick={() => setPasteOpen((o) => !o)} aria-expanded={pasteOpen}>
          {tr('source.paste')}
        </Button>
      </div>
      {hasVideo && !src && (
        <p className="mt-2 text-xs" style={{ color: 'var(--text-3)' }}>
          {tr('source.collectHint')}
        </p>
      )}
      {captions.liveActive && (
        <p className="mt-2 text-xs" style={{ color: 'var(--warn-text)' }} role="status">
          {tr('source.recording')} {tr('source.liveHint')}
        </p>
      )}
      {pasteOpen && (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            captions.pasteText(pasteValue);
            setPasteOpen(false);
            setPasteValue('');
          }}
        >
          <label htmlFor="paste-text" className="text-xs font-medium">
            {tr('source.pasteLabel')}
          </label>
          <textarea id="paste-text" value={pasteValue} onChange={(e) => setPasteValue(e.target.value)} rows={5} className="focus-ring rounded-lg p-2 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={!pasteValue.trim()}>
              {tr('source.pasteSubmit')}
            </Button>
            <Button size="sm" onClick={() => setPasteOpen(false)}>
              {tr('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
