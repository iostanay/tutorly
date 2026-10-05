import { useCallback, useEffect, useRef, useState } from 'react';
import { type PracticeResponse, type QuizQuestion, toPassage } from '@/lib/api';
import { formatTimestamp } from '@/lib/captions/parse';
import type { CaptionSource } from '@/lib/captions/types';
import type { Passage } from '@/lib/passage';
import { uuid } from '@/lib/storage';
import { useApp } from '../AppContext';
import { describeApiError } from '../hooks/useLearningCard';
import type { RevisionState } from '../hooks/useRevision';
import { Banner, Button, Card, Chip, Empty, RichText, Skeleton } from './primitives';
import { SpeakButton } from './SpeakButton';

export interface PracticeRequestInput {
  passage: Passage;
  source: CaptionSource;
  videoId: string | null;
  videoTitle: string | null;
  videoUrl: string | null;
  epoch: number;
  nonce: number;
}

export function PracticeTab({ request, revision, onQuestion, onSeek, onPause }: { request: PracticeRequestInput | null; revision: RevisionState; onQuestion: (q: QuizQuestion | null) => void; onSeek: (ms: number) => void; onPause?: () => void }) {
  const { api, prefs, tr, learning, online, setRemaining } = useApp();
  const [data, setData] = useState<PracticeResponse | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const [savedCard, setSavedCard] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastNonce = useRef<number>(-1);

  const generate = useCallback(
    async (req: PracticeRequestInput) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setError(null);
      setData(null);
      setChosen(null);
      setChecked(false);
      setSavedCard(false);
      onQuestion(null);
      try {
        const r = await api.practice(
          { passage: toPassage(req.passage.cues), targetLanguage: prefs.contentLanguage, sourceLanguage: req.source.sourceLanguage, videoTitle: req.videoTitle, scope: req.source.scope, requestId: uuid() },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        setData(r);
        setRemaining(r.usage?.remaining);
        onQuestion(r.question);
      } catch (e) {
        if (!ctrl.signal.aborted) setError(describeApiError(e, tr, learning.nativeName).message);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [api, learning.nativeName, onQuestion, prefs.contentLanguage, setRemaining, tr],
  );

  const generatedKey = useRef<string | null>(null);
  useEffect(() => {
    if (request && request.nonce !== lastNonce.current) {
      lastNonce.current = request.nonce;
      generatedKey.current = `${request.epoch}|${prefs.contentLanguage}`;
      generate(request);
    }
  }, [generate, prefs.contentLanguage, request]);

  // Video/language change invalidates the question (a request generated for this exact key is kept).
  useEffect(() => {
    const key = `${request?.epoch ?? ''}|${prefs.contentLanguage}`;
    if (generatedKey.current !== null && generatedKey.current !== key) {
      abortRef.current?.abort();
      setData(null);
      setLoading(false);
      onQuestion(null);
      generatedKey.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.epoch, prefs.contentLanguage]);

  const check = async () => {
    if (!data || chosen === null || !request) return;
    setChecked(true);
    const correct = chosen === data.question.correctIndex;
    if (!correct) {
      await revision.add({
        videoId: request.videoId,
        videoUrl: request.videoUrl,
        videoTitle: request.videoTitle,
        timestampMs: request.passage.startMs,
        passage: request.passage.cues.map((c) => c.text).join('\n'),
        question: data.question,
        chosenIndex: chosen,
        feedback: data.question.explanation,
        language: prefs.contentLanguage,
      });
      setSavedCard(true);
    }
  };

  const correct = data && chosen !== null && chosen === data.question.correctIndex;

  return (
    <div className="flex flex-col gap-3">
      <Card title={tr('practice.heading')} aside={request?.passage.startMs !== null && request?.passage.startMs !== undefined && <button type="button" className="focus-ring mono text-xs hover:underline" style={{ color: 'var(--accent)' }} onClick={() => onSeek(request.passage.startMs!)}>⏱ {formatTimestamp(request.passage.startMs)}</button>}>
        {!request && !loading && !error && <Empty icon="✏️">{tr('practice.empty')}</Empty>}
        {error && (
          <Banner tone="error" action={request && <Button size="sm" onClick={() => generate(request)}>{tr('error.retry')}</Button>}>
            {error}
          </Banner>
        )}
        {loading && (
          <div aria-live="polite">
            <p className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>
              {tr('practice.generating')}
            </p>
            <Skeleton lines={5} />
          </div>
        )}
        {data && !loading && (
          <div className="fade-in flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone="warn">{tr('practice.coverage')}</Chip>
              {data.provider === 'fixture' && <Chip tone="warn">FIXTURE</Chip>}
            </div>
            <fieldset>
              <legend className="mb-2 text-[14px] font-medium">
                <RichText code={data.targetLanguage} text={data.question.question} as="span" />
              </legend>
              <div className="flex flex-col gap-1.5">
                {data.question.choices.map((c, i) => {
                  const isCorrect = checked && i === data.question.correctIndex;
                  const isWrong = checked && chosen === i && i !== data.question.correctIndex;
                  return (
                    <label
                      key={i}
                      className="flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 text-[13px]"
                      style={{
                        border: `1px solid ${isCorrect ? 'var(--ok-border)' : isWrong ? 'var(--danger-border)' : chosen === i ? 'var(--accent)' : 'var(--border)'}`,
                        background: isCorrect ? 'var(--ok-soft)' : isWrong ? 'var(--danger-soft)' : chosen === i ? 'var(--accent-soft)' : 'var(--surface)',
                      }}
                    >
                      <input type="radio" name="practice" className="focus-ring mt-1" checked={chosen === i} disabled={checked} onChange={() => setChosen(i)} />
                      <RichText code={data.targetLanguage} text={c} as="span" />
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {!checked ? (
              <Button variant="primary" onClick={check} disabled={chosen === null}>
                {tr('practice.check')}
              </Button>
            ) : (
              <div className="fade-in flex flex-col gap-2">
                <Banner tone={correct ? 'success' : 'warn'}>
                  <strong>{correct ? tr('practice.correct') : tr('practice.incorrect')}</strong>
                  <div className="mt-1 text-xs uppercase tracking-wide" style={{ opacity: 0.8 }}>
                    {tr('practice.why')}
                  </div>
                  <RichText code={data.targetLanguage} text={data.question.explanation} className="mt-0.5" />
                  <div className="mt-1.5">
                    <SpeakButton text={data.question.explanation} code={data.targetLanguage} onBeforeSpeak={onPause} />
                  </div>
                </Banner>
                {savedCard && (
                  <p className="text-xs" style={{ color: 'var(--teal-text)' }}>
                    ✓ {tr('practice.savedCard')} · {revision.mode === 'cloud' ? tr('revision.cloud') : tr('revision.local')}
                  </p>
                )}
                <div className="flex gap-1.5">
                  <Button onClick={() => request && generate({ ...request, nonce: request.nonce + 0.001 })} disabled={!online}>
                    {tr('practice.another')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
