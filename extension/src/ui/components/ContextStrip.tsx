import { formatTimestamp } from '@/lib/captions/parse';
import type { CaptionSource } from '@/lib/captions/types';
import { useApp } from '../AppContext';
import type { VideoState } from '../hooks/useVideoContext';
import { IconClock, IconPlay } from './icons';
import { Chip } from './primitives';

/** Always-visible strip: video, caption source, playhead, remaining quota (learning language sits in the header). */
export function ContextStrip({ video, source }: { video: VideoState; source: CaptionSource | null }) {
  const { tr, usage, health } = useApp();
  const title = video.context?.title;
  const ai = usage?.remaining.ai_requests;
  const chars = usage?.remaining.translate_chars;
  const aiLimit = usage?.limits.ai_requests ?? 0;
  const credits = usage?.credits?.enabled ? usage.credits : null;
  const balance = credits ? (usage?.remaining.credits ?? credits.balance) : null;
  const pct =
    credits && balance !== null
      ? Math.max(0, Math.min(100, Math.round((balance / Math.max(credits.trialCredits, balance, 1)) * 100)))
      : ai !== undefined && aiLimit > 0
        ? Math.max(0, Math.min(100, Math.round((ai / aiLimit) * 100)))
        : null;
  const fillClass = pct === null ? '' : pct === 0 ? 'empty' : pct <= 20 ? 'low' : '';
  const quotaText = credits && balance !== null ? tr('credits.balance', { n: balance }) : ai === undefined ? tr('context.quotaUnknown') : `${ai} AI · ${chars ?? 0} ch`;
  return (
    <div className="card px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0" style={{ color: title ? '#dc2626' : 'var(--text-3)' }} aria-hidden="true">
          <IconPlay size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={title || undefined}>
          {title || <span style={{ color: 'var(--text-3)' }}>{tr('context.noVideo')}</span>}
        </span>
        {video.currentTimeMs !== null && !video.context?.adPlaying && (
          <span className="mono inline-flex shrink-0 items-center gap-1 text-xs" style={{ color: 'var(--text-2)' }} aria-label="Playback position">
            <IconClock size={12} />
            {formatTimestamp(video.currentTimeMs)}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <Chip tone={source ? (source.scope === 'full' ? 'teal' : 'warn') : 'default'} title={tr('context.source')}>
          {source ? `${tr(`source.prov.${source.provenance}` as const)} · ${tr(`source.scope.${source.scope}` as const)}` : tr('context.none')}
        </Chip>
        <span className="chip meter" title={`${tr('context.quota')}: ${quotaText}`}>
          {pct === null ? (
            quotaText
          ) : (
            <>
              <span className="meter-bar" aria-hidden="true">
                <span className={`meter-fill ${fillClass}`} style={{ width: `${pct}%` }} />
              </span>
              <span>{quotaText}</span>
            </>
          )}
        </span>
        {health && health !== 'unreachable' && health.providerMode === 'fixture' && (
          <Chip tone="warn" title="The backend is returning labelled fake responses for development.">
            FIXTURE
          </Chip>
        )}
      </div>
    </div>
  );
}
