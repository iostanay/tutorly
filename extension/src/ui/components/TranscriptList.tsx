import { useEffect, useRef } from 'react';
import { formatTimestamp } from '@/lib/captions/parse';
import type { CaptionSource } from '@/lib/captions/types';
import { useApp } from '../AppContext';
import { LangText } from './primitives';

export function TranscriptList({
  source,
  selection,
  activeIndex,
  translations,
  onSelect,
  onSeek,
}: {
  source: CaptionSource;
  selection: number[];
  activeIndex: number;
  translations: Map<string, string>;
  onSelect: (index: number, mode: 'single' | 'range' | 'toggle') => void;
  onSeek: (ms: number) => void;
}) {
  const { tr, prefs } = useApp();
  const listRef = useRef<HTMLOListElement>(null);
  const selected = new Set(selection);

  // Keep the active cue in view while playing (unless the user has a selection).
  useEffect(() => {
    if (activeIndex < 0 || selection.length > 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, selection.length]);

  return (
    <div>
      <p className="mb-1 text-xs" style={{ color: 'var(--text-3)' }} id="transcript-help">
        {selection.length ? tr('stuck.selected', { n: selection.length }) : tr('transcript.help')}
      </p>
      <ol
        ref={listRef}
        aria-describedby="transcript-help"
        aria-multiselectable="true"
        role="listbox"
        className="scroll-thin max-h-72 overflow-y-auto rounded-lg" style={{ border: '1px solid var(--border)' }}
        onKeyDown={(e) => {
          const cur = selection.length ? selection[selection.length - 1]! : activeIndex >= 0 ? activeIndex : 0;
          if (e.key === 'ArrowDown' && cur + 1 < source.cues.length) {
            e.preventDefault();
            onSelect(cur + 1, e.shiftKey ? 'range' : 'single');
            listRef.current?.querySelector<HTMLElement>(`[data-index="${cur + 1}"]`)?.focus();
          } else if (e.key === 'ArrowUp' && cur > 0) {
            e.preventDefault();
            onSelect(cur - 1, e.shiftKey ? 'range' : 'single');
            listRef.current?.querySelector<HTMLElement>(`[data-index="${cur - 1}"]`)?.focus();
          }
        }}
      >
        {source.cues.map((cue) => {
          const isSel = selected.has(cue.index);
          const isActive = cue.index === activeIndex;
          const translated = translations.get(cue.id);
          return (
            <li
              key={cue.id}
              data-index={cue.index}
              role="option"
              aria-selected={isSel}
              tabIndex={isSel || (selection.length === 0 && cue.index === 0) ? 0 : -1}
              onClick={(e) => onSelect(cue.index, e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'single')}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  onSelect(cue.index, e.shiftKey ? 'range' : 'toggle');
                }
              }}
              className="focus-ring flex cursor-pointer gap-2 px-2 py-1.5 text-sm"
              style={{
                borderBottom: '1px solid var(--border)',
                background: isSel ? 'var(--accent-soft)' : isActive ? 'var(--teal-soft)' : undefined,
                boxShadow: isActive && !isSel ? 'inset 3px 0 0 var(--teal)' : isSel ? 'inset 3px 0 0 var(--accent)' : undefined,
              }}
            >
              {cue.startMs !== null ? (
                <button
                  type="button"
                  className="focus-ring mono shrink-0 self-start rounded text-xs hover:underline"
                  style={{ color: 'var(--accent)' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(cue.startMs!);
                  }}
                  aria-label={tr('stuck.seek', { ts: formatTimestamp(cue.startMs ?? 0) })}
                >
                  {formatTimestamp(cue.startMs)}
                </button>
              ) : (
                <span className="mono shrink-0 text-xs" style={{ color: 'var(--text-3)' }}>—</span>
              )}
              <div className="min-w-0 flex-1">
                <LangText code={source.sourceLanguage} as="span">
                  {cue.text}
                </LangText>
                {translated && (
                  <LangText code={prefs.contentLanguage} className="mt-0.5" style={{ color: 'var(--text-2)' }}>
                    {translated}
                  </LangText>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
