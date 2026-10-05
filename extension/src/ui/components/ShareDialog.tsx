import { useEffect, useRef, useState } from 'react';
import { fontFor, getLanguage } from '@/lib/languages';
import { type LessonCard, lessonLink, lessonText, renderLessonImage } from '@/lib/share';
import { useApp } from '../AppContext';
import { Banner, Button, RichText } from './primitives';

/** Explicit, preview-first sharing. Only the LessonCard fields leave this dialog. */
export function ShareDialog({ card, onClose }: { card: LessonCard; onClose: () => void }) {
  const { tr } = useApp();
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  const [imgError, setImgError] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const text = lessonText(card);
  const link = lessonLink(card);
  const lang = getLanguage(card.language);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = async (what: 'text' | 'link') => {
    const value = what === 'text' ? text : link ?? '';
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* clipboard may be unavailable; the preview is selectable */
    }
  };

  const download = () => {
    const url = renderLessonImage(card, fontFor(card.language), lang?.dir ?? 'ltr');
    if (!url) {
      setImgError(true);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutorly-lesson${card.timestampMs !== null ? `-${Math.floor(card.timestampMs / 1000)}s` : ''}.png`;
    a.click();
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center" style={{ background: 'rgba(15, 23, 42, 0.45)' }} onClick={onClose}>
      <div className="card fade-in max-h-[90vh] w-full max-w-md overflow-y-auto p-4" style={{ boxShadow: 'var(--shadow-md)' }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start justify-between gap-2">
          <h2 id="share-title" className="text-base font-semibold">
            {tr('share.heading')}
          </h2>
          <button ref={closeRef} type="button" className="focus-ring rounded-lg px-2.5 py-1 text-xs font-medium" style={{ color: 'var(--accent)' }} onClick={onClose}>
            {tr('share.close')}
          </button>
        </div>
        <p className="mb-3 text-xs" style={{ color: 'var(--text-2)' }}>
          {tr('share.intro')}
        </p>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>
          {tr('share.preview')}
        </p>
        <div className="card-2 p-3" style={{ borderTop: '4px solid var(--accent)' }}>
          <p className="text-sm font-semibold">{card.videoTitle ?? 'YouTube lesson'}</p>
          {link && (
            <p className="mono mt-0.5 break-all text-xs" style={{ color: 'var(--accent)' }}>
              {card.timestampMs !== null ? `${Math.floor(card.timestampMs / 1000)}s · ` : ''}
              {link}
            </p>
          )}
          <p className="mt-2 text-[13px] italic" style={{ color: 'var(--text-2)' }}>
            “{card.passage}”
          </p>
          <RichText code={card.language} text={card.explanation} className="mt-2 text-[14px]" />
          {card.example && <RichText code={card.language} text={`Example: ${card.example}`} className="mt-1 text-[13px]" />}
          {card.question ? (
            <div className="mt-2 text-[13px]">
              <RichText code={card.language} text={card.question.question} className="font-medium" />
              <ol className="mt-1 pl-4" style={{ listStyle: 'upper-alpha' }}>
                {card.question.choices.map((c, i) => (
                  <li key={i}>
                    <RichText code={card.language} text={c} as="span" />
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="mt-2 text-xs" style={{ color: 'var(--text-3)' }}>
              {tr('share.needQuestion')}
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button variant="primary" size="sm" onClick={() => copy('text')}>
            {copied === 'text' ? tr('share.copied') : tr('share.copyText')}
          </Button>
          {link && (
            <Button size="sm" onClick={() => copy('link')}>
              {copied === 'link' ? tr('share.copied') : tr('share.copyLink')}
            </Button>
          )}
          <Button size="sm" onClick={download}>
            {tr('share.image')}
          </Button>
        </div>
        {link && (
          <p className="mt-2 text-[11px]" style={{ color: 'var(--text-3)' }}>
            {tr('share.linkNote')}
          </p>
        )}
        {imgError && (
          <div className="mt-2">
            <Banner tone="error">{tr('error.generic')}</Banner>
          </div>
        )}
      </div>
    </div>
  );
}
