import { useEffect, useState } from 'react';
import { formatTimestamp } from '@/lib/captions/parse';
import { type LocalNote, type VocabularyItem, getItem, onItemChange, setItem, uuid } from '@/lib/storage';
import { useApp } from '../AppContext';
import type { NotesState } from '../hooks/useNotes';
import { Banner, Button, Card, Chip, Empty, LangText, RichText, Spinner } from './primitives';

export async function addVocabulary(item: Omit<VocabularyItem, 'id' | 'createdAt'>): Promise<void> {
  const cur = await getItem('vocabulary');
  if (cur.some((v) => v.term.toLowerCase() === item.term.toLowerCase() && v.language === item.language)) return;
  await setItem('vocabulary', [{ ...item, id: uuid(), createdAt: new Date().toISOString() }, ...cur].slice(0, 2000));
}

export function SavedTab({ notes, onOpen, onAddVocab }: { notes: NotesState; onOpen: (videoId: string, ms: number) => void; onAddVocab: (term: string) => void }) {
  const { tr, user } = useApp();
  const [section, setSection] = useState<'notes' | 'vocab'>('notes');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [migrateMsg, setMigrateMsg] = useState<string | null>(null);
  const [vocab, setVocab] = useState<VocabularyItem[]>([]);
  const [term, setTerm] = useState('');
  const [reveal, setReveal] = useState<Set<string>>(new Set());

  useEffect(() => {
    getItem('vocabulary').then(setVocab);
    return onItemChange('vocabulary', setVocab);
  }, []);

  const download = async (format: 'markdown' | 'json') => {
    const content = await notes.exportAs(format);
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutorly-notes.${format === 'json' ? 'json' : 'md'}`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const startEdit = (n: LocalNote) => {
    setEditing(n.id);
    setDraft(n.explanation ?? n.translatedText ?? '');
  };
  const removeVocab = async (id: string) => {
    const next = vocab.filter((i) => i.id !== id);
    setVocab(next);
    await setItem('vocabulary', next);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1" role="tablist" aria-label={tr('tabs.saved')}>
        {(['notes', 'vocab'] as const).map((s) => (
          <button key={s} role="tab" type="button" aria-selected={section === s} onClick={() => setSection(s)} className="focus-ring rounded-lg px-3 py-1 text-sm font-medium" style={section === s ? { background: 'var(--accent-soft)', color: 'var(--accent-text)' } : { color: 'var(--text-2)' }}>
            {s === 'notes' ? tr('saved.notes') : tr('saved.vocab')}
          </button>
        ))}
      </div>

      {section === 'notes' && (
        <Card
          title={`${tr('saved.notes')} · ${notes.mode === 'cloud' ? tr('saved.cloud') : tr('saved.local')}`}
          aside={
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => download('markdown')}>
                {tr('saved.export')} .md
              </Button>
              <Button variant="ghost" size="sm" onClick={() => download('json')}>
                .json
              </Button>
            </div>
          }
        >
          <input type="search" aria-label={tr('saved.search')} placeholder={tr('saved.search')} value={notes.query} onChange={(e) => notes.setQuery(e.target.value)} className="focus-ring mb-2 w-full rounded-lg px-2 py-1.5 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
          {user && notes.pendingMigration > 0 && (
            <div className="mb-2">
              <Banner
                tone="info"
                action={
                  <Button variant="primary" size="sm" onClick={async () => {
                    try {
                      const r = await notes.migrate();
                      setMigrateMsg(`${r.created} ↑ · ${r.skipped} =`);
                    } catch (e) {
                      setMigrateMsg(e instanceof Error ? e.message : String(e));
                    }
                  }}>
                    {tr('saved.migrate')}
                  </Button>
                }
              >
                {tr('saved.pending', { n: notes.pendingMigration })}
              </Banner>
            </div>
          )}
          {migrateMsg && <p className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>{migrateMsg}</p>}
          {notes.error && <Banner tone="error">{notes.error}</Banner>}
          {notes.loading && <Spinner label={tr('common.loading')} />}
          {!notes.loading && notes.notes.length === 0 && <Empty icon="📝">{tr('saved.empty')}</Empty>}
          <ul className="flex flex-col gap-2">
            {notes.notes.map((n) => (
              <li key={n.id} className="card-2 p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-3)' }}>
                  <span className="truncate" title={n.videoTitle ?? undefined}>
                    {n.videoTitle ?? n.videoId ?? tr('source.prov.pasted_text')}
                  </span>
                  {n.videoId && n.timestampMs !== null && (
                    <button type="button" className="focus-ring mono shrink-0 hover:underline" style={{ color: 'var(--accent)' }} onClick={() => onOpen(n.videoId!, n.timestampMs!)}>
                      ⏱ {formatTimestamp(n.timestampMs)}
                    </button>
                  )}
                </div>
                <LangText code={null} className="text-[13px]">
                  {n.originalText}
                </LangText>
                {n.translatedText && <RichText code={n.language} text={n.translatedText} className="mt-1 text-[13px]" />}
                {editing === n.id ? (
                  <form className="mt-1 flex flex-col gap-1" onSubmit={async (e) => { e.preventDefault(); await notes.update(n.id, n.explanation !== null ? { explanation: draft } : { translatedText: draft }); setEditing(null); }}>
                    <textarea aria-label={tr('saved.edit')} value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} className="focus-ring rounded-lg p-1.5 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
                    <div className="flex gap-1">
                      <Button type="submit" variant="primary" size="sm">{tr('saved.save')}</Button>
                      <Button size="sm" onClick={() => setEditing(null)}>{tr('saved.cancel')}</Button>
                    </div>
                  </form>
                ) : (
                  n.explanation && <RichText code={n.language} text={n.explanation} className="mt-1 rounded-lg p-1.5 text-[13px]" />
                )}
                <div className="mt-1 flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => startEdit(n)}>{tr('saved.edit')}</Button>
                  <Button variant="ghost" size="sm" style={{ color: 'var(--danger-text)' }} onClick={() => { if (confirm(tr('saved.deleteConfirm'))) notes.remove(n.id); }}>{tr('revision.delete')}</Button>
                  {n.syncedRemoteId && <Chip tone="teal">{tr('saved.cloud')}</Chip>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {section === 'vocab' && (
        <Card title={tr('saved.vocab')}>
          <form className="mb-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (term.trim()) onAddVocab(term.trim()); setTerm(''); }}>
            <input aria-label={tr('saved.wordPlaceholder')} placeholder={tr('saved.wordPlaceholder')} value={term} onChange={(e) => setTerm(e.target.value)} className="focus-ring min-w-0 flex-1 rounded-lg px-2 py-1.5 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
            <Button type="submit" variant="primary" size="sm" disabled={!term.trim()}>{tr('saved.lookup')}</Button>
          </form>
          <p className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>{tr('saved.vocabHint')}</p>
          {vocab.length === 0 && <Empty icon="🔤">{tr('saved.vocabEmpty')}</Empty>}
          <ul className="flex flex-col gap-1.5">
            {vocab.map((v) => {
              const shown = reveal.has(v.id);
              return (
                <li key={v.id} className="card-2 p-2.5">
                  <button type="button" className="focus-ring flex w-full items-center justify-between text-left" aria-expanded={shown} onClick={() => setReveal((r) => { const n = new Set(r); n.has(v.id) ? n.delete(v.id) : n.add(v.id); return n; })}>
                    <LangText code={v.sourceLanguage} as="span" className="font-medium">{v.term}</LangText>
                    <span className="text-xs" style={{ color: 'var(--text-3)' }}>{v.language}</span>
                  </button>
                  {shown && (
                    <>
                      <RichText code={v.language} text={v.meaning} className="mt-1 text-[13px]" />
                      {v.context && <p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>“{v.context.slice(0, 160)}”</p>}
                      <Button variant="ghost" size="sm" className="mt-1" style={{ color: 'var(--danger-text)' }} onClick={() => removeVocab(v.id)}>{tr('revision.delete')}</Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
