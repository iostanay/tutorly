import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type ExplainMode, type ExplainResponse, toPassage } from '@/lib/api';
import type { CaptionSource } from '@/lib/captions/types';
import { type Passage, contextAround } from '@/lib/passage';
import { uuid } from '@/lib/storage';
import { useApp } from '../AppContext';

export interface LearningCard {
  passage: Passage;
  videoId: string | null;
  videoTitle: string | null;
  videoUrl: string | null;
  sourceLanguage: string | null;
  provenance: CaptionSource['provenance'];
  scope: CaptionSource['scope'];
  data: ExplainResponse;
  mode: ExplainMode;
  epoch: number;
}

export interface LearningCardState {
  card: LearningCard | null;
  loading: boolean;
  error: string | null;
  errorCode: string | null;
  explain: (source: CaptionSource, passage: Passage, ctx: { videoId: string | null; videoTitle: string | null; videoUrl: string | null; epoch: number }, mode?: ExplainMode) => Promise<void>;
  cancel: () => void;
  clearError: () => void;
}

export function describeApiError(e: unknown, tr: ReturnType<typeof useApp>['tr'], langName: string): { message: string; code: string | null } {
  if (e instanceof ApiError) {
    if (e.code === 'credits_exhausted') return { message: tr('credits.exhausted'), code: e.code };
    if (e.isQuota) return { message: tr('usage.limit'), code: 'quota_exceeded' };
    if (e.isAuth) return { message: tr('auth.expired'), code: 'unauthorized' };
    if (e.code === 'provider_timeout' || e.code === 'timeout') return { message: tr('error.timeout'), code: e.code };
    if (e.code === 'provider_quota') return { message: tr('error.providerQuota'), code: e.code };
    if (e.code === 'provider_billing') return { message: tr('error.billing'), code: e.code };
    if (e.code === 'capability_unavailable' || e.code === 'unsupported_language') return { message: tr('error.unsupported', { lang: langName }), code: e.code };
    if (e.code === 'offline') return { message: tr('context.offline'), code: e.code };
    if (e.code === 'network') return { message: tr('context.backendDown'), code: e.code };
    return { message: e.message, code: e.code };
  }
  if (e instanceof DOMException && e.name === 'AbortError') return { message: '', code: 'aborted' };
  return { message: e instanceof Error ? e.message : tr('error.generic'), code: null };
}

/** Requests are deduplicated by (passage text, language, mode): re-asking the same thing is free. */
export function useLearningCard(): LearningCardState {
  const { api, prefs, tr, learning, setRemaining } = useApp();
  const [card, setCard] = useState<LearningCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cache = useRef<Map<string, ExplainResponse>>(new Map());

  // Language change invalidates the card (a Bengali explanation is not a Hindi one).
  useEffect(() => {
    abortRef.current?.abort();
    setCard(null);
    setLoading(false);
  }, [prefs.contentLanguage]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setLoading(false);
  }, []);

  const explain = useCallback<LearningCardState['explain']>(
    async (source, passage, ctx, modeArg) => {
      const mode = modeArg ?? prefs.explainMode;
      if (passage.cues.length === 0) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setError(null);
      setErrorCode(null);
      const key = `${prefs.contentLanguage}|${mode}|${passage.cues.map((c) => c.text).join('\n')}`;
      const base = { passage, videoId: ctx.videoId, videoTitle: ctx.videoTitle, videoUrl: ctx.videoUrl, sourceLanguage: source.sourceLanguage, provenance: source.provenance, scope: source.scope, mode, epoch: ctx.epoch };
      const cached = cache.current.get(key);
      if (cached) {
        setCard({ ...base, data: cached });
        return;
      }
      setLoading(true);
      const { before, after } = contextAround(source, passage);
      try {
        const data = await api.explain(
          {
            passage: toPassage(passage.cues),
            contextBefore: toPassage(before),
            contextAfter: toPassage(after),
            mode,
            targetLanguage: prefs.contentLanguage,
            sourceLanguage: source.sourceLanguage,
            videoTitle: ctx.videoTitle,
            provenance: source.provenance,
            scope: source.scope,
            requestId: uuid(),
          },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        cache.current.set(key, data);
        setRemaining(data.usage?.remaining);
        setCard({ ...base, data });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        const d = describeApiError(e, tr, learning.nativeName);
        setError(d.message);
        setErrorCode(d.code);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [api, learning.nativeName, prefs.contentLanguage, prefs.explainMode, setRemaining, tr],
  );

  return { card, loading, error, errorCode, explain, cancel, clearError: () => setError(null) };
}
