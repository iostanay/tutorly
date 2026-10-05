import { useState } from 'react';
import { formatTimestamp } from '@/lib/captions/parse';
import type { LocalNote } from '@/lib/storage';
import { useApp } from '../AppContext';
import type { NotesState } from '../hooks/useNotes';
import { Banner, Button, Empty, LangText, Section, Spinner } from './primitives';

export function NotesTab({ notes, onOpen }: { notes: NotesState; onOpen: (videoId: string, ms: number) => void }) {
  const { strings, user } = useApp();
  const s = strings.notes;
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [migrateMsg, setMigrateMsg] = useState<string | null>(null);

  const download = async (format: 'markdown' | 'json') => {
    const content = await notes.exportAs(format);
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `learnacross-notes.${format === 'json' ? 'json' : 'md'}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startEdit = (n: LocalNote) => {
    setEditing(n.id);
    setDraft(n.explanation ?? n.translatedText ?? '');
  };

  return (
    <div className="flex flex-col gap-3">
      <Section
        title={`${strings.tabs.notes} · ${notes.mode === 'cloud' ? s.cloud : s.local}`}
        aside={
          <div className="flex gap-1">
            <Button variant="ghost" onClick={() => download('markdown')}>
              {s.export} .md
            </Button>
            <Button variant="ghost" onClick={() => download('json')}>
              .json
            </Button>
          </div>
        }
      >
        <input
          type="search"
          aria-label={s.search}
          placeholder={s.search}
          value={notes.query}
          onChange={(e) => notes.setQuery(e.target.value)}
          className="focus-ring mb-2 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800"
        />
        {user && notes.pendingMigration > 0 && (
          <div className="mb-2">
            <Banner
              tone="info"
              action={
                <Button
                  variant="primary"
                  onClick={async () => {
                    try {
                      const r = await notes.migrate();
                      setMigrateMsg(`Uploaded ${r.created} note(s); ${r.skipped} already existed.`);
                    } catch (e) {
                      setMigrateMsg(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  {s.migrate}
                </Button>
              }
            >
              {notes.pendingMigration} note(s) on this device are not in your account yet.
            </Banner>
          </div>
        )}
        {migrateMsg && <p className="mb-2 text-xs text-slate-500">{migrateMsg}</p>}
        {notes.error && <Banner tone="error">{notes.error}</Banner>}
        {notes.loading && <Spinner label="Loading notes" />}
        {!notes.loading && notes.notes.length === 0 && <Empty>{s.empty}</Empty>}
        <ul className="flex flex-col gap-2">
          {notes.notes.map((n) => (
            <li key={n.id} className="rounded-md border border-slate-200 p-2 dark:border-slate-700">
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="truncate" title={n.videoTitle ?? undefined}>
                  {n.videoTitle ?? n.videoId ?? 'Pasted text'}
                </span>
                {n.videoId && n.timestampMs !== null && (
                  <button type="button" className="focus-ring shrink-0 font-mono text-blue-700 hover:underline dark:text-blue-300" onClick={() => onOpen(n.videoId!, n.timestampMs!)}>
                    {formatTimestamp(n.timestampMs)}
                  </button>
                )}
              </div>
              <LangText code={null} className="text-sm">
                {n.originalText}
              </LangText>
              {n.translatedText && (
                <LangText code={n.language} className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                  {n.translatedText}
                </LangText>
              )}
              {editing === n.id ? (
                <form
                  className="mt-1 flex flex-col gap-1"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await notes.update(n.id, n.explanation !== null ? { explanation: draft } : { translatedText: draft });
                    setEditing(null);
                  }}
                >
                  <textarea aria-label="Edit note" value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} className="focus-ring rounded-md border border-slate-300 p-1 text-sm dark:border-slate-600 dark:bg-slate-800" />
                  <div className="flex gap-1">
                    <Button type="submit" variant="primary">
                      Save
                    </Button>
                    <Button onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </form>
              ) : (
                n.explanation && (
                  <LangText code={n.language} className="mt-1 rounded bg-violet-50 p-1.5 text-sm dark:bg-violet-950">
                    {n.explanation}
                  </LangText>
                )
              )}
              <div className="mt-1 flex gap-1">
                <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => startEdit(n)}>
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  className="px-2 py-0.5 text-xs text-red-700 dark:text-red-300"
                  onClick={() => {
                    if (confirm(s.deleteConfirm)) notes.remove(n.id);
                  }}
                >
                  Delete
                </Button>
                {n.syncedRemoteId && <span className="self-center text-xs text-slate-400">synced</span>}
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
