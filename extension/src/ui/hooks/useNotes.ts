import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type RemoteNote } from '@/lib/api';
import { type LocalNote, getItem, onItemChange, setItem, uuid } from '@/lib/storage';
import { useApp } from '../AppContext';

export type NoteInput = Omit<LocalNote, 'id' | 'createdAt' | 'updatedAt'>;

export interface NotesState {
  notes: LocalNote[];
  mode: 'local' | 'cloud';
  loading: boolean;
  error: string | null;
  query: string;
  setQuery: (q: string) => void;
  add: (n: NoteInput) => Promise<void>;
  update: (id: string, patch: Partial<Pick<LocalNote, 'originalText' | 'translatedText' | 'explanation' | 'timestampMs'>>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  exportAs: (format: 'markdown' | 'json') => Promise<string>;
  /** Count of local notes not yet uploaded (only meaningful when signed in). */
  pendingMigration: number;
  migrate: () => Promise<{ created: number; skipped: number }>;
  refresh: () => void;
}

function remoteToLocal(n: RemoteNote): LocalNote {
  return {
    id: n.id,
    videoId: n.videoId,
    videoUrl: n.videoUrl,
    videoTitle: n.videoTitle,
    timestampMs: n.timestampMs,
    originalText: n.originalText,
    translatedText: n.translatedText,
    explanation: n.explanation,
    language: n.language,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  };
}

export function notesToMarkdown(notes: LocalNote[]): string {
  const lines = ['# Tutorly notes', ''];
  for (const n of notes) {
    const ts = n.timestampMs !== null ? ` @ ${Math.floor(n.timestampMs / 1000)}s` : '';
    lines.push(`## ${n.videoTitle ?? n.videoId ?? 'Note'}${ts}`);
    if (n.videoUrl) lines.push(`Source: ${n.videoUrl}`);
    lines.push(`Language: ${n.language} · Created: ${n.createdAt}`, '', `> ${n.originalText.replace(/\n/g, '\n> ')}`);
    if (n.translatedText) lines.push('', `**Translation:** ${n.translatedText}`);
    if (n.explanation) lines.push('', `**Explanation (AI-generated):** ${n.explanation}`);
    lines.push('');
  }
  return lines.join('\n');
}

function matches(n: LocalNote, q: string): boolean {
  if (!q) return true;
  const hay = `${n.videoTitle ?? ''}\n${n.originalText}\n${n.translatedText ?? ''}\n${n.explanation ?? ''}`.toLowerCase();
  return hay.includes(q.toLowerCase());
}

export function useNotes(): NotesState {
  const { api, user } = useApp();
  const mode: 'local' | 'cloud' = user ? 'cloud' : 'local';
  const [local, setLocal] = useState<LocalNote[]>([]);
  const [remote, setRemote] = useState<LocalNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getItem('localNotes').then(setLocal);
    return onItemChange('localNotes', setLocal);
  }, []);

  const refresh = useCallback(() => {
    if (!user) {
      setRemote([]);
      setError(null);
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    api.notes
      .list(undefined, ctrl.signal)
      .then((r) => {
        setRemote(r.notes.map(remoteToLocal));
        setError(null);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof ApiError && e.isAuth ? 'Your session has expired. Please sign in again.' : e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoading(false));
  }, [api, user]);

  useEffect(refresh, [refresh]);

  const saveLocal = useCallback(async (next: LocalNote[]) => {
    setLocal(next);
    await setItem('localNotes', next);
  }, []);

  const add = useCallback(
    async (n: NoteInput) => {
      const now = new Date().toISOString();
      if (user) {
        const created = await api.notes.create({ ...n, clientId: null });
        setRemote((r) => [remoteToLocal(created), ...r]);
        return;
      }
      await saveLocal([{ ...n, id: uuid(), createdAt: now, updatedAt: now }, ...local]);
    },
    [api, local, saveLocal, user],
  );

  const update = useCallback<NotesState['update']>(
    async (id, patch) => {
      if (user && remote.some((n) => n.id === id)) {
        const updated = await api.notes.update(id, patch);
        setRemote((r) => r.map((n) => (n.id === id ? remoteToLocal(updated) : n)));
        return;
      }
      await saveLocal(local.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)));
    },
    [api, local, remote, saveLocal, user],
  );

  const remove = useCallback(
    async (id: string) => {
      if (user && remote.some((n) => n.id === id)) {
        await api.notes.remove(id);
        setRemote((r) => r.filter((n) => n.id !== id));
        return;
      }
      await saveLocal(local.filter((n) => n.id !== id));
    },
    [api, local, remote, saveLocal, user],
  );

  const all = mode === 'cloud' ? [...remote, ...local.filter((n) => !n.syncedRemoteId)] : local;
  const notes = all.filter((n) => matches(n, query));
  const pendingMigration = user ? local.filter((n) => !n.syncedRemoteId).length : 0;

  const migrate = useCallback(async () => {
    const pending = local.filter((n) => !n.syncedRemoteId);
    if (!user || pending.length === 0) return { created: 0, skipped: 0 };
    // clientId = local uuid → server dedupes on (owner, clientId); safe to retry.
    const r = await api.notes.migrate(
      pending.map((n) => ({
        clientId: n.id,
        videoId: n.videoId,
        videoUrl: n.videoUrl,
        videoTitle: n.videoTitle,
        timestampMs: n.timestampMs,
        originalText: n.originalText,
        translatedText: n.translatedText,
        explanation: n.explanation,
        language: n.language,
      })),
    );
    await saveLocal(local.map((n) => (r.mapping[n.id] ? { ...n, syncedRemoteId: r.mapping[n.id] } : n)));
    refresh();
    return { created: r.created, skipped: r.skipped };
  }, [api, local, refresh, saveLocal, user]);

  const exportAs = useCallback(
    async (format: 'markdown' | 'json') => {
      if (user) {
        const r = await api.notes.export(format);
        return r.content;
      }
      return format === 'json' ? JSON.stringify(local, null, 2) : notesToMarkdown(local);
    },
    [api, local, user],
  );

  return { notes, mode, loading, error, query, setQuery, add, update, remove, exportAs, pendingMigration, migrate, refresh };
}
