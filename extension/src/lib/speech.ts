/**
 * Read explanations aloud with the browser's own speech synthesis.
 * No network, no quota, no keys: the voice comes from the learner's operating system, so quality
 * and availability vary by language. When no voice exists for the language we say so honestly
 * instead of falling back to an English voice mangling Bengali text.
 */
import { getLanguage } from './languages';

/** Strip code (backtick segments, indented code lines) so the voice does not read `for i in range(3)`. */
export function speakableText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .split('\n')
    .filter((line) => !looksLikeCode(line))
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Heuristic for a Python-looking line (also after a leading `[FIXTURE]`-style tag). */
export function looksLikeCode(line: string): boolean {
  if (/^\s{2,}\S/.test(line)) return true; // indented block
  const t = line.replace(/^\s*\[[^\]]*\]\s*/, '').trim();
  if (!t) return false;
  if (/^(def|class|for|while|if|elif|else|import|from|print|return|with|try|except|lambda|async|await)\b/.test(t) && /[:()=]/.test(t)) return true;
  if (/^[A-Za-z_][\w.]*\s*(=|\+=|-=)\s*\S/.test(t) && !/\s(is|are|was|means|equals)\s/i.test(t)) return true; // x = 5
  if (/^[A-Za-z_][\w.]*\([^)]*\)\s*$/.test(t)) return true; // print(x)
  return false;
}

export interface VoiceLike {
  lang: string;
  name: string;
  localService?: boolean;
  default?: boolean;
}

/** Pick the best voice for a learning-language code: exact locale, then same language, preferring local voices. */
export function pickVoice<V extends VoiceLike>(voices: V[], code: string): V | null {
  const info = getLanguage(code);
  const locale = (info?.locale ?? code).toLowerCase().replace('_', '-');
  const lang = locale.split('-')[0];
  const norm = (v: V) => v.lang.toLowerCase().replace('_', '-');
  const score = (v: V) => (norm(v) === locale ? 4 : norm(v).split('-')[0] === lang ? 2 : 0) + (v.localService ? 1 : 0) + (v.default ? 0.5 : 0);
  const best = voices.filter((v) => score(v) >= 2).sort((a, b) => score(b) - score(a))[0];
  return best ?? null;
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** Voices load asynchronously in Chrome; resolve once they are available (or after a short wait). */
export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([]);
  const now = window.speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      window.speechSynthesis.removeEventListener('voiceschanged', done);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, timeoutMs);
  });
}
