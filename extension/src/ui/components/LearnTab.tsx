import { useCallback, useEffect, useRef, useState } from 'react';
import { type QuizQuestion, toPassage } from '@/lib/api';
import { LIMITS } from '@/lib/captions/types';
import { type Passage, choosePassage } from '@/lib/passage';
import { uuid } from '@/lib/storage';
import { useApp } from '../AppContext';
import type { CaptionState } from '../hooks/useCaptions';
import { type LearningCardState, describeApiError } from '../hooks/useLearningCard';
import type { NotesState } from '../hooks/useNotes';
import type { VideoState } from '../hooks/useVideoContext';
import { SourcePanel } from './SourcePanel';
import { StuckCard } from './StuckCard';
import { TranscriptList } from './TranscriptList';
import { IconHand } from './icons';
import { Banner, Button, Card } from './primitives';

const CAPTION_BATCH = 20;

export function LearnTab({
  video,
  captions,
  notes,
  learn,
  onSeek,
  onPause,
  onPractice,
  question,
}: {
  video: VideoState;
  captions: CaptionState;
  notes: NotesState;
  learn: LearningCardState;
  onSeek: (ms: number) => void;
  onPause: () => void;
  onPractice: (passage: Passage) => void;
  question: QuizQuestion | null;
}) {
  const { api, prefs, setPrefs, tr, learning, online, health, setRemaining } = useApp();
  const [saved, setSaved] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Map<string, string>>(new Map());
  const [capError, setCapError] = useState<string | null>(null);
  const captionAbortRef = useRef<AbortController | null>(null);
  const requestedBatches = useRef<Set<number>>(new Set());
  const epoch = video.context?.epoch ?? -1;
  const src = captions.source;
  const selectedChars = captions.selectedCues.reduce((n, c) => n + c.text.length, 0);
  const tooLong = selectedChars > LIMITS.maxRequestChars;
  const canExplain = learning.capabilities.explain && online && health !== 'unreachable';

  // Navigation / source change: drop everything tied to the previous video.
  useEffect(() => {
    captionAbortRef.current?.abort();
    requestedBatches.current = new Set();
    setTranslations(new Map());
    setSaved(false);
    setHint(null);
    learn.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epoch, src?.capturedAt, prefs.contentLanguage]);

  const stuck = useCallback(
    (mode?: 'simple' | 'detailed') => {
      if (!src) {
        setHint(tr('stuck.noSource'));
        return;
      }
      const passage = choosePassage(src, captions.selectedCues, video.currentTimeMs);
      if (passage.cues.length === 0) {
        setHint(tr('stuck.noCue'));
        return;
      }
      setHint(null);
      setSaved(false);
      learn.explain(src, passage, { videoId: src.videoId, videoTitle: video.context?.title ?? null, videoUrl: video.context?.url ?? null, epoch }, mode);
    },
    [captions.selectedCues, epoch, learn, src, tr, video.context?.title, video.context?.url, video.currentTimeMs],
  );

  const onMode = (mode: 'simple' | 'detailed') => {
    setPrefs({ explainMode: mode });
    if (learn.card && src) learn.explain(src, learn.card.passage, { videoId: learn.card.videoId, videoTitle: learn.card.videoTitle, videoUrl: learn.card.videoUrl, epoch }, mode);
  };

  const saveNote = async () => {
    const card = learn.card;
    if (!card) return;
    try {
      await notes.add({
        videoId: card.videoId,
        videoUrl: card.videoUrl,
        videoTitle: card.videoTitle,
        timestampMs: card.passage.startMs,
        originalText: card.passage.cues.map((c) => c.text).join('\n'),
        translatedText: card.data.translation || null,
        explanation: card.data.explanation,
        language: prefs.contentLanguage,
      });
      setSaved(true);
    } catch (e) {
      setHint(describeApiError(e, tr, learning.nativeName).message);
    }
  };

  // Opt-in caption translation in 20-cue batches around the playhead (never per tick).
  const activeBatch = src && src.scope !== 'untimed' && captions.activeCueIndex >= 0 ? Math.floor(captions.activeCueIndex / CAPTION_BATCH) : -1;
  useEffect(() => {
    if (!prefs.autoTranslateCaptions || !src || activeBatch < 0 || !online || !learning.capabilities.translate) return;
    const wanted = [activeBatch, activeBatch + 1].filter((b) => !requestedBatches.current.has(b) && b * CAPTION_BATCH < src.cues.length);
    if (wanted.length === 0) return;
    const ctrl = new AbortController();
    captionAbortRef.current = ctrl;
    const startEpoch = epoch;
    for (const b of wanted) {
      requestedBatches.current.add(b);
      const cues = src.cues.slice(b * CAPTION_BATCH, (b + 1) * CAPTION_BATCH);
      api
        .translate({ cues: toPassage(cues), targetLanguage: prefs.contentLanguage, sourceLanguage: src.sourceLanguage, requestId: uuid() }, ctrl.signal)
        .then((r) => {
          if (ctrl.signal.aborted || startEpoch !== epoch) return;
          setRemaining(r.usage?.remaining);
          setTranslations((m) => {
            const next = new Map(m);
            for (const c of r.cues) next.set(c.id, c.text);
            return next;
          });
        })
        .catch((e) => {
          requestedBatches.current.delete(b);
          if (!ctrl.signal.aborted) setCapError(describeApiError(e, tr, learning.nativeName).message);
        });
    }
  }, [activeBatch, api, epoch, online, prefs.autoTranslateCaptions, prefs.contentLanguage, src, tr, learning, setRemaining]);

  return (
    <div className="flex flex-col gap-3">
      {/* Primary action — the hero */}
      <section className="card-hero p-3.5">
        <div className="mb-2.5 flex items-start gap-2.5">
          <span className="brand-mark shrink-0" aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10 }}>
            <IconHand size={19} />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold tracking-tight">{tr('stuck.heroTitle', { lang: learning.nativeName })}</p>
            <p className="text-xs" style={{ color: 'var(--text-2)' }}>
              {captions.selectedCues.length > 0 ? tr('stuck.selected', { n: captions.selectedCues.length }) : tr('stuck.hint')}
            </p>
          </div>
        </div>
        <Button variant="primary" size="lg" className="w-full" onClick={() => stuck()} busy={learn.loading} disabled={!canExplain || tooLong}>
          <IconHand size={18} /> {tr('stuck.button')}
        </Button>
        {!learning.capabilities.explain && (
          <div className="mt-2">
            <Banner tone="warn">{tr('error.unsupported', { lang: learning.nativeName })}</Banner>
          </div>
        )}
        {tooLong && (
          <div className="mt-2">
            <Banner tone="warn">{tr('stuck.selectionLong', { chars: selectedChars })}</Banner>
          </div>
        )}
        {hint && (
          <div className="mt-2">
            <Banner tone="info" action={<Button variant="ghost" size="sm" onClick={() => setHint(null)}>{tr('error.dismiss')}</Button>}>
              {hint}
            </Banner>
          </div>
        )}
      </section>

      <StuckCard state={learn} onMode={onMode} onSeek={onSeek} onPause={onPause} onPractice={() => learn.card && onPractice(learn.card.passage)} onSave={saveNote} saved={saved} question={question} />

      <SourcePanel video={video} captions={captions} />

      {src && (
        <Card
          title={tr('transcript.heading')}
          aside={
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-2)' }}>
                <input type="checkbox" className="focus-ring" checked={prefs.autoTranslateCaptions} onChange={(e) => setPrefs({ autoTranslateCaptions: e.target.checked })} disabled={src.scope === 'untimed' || !learning.capabilities.translate} />
                {tr('transcript.translateAll')}
              </label>
              {captions.selection.length > 0 && (
                <Button variant="ghost" size="sm" onClick={captions.clearSelection}>
                  {tr('transcript.deselect')}
                </Button>
              )}
            </div>
          }
        >
          {capError && (
            <div className="mb-2">
              <Banner tone="error" action={<Button variant="ghost" size="sm" onClick={() => setCapError(null)}>{tr('error.dismiss')}</Button>}>
                {capError}
              </Banner>
            </div>
          )}
          <TranscriptList source={src} selection={captions.selection} activeIndex={captions.activeCueIndex} translations={translations} onSelect={captions.select} onSeek={onSeek} />
        </Card>
      )}
    </div>
  );
}
