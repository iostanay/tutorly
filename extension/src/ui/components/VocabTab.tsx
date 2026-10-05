import { useEffect, useState } from 'react';
import { type VocabularyItem, getItem, onItemChange, setItem, uuid } from '@/lib/storage';
import { useApp } from '../AppContext';
import { Button, Empty, LangText, Section } from './primitives';

export async function addVocabulary(item: Omit<VocabularyItem, 'id' | 'createdAt'>): Promise<void> {
  const cur = await getItem('vocabulary');
  const dup = cur.find((v) => v.term.toLowerCase() === item.term.toLowerCase() && v.language === item.language);
  if (dup) return;
  await setItem('vocabulary', [{ ...item, id: uuid(), createdAt: new Date().toISOString() }, ...cur].slice(0, 2000));
}

export function VocabTab({ onAddManual }: { onAddManual: (term: string) => void }) {
  const { strings } = useApp();
  const [items, setItems] = useState<VocabularyItem[]>([]);
  const [term, setTerm] = useState('');
  const [reveal, setReveal] = useState<Set<string>>(new Set());

  useEffect(() => {
    getItem('vocabulary').then(setItems);
    return onItemChange('vocabulary', setItems);
  }, []);

  const remove = async (id: string) => {
    const next = items.filter((i) => i.id !== id);
    setItems(next);
    await setItem('vocabulary', next);
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title={strings.tabs.vocab}>
        <form
          className="mb-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (term.trim()) onAddManual(term.trim());
            setTerm('');
          }}
        >
          <input
            aria-label="Word or phrase"
            placeholder="Word or phrase from the selected passage"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="focus-ring flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800"
          />
          <Button type="submit" variant="primary" disabled={!term.trim()}>
            Look up & save
          </Button>
        </form>
        <p className="mb-2 text-xs text-slate-500">Revision: click a card to reveal the meaning.</p>
        {items.length === 0 && <Empty>No saved words yet. Save key terms from an explanation.</Empty>}
        <ul className="flex flex-col gap-2">
          {items.map((v) => {
            const shown = reveal.has(v.id);
            return (
              <li key={v.id} className="rounded-md border border-slate-200 p-2 dark:border-slate-700">
                <button
                  type="button"
                  className="focus-ring flex w-full items-center justify-between text-left"
                  aria-expanded={shown}
                  onClick={() =>
                    setReveal((r) => {
                      const n = new Set(r);
                      if (n.has(v.id)) n.delete(v.id);
                      else n.add(v.id);
                      return n;
                    })
                  }
                >
                  <LangText code={v.sourceLanguage} as="span" className="font-medium">
                    {v.term}
                  </LangText>
                  <span className="text-xs text-slate-500">{v.language}</span>
                </button>
                {shown && (
                  <>
                    <LangText code={v.language} className="mt-1 text-sm">
                      {v.meaning}
                    </LangText>
                    {v.context && <p className="mt-1 text-xs text-slate-500">“{v.context.slice(0, 160)}”</p>}
                    <Button variant="ghost" className="mt-1 px-2 py-0.5 text-xs text-red-700 dark:text-red-300" onClick={() => remove(v.id)}>
                      Remove
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
