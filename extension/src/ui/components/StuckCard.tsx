import { useState } from 'react';
import type { QuizQuestion } from '@/lib/api';
import { formatTimestamp } from '@/lib/captions/parse';
import { useApp } from '../AppContext';
import type { LearningCardState } from '../hooks/useLearningCard';
import { ShareDialog } from './ShareDialog';
import { Banner, Button, Card, Chip, RichText, Skeleton } from './primitives';
import { SpeakButton } from './SpeakButton';
import { IconBookmark, IconCheck, IconPencil, IconShare } from './icons';

export function StuckCard({
  state,
  onMode,
  onSeek,
  onPause,
  onPractice,
  onSave,
  saved,
  question,
}: {
  state: LearningCardState;
  onMode: (mode: 'simple' | 'detailed') => void;
  onSeek: (ms: number) => void;
  onPause: () => void;
  onPractice: () => void;
  onSave: () => Promise<void>;
  saved: boolean;
  question: QuizQuestion | null;
}) {
  const { tr, learning, online } = useApp();
  const [shareOpen, setShareOpen] = useState(false);
  const { card, loading, error, errorCode } = state;

  if (!card && !loading && !error) return null;

  return (
    <Card title={tr('stuck.explanation')} className="fade-in" id="learning-card" aside={card && <Chip tone="accent">{tr('stuck.aiLabel', { provider: card.data.provider === 'fixture' ? 'FIXTURE' : card.data.provider })}</Chip>}>
      {error && (
        <div className="mb-2">
          <Banner tone={errorCode === 'quota_exceeded' ? 'warn' : 'error'} action={<Button variant="ghost" size="sm" onClick={state.clearError}>{tr('error.dismiss')}</Button>}>
            {error}
          </Banner>
        </div>
      )}
      {loading && (
        <div aria-live="polite">
          <p className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>
            {tr('stuck.working', { lang: learning.nativeName })}
          </p>
          <Skeleton lines={4} />
          <div className="mt-2">
            <Button variant="ghost" size="sm" onClick={state.cancel}>
              {tr('common.cancel')}
            </Button>
          </div>
        </div>
      )}
      {card && !loading && (
        <div className="flex flex-col gap-3">
          {/* Original passage + provenance + timestamp */}
          <div className="passage p-2.5 pl-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
              <span className="eyebrow">{tr('stuck.original')}</span>
              <div className="flex items-center gap-1.5">
                <Chip>{tr(`source.prov.${card.provenance}` as const)}</Chip>
                {card.passage.startMs !== null ? (
                  <button type="button" className="focus-ring mono inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs hover:underline" style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }} onClick={() => onSeek(card.passage.startMs!)} title={tr('stuck.seek', { ts: formatTimestamp(card.passage.startMs) })}>
                    ⏱ {formatTimestamp(card.passage.startMs)}
                    {card.passage.endMs !== null && card.passage.endMs > card.passage.startMs ? `–${formatTimestamp(card.passage.endMs)}` : ''}
                  </button>
                ) : (
                  <Chip tone="warn">{tr('stuck.untimed')}</Chip>
                )}
              </div>
            </div>
            <RichText code={card.sourceLanguage} text={card.passage.cues.map((c) => c.text).join('\n')} className="text-[13px]" />
          </div>

          {/* Explanation in the learning language */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="eyebrow">
                {tr('stuck.explanation')} · <span lang={learning.code}>{learning.nativeName}</span>
              </span>
              <div className="flex gap-1" role="group" aria-label="Detail level">
                <Button size="sm" variant={card.mode === 'simple' ? 'primary' : 'secondary'} onClick={() => onMode('simple')} aria-pressed={card.mode === 'simple'} disabled={!online}>
                  {tr('stuck.simpler')}
                </Button>
                <Button size="sm" variant={card.mode === 'detailed' ? 'primary' : 'secondary'} onClick={() => onMode('detailed')} aria-pressed={card.mode === 'detailed'} disabled={!online}>
                  {tr('stuck.detailed')}
                </Button>
              </div>
            </div>
            <RichText code={card.data.targetLanguage} text={card.data.explanation} className="text-[15.5px] leading-relaxed" />
            <div className="mt-2">
              <SpeakButton text={card.data.example ? `${card.data.explanation}\n${card.data.example}` : card.data.explanation} code={card.data.targetLanguage} onBeforeSpeak={onPause} />
            </div>
            {!card.data.contextSufficient && (
              <div className="mt-2">
                <Banner tone="warn">{card.data.caveat ?? tr('stuck.insufficient')}</Banner>
              </div>
            )}
          </div>

          {/* One grounded example */}
          {card.data.example && (
            <div className="rounded-lg p-2.5" style={{ background: 'var(--teal-soft)', border: '1px solid transparent' }}>
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--teal-text)' }}>
                {tr('stuck.example')}
              </span>
              <RichText code={card.data.targetLanguage} text={card.data.example} className="mt-1 text-[13px]" />
            </div>
          )}

          {/* Clearly separated extras */}
          {card.data.extraExamples.length > 0 && (
            <details className="card-2 p-2.5 text-[13px]">
              <summary className="cursor-pointer text-xs font-medium" style={{ color: 'var(--text-2)' }}>
                {tr('stuck.extraExamples')}
              </summary>
              <ul className="mt-1 flex flex-col gap-1 pl-4" style={{ listStyle: 'disc' }}>
                {card.data.extraExamples.map((x, i) => (
                  <li key={i}>
                    <RichText code={card.data.targetLanguage} text={x} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          {card.data.assumptions.length > 0 && (
            <details className="card-2 p-2.5 text-[13px]">
              <summary className="cursor-pointer text-xs font-medium" style={{ color: 'var(--text-2)' }}>
                {tr('stuck.assumptions')}
              </summary>
              <ul className="mt-1 flex flex-col gap-1 pl-4" style={{ listStyle: 'disc' }}>
                {card.data.assumptions.map((x, i) => (
                  <li key={i}>
                    <RichText code={card.data.targetLanguage} text={x} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* Translation (literal), collapsed by default */}
          {card.data.translation && (
            <details className="text-[13px]">
              <summary className="cursor-pointer text-xs font-medium" style={{ color: 'var(--text-2)' }}>
                {tr('stuck.translation')}
              </summary>
              <RichText code={card.data.targetLanguage} text={card.data.translation} className="mt-1" />
            </details>
          )}

          <div className="divider" />
          <div className="flex flex-wrap gap-1.5">
            <Button variant="teal" onClick={onPractice} disabled={!online}>
              <IconPencil size={15} /> {tr('stuck.practice')}
            </Button>
            <Button onClick={onSave} disabled={saved}>
              {saved ? <IconCheck size={15} /> : <IconBookmark size={15} />} {saved ? tr('stuck.saved') : tr('stuck.save')}
            </Button>
            <Button variant="ghost" onClick={() => setShareOpen(true)}>
              <IconShare size={15} /> {tr('stuck.share')}
            </Button>
          </div>
        </div>
      )}
      {shareOpen && card && (
        <ShareDialog
          card={{
            videoTitle: card.videoTitle,
            videoId: card.videoId,
            timestampMs: card.passage.startMs,
            passage: card.passage.cues.map((c) => c.text).join('\n'),
            explanation: card.data.explanation,
            example: card.data.example,
            language: card.data.targetLanguage,
            question,
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
    </Card>
  );
}
