import { useState } from 'react';
import { formatTimestamp } from '@/lib/captions/parse';
import type { RevisionCard } from '@/lib/storage';
import { useApp } from '../AppContext';
import type { RevisionState } from '../hooks/useRevision';
import { Banner, Button, Card, Chip, Empty, RichText } from './primitives';

function CardItem({ c, revision, onOpen, onAnswered }: { c: RevisionCard; revision: RevisionState; onOpen: (videoId: string, ms: number) => void; onAnswered: (id: string) => void }) {
  const { tr } = useApp();
  const [retrying, setRetrying] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const [result, setResult] = useState<boolean | null>(null);

  const submit = async () => {
    if (pick === null) return;
    const ok = pick === c.question.correctIndex;
    setResult(ok);
    onAnswered(c.id); // keep the card visible while the feedback is shown
    await revision.retry(c.id, ok);
  };

  return (
    <li className="card-2 fade-in p-2.5">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-3)' }}>
        <span className="truncate" title={c.videoTitle ?? undefined}>
          {c.videoTitle ?? c.videoId ?? tr('source.prov.pasted_text')}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {c.status === 'mastered' && <Chip tone="teal">✓</Chip>}
          <span>{tr('revision.attempts', { n: c.attempts })}</span>
          {c.videoId && c.timestampMs !== null && (
            <button type="button" className="focus-ring mono hover:underline" style={{ color: 'var(--accent)' }} onClick={() => onOpen(c.videoId!, c.timestampMs!)}>
              ⏱ {formatTimestamp(c.timestampMs)}
            </button>
          )}
        </div>
      </div>
      <RichText code={c.language} text={c.question.question} className="text-[13px] font-medium" />
      {!retrying ? (
        <>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-2)' }}>
            <RichText code={c.language} text={c.feedback} as="span" />
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {c.status === 'due' ? (
              <>
                <Button size="sm" variant="primary" onClick={() => setRetrying(true)}>
                  {tr('revision.retry')}
                </Button>
                <Button size="sm" onClick={() => revision.master(c.id)}>
                  {tr('revision.markMastered')}
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => revision.reopen(c.id)}>
                {tr('revision.retry')}
              </Button>
            )}
            <Button size="sm" variant="ghost" style={{ color: 'var(--danger-text)' }} onClick={() => revision.remove(c.id)}>
              {tr('revision.delete')}
            </Button>
          </div>
        </>
      ) : (
        <div className="mt-2 flex flex-col gap-1.5">
          {c.question.choices.map((ch, i) => {
            const isCorrect = result !== null && i === c.question.correctIndex;
            const isWrong = result !== null && pick === i && !isCorrect;
            return (
              <label key={i} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-[13px]" style={{ border: `1px solid ${isCorrect ? 'var(--ok-border)' : isWrong ? 'var(--danger-border)' : 'var(--border)'}`, background: isCorrect ? 'var(--ok-soft)' : isWrong ? 'var(--danger-soft)' : 'var(--surface)' }}>
                <input type="radio" name={`rev-${c.id}`} className="focus-ring mt-1" checked={pick === i} disabled={result !== null} onChange={() => setPick(i)} />
                <RichText code={c.language} text={ch} as="span" />
              </label>
            );
          })}
          {result === null ? (
            <div className="flex gap-1.5">
              <Button size="sm" variant="primary" onClick={submit} disabled={pick === null}>
                {tr('practice.check')}
              </Button>
              <Button size="sm" onClick={() => setRetrying(false)}>
                {tr('common.cancel')}
              </Button>
            </div>
          ) : (
            <Banner tone={result ? 'success' : 'warn'}>
              <strong>{result ? tr('practice.correct') : tr('practice.incorrect')}</strong> <RichText code={c.language} text={c.question.explanation} as="span" />
            </Banner>
          )}
        </div>
      )}
    </li>
  );
}

export function RevisionTab({ revision, onOpen }: { revision: RevisionState; onOpen: (videoId: string, ms: number) => void }) {
  const { tr } = useApp();
  const [showMastered, setShowMastered] = useState(false);
  // Cards answered in this visit stay on screen (even once mastered) so the feedback is readable.
  const [pinned, setPinned] = useState<string[]>([]);
  const list = showMastered ? revision.cards : revision.cards.filter((c) => c.status === 'due' || pinned.includes(c.id));
  return (
    <div className="flex flex-col gap-3">
      <Card
        title={tr('revision.heading')}
        aside={
          <div className="flex items-center gap-1.5">
            <Chip tone="accent">{tr('revision.due', { n: revision.due.length })}</Chip>
            <Chip tone="teal">{tr('revision.mastered', { n: revision.mastered.length })}</Chip>
          </div>
        }
      >
        <p className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>
          {revision.mode === 'cloud' ? tr('revision.cloud') : tr('revision.local')}
        </p>
        {revision.syncError && (
          <div className="mb-2">
            <Banner tone="warn">{tr('revision.syncError')}</Banner>
          </div>
        )}
        <label className="mb-2 flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-2)' }}>
          <input type="checkbox" className="focus-ring" checked={showMastered} onChange={(e) => setShowMastered(e.target.checked)} />
          {tr('revision.showMastered')}
        </label>
        {list.length === 0 ? (
          <Empty icon="🗂️">{tr('revision.empty')}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((c) => (
              <CardItem key={c.id} c={c} revision={revision} onOpen={onOpen} onAnswered={(id) => setPinned((p) => (p.includes(id) ? p : [...p, id]))} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
