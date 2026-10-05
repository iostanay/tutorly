import { useCallback, useEffect, useRef, useState } from 'react';
import { getLanguage } from '@/lib/languages';
import { loadVoices, pickVoice, speakableText, speechSupported } from '@/lib/speech';
import { useApp } from '../AppContext';
import { IconSpeaker, IconStop } from './icons';
import { Button } from './primitives';

type Status = 'idle' | 'speaking' | 'novoice' | 'unsupported' | 'empty';

/**
 * "Listen" — reads text aloud with the system voice for its language.
 * Pauses the video first (via onBeforeSpeak) so two audio streams never overlap; pressing again stops.
 */
export function SpeakButton({ text, code, onBeforeSpeak, size = 'sm' }: { text: string; code: string | null | undefined; onBeforeSpeak?: () => void; size?: 'sm' | 'md' }) {
  const { tr } = useApp();
  const [status, setStatus] = useState<Status>('idle');
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const lang = getLanguage(code);

  const stop = useCallback(() => {
    if (speechSupported()) window.speechSynthesis.cancel();
    utterRef.current = null;
    setStatus('idle');
  }, []);

  // Stop when the text changes (new card / new mode) or the component unmounts.
  useEffect(() => () => stop(), [text, stop]);

  const speak = async () => {
    if (status === 'speaking') {
      stop();
      return;
    }
    if (!speechSupported()) {
      setStatus('unsupported');
      return;
    }
    const spoken = speakableText(text);
    if (!spoken) {
      setStatus('empty');
      return;
    }
    const voice = pickVoice(await loadVoices(), code ?? 'en');
    if (!voice) {
      setStatus('novoice');
      return;
    }
    onBeforeSpeak?.();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(spoken);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    u.onend = () => {
      if (utterRef.current === u) {
        utterRef.current = null;
        setStatus('idle');
      }
    };
    u.onerror = u.onend;
    utterRef.current = u;
    setStatus('speaking');
    window.speechSynthesis.speak(u);
  };

  const label = status === 'speaking' ? tr('speech.stop') : tr('speech.listen');
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Button size={size} variant={status === 'speaking' ? 'teal' : 'secondary'} onClick={speak} aria-pressed={status === 'speaking'} title={tr('speech.title', { lang: lang?.nativeName ?? code ?? '' })}>
        {status === 'speaking' ? <IconStop size={14} /> : <IconSpeaker size={15} />} {label}
      </Button>
      {status === 'novoice' && (
        <span role="status" className="text-xs" style={{ color: 'var(--warn-text)' }}>
          {tr('speech.noVoice', { lang: lang?.nativeName ?? code ?? '' })}
        </span>
      )}
      {status === 'unsupported' && (
        <span role="status" className="text-xs" style={{ color: 'var(--warn-text)' }}>
          {tr('speech.unsupported')}
        </span>
      )}
      {status === 'empty' && (
        <span role="status" className="text-xs" style={{ color: 'var(--text-3)' }}>
          {tr('speech.onlyCode')}
        </span>
      )}
    </span>
  );
}
