import { useCallback, useEffect, useState } from 'react';
import type { QuizQuestion, RemoteRevisionCard } from '@/lib/api';
import { type RevisionCard, getItem, onItemChange, setItem, uuid } from '@/lib/storage';
import { useApp } from '../AppContext';

export interface NewCard {
  videoId: string | null;
  videoUrl: string | null;
  videoTitle: string | null;
  timestampMs: number | null;
  passage: string;
  question: QuizQuestion;
  chosenIndex: number;
  feedback: string;
  language: string;
}

export interface RevisionState {
  cards: RevisionCard[];
  due: RevisionCard[];
  mastered: RevisionCard[];
  mode: 'local' | 'cloud';
  syncError: string | null;
  add: (c: NewCard) => Promise<RevisionCard>;
  retry: (id: string, correct: boolean) => Promise<void>;
  master: (id: string) => Promise<void>;
  reopen: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

function fromRemote(r: RemoteRevisionCard): RevisionCard {
  return {
    id: r.clientId ?? r.id,
    remoteId: r.id,
    videoId: r.videoId,
    videoUrl: r.videoUrl,
    videoTitle: r.videoTitle,
    timestampMs: r.timestampMs,
    passage: r.passage,
    question: r.question,
    chosenIndex: r.chosenIndex,
    feedback: r.feedback,
    language: r.language,
    status: r.status,
    attempts: r.attempts,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/**
 * Revision cards live in chrome.storage.local always (works offline and after quota exhaustion).
 * When signed in, each change is mirrored to the backend (owner-scoped) and remote cards are
 * merged in by clientId so the two never duplicate.
 */
export function useRevision(): RevisionState {
  const { api, user } = useApp();
  const [cards, setCards] = useState<RevisionCard[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    getItem('revisionCards').then(setCards);
    return onItemChange('revisionCards', setCards);
  }, []);

  const persist = useCallback(async (next: RevisionCard[]) => {
    setCards(next);
    await setItem('revisionCards', next);
  }, []);

  // Pull cloud cards on sign-in and merge.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.revision
      .list()
      .then(async (r) => {
        if (cancelled) return;
        const local = await getItem('revisionCards');
        const byId = new Map(local.map((c) => [c.id, c]));
        for (const rc of r.cards) {
          const lc = fromRemote(rc);
          const existing = byId.get(lc.id);
          byId.set(lc.id, existing && existing.updatedAt > lc.updatedAt ? { ...existing, remoteId: lc.remoteId } : lc);
        }
        // Push local-only cards up (idempotent by clientId).
        for (const c of byId.values()) {
          if (!c.remoteId) {
            try {
              const created = await api.revision.create({ ...stripLocal(c), clientId: c.id });
              byId.set(c.id, { ...c, remoteId: created.id });
            } catch {
              setSyncError('sync');
            }
          }
        }
        await persist([...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
      })
      .catch(() => setSyncError('sync'));
    return () => {
      cancelled = true;
    };
  }, [api, user, persist]);

  const add = useCallback<RevisionState['add']>(
    async (c) => {
      const now = new Date().toISOString();
      const card: RevisionCard = { ...c, id: uuid(), status: 'due', attempts: 0, createdAt: now, updatedAt: now };
      await persist([card, ...cards]);
      if (user) {
        try {
          const created = await api.revision.create({ ...stripLocal(card), clientId: card.id });
          await persist([{ ...card, remoteId: created.id }, ...cards]);
        } catch {
          setSyncError('sync');
        }
      }
      return card;
    },
    [api, cards, persist, user],
  );

  const patch = useCallback(
    async (id: string, p: Partial<Pick<RevisionCard, 'status' | 'attempts'>>) => {
      const next = cards.map((c) => (c.id === id ? { ...c, ...p, updatedAt: new Date().toISOString() } : c));
      await persist(next);
      const target = next.find((c) => c.id === id);
      if (user && target?.remoteId) {
        api.revision.update(target.remoteId, p).catch(() => setSyncError('sync'));
      }
    },
    [api, cards, persist, user],
  );

  const retry = useCallback<RevisionState['retry']>(
    async (id, correct) => {
      const c = cards.find((x) => x.id === id);
      if (!c) return;
      await patch(id, { attempts: c.attempts + 1, ...(correct ? { status: 'mastered' as const } : {}) });
    },
    [cards, patch],
  );
  const master = useCallback((id: string) => patch(id, { status: 'mastered' }), [patch]);
  const reopen = useCallback((id: string) => patch(id, { status: 'due' }), [patch]);
  const remove = useCallback(
    async (id: string) => {
      const target = cards.find((c) => c.id === id);
      await persist(cards.filter((c) => c.id !== id));
      if (user && target?.remoteId) api.revision.remove(target.remoteId).catch(() => setSyncError('sync'));
    },
    [api, cards, persist, user],
  );

  return {
    cards,
    due: cards.filter((c) => c.status === 'due'),
    mastered: cards.filter((c) => c.status === 'mastered'),
    mode: user ? 'cloud' : 'local',
    syncError,
    add,
    retry,
    master,
    reopen,
    remove,
  };
}

function stripLocal(c: RevisionCard) {
  return { videoId: c.videoId, videoUrl: c.videoUrl, videoTitle: c.videoTitle, timestampMs: c.timestampMs, passage: c.passage, question: c.question, chosenIndex: c.chosenIndex, feedback: c.feedback, language: c.language };
}
