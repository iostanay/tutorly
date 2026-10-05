/**
 * chrome.storage.local wrapper with typed keys. Guest notes/vocab live here until the user
 * signs in and explicitly migrates them.
 */
import { DEFAULT_LEARNING_LANGUAGE as DEFAULT_CONTENT_LANGUAGE, DEFAULT_UI_LANGUAGE } from './languages';

export interface Preferences {
  /** Learning (content) language — separate from the interface language. */
  contentLanguage: string;
  uiLanguage: string;
  theme: 'system' | 'light' | 'dark';
  explainMode: 'simple' | 'detailed';
  /** Opt-in: translate timed captions in small prefetched batches. */
  autoTranslateCaptions: boolean;
  /** Visible dev-only demo switch; the backend decides whether fixture mode is allowed. */
  showProvenanceDetails: boolean;
}

export interface LocalNote {
  id: string; // uuid
  videoId: string | null;
  videoUrl: string | null;
  videoTitle: string | null;
  timestampMs: number | null;
  originalText: string;
  translatedText: string | null;
  explanation: string | null;
  language: string;
  createdAt: string; // ISO
  updatedAt: string;
  /** Set when this note has been migrated to the cloud (dedupe key = id). */
  syncedRemoteId?: string;
}

export interface VocabularyItem {
  id: string;
  term: string;
  meaning: string;
  language: string;
  sourceLanguage: string | null;
  context: string;
  videoId: string | null;
  createdAt: string;
}

export interface LocalQuizAttempt {
  id: string;
  videoId: string | null;
  language: string;
  score: number;
  total: number;
  createdAt: string;
  answers: number[];
  questions: unknown; // QuizQuestion[]; kept opaque here
}

export interface RevisionCard {
  id: string; // local uuid; also sent as clientId for cloud dedupe
  remoteId?: string;
  videoId: string | null;
  videoUrl: string | null;
  videoTitle: string | null;
  timestampMs: number | null;
  passage: string;
  question: { question: string; choices: string[]; correctIndex: number; explanation: string };
  chosenIndex: number;
  feedback: string;
  language: string;
  status: 'due' | 'mastered';
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface GuestToken {
  token: string;
  expiresAt: number;
}

interface Schema {
  preferences: Preferences;
  localNotes: LocalNote[];
  vocabulary: VocabularyItem[];
  quizAttempts: LocalQuizAttempt[];
  revisionCards: RevisionCard[];
  guestToken: GuestToken | null;
  supabaseSession: unknown | null;
}

export const DEFAULT_PREFERENCES: Preferences = {
  contentLanguage: DEFAULT_CONTENT_LANGUAGE,
  uiLanguage: DEFAULT_UI_LANGUAGE,
  theme: 'system',
  explainMode: 'simple',
  autoTranslateCaptions: false,
  showProvenanceDetails: true,
};

const DEFAULTS: Schema = {
  preferences: DEFAULT_PREFERENCES,
  localNotes: [],
  vocabulary: [],
  quizAttempts: [],
  revisionCards: [],
  guestToken: null,
  supabaseSession: null,
};

type Key = keyof Schema;

function area() {
  return chrome.storage.local;
}

export async function getItem<K extends Key>(key: K): Promise<Schema[K]> {
  const r = await area().get(key);
  const v = r[key];
  if (v === undefined || v === null) return DEFAULTS[key];
  if (key === 'preferences') return { ...DEFAULT_PREFERENCES, ...(v as Partial<Preferences>) } as Schema[K];
  return v as Schema[K];
}

export async function setItem<K extends Key>(key: K, value: Schema[K]): Promise<void> {
  await area().set({ [key]: value });
}

export async function removeItems(keys: Key[]): Promise<void> {
  await area().remove(keys);
}

export function onItemChange<K extends Key>(key: K, cb: (value: Schema[K]) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(key in changes)) return;
    const nv = changes[key]?.newValue;
    cb((nv ?? DEFAULTS[key]) as Schema[K]);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function uuid(): string {
  return crypto.randomUUID();
}

/** Session-specific state removed on logout. Local notes are kept (they belong to the device). */
export async function clearSessionState(): Promise<void> {
  await removeItems(['supabaseSession', 'guestToken']);
}
