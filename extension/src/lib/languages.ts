/**
 * Central language registry (20 learning languages). Mirrors backend/app/languages.py, which is
 * the source of truth for provider capability flags; the panel also fetches GET /v1/languages
 * and overlays live capability flags when the backend is reachable.
 *
 * `translate` codes verified against Cloud Translation v2 docs (2026-10-05). Explanation /
 * practice are enabled for all 20 but `verifiedLive` stays false until live_check evidence exists.
 */
export type TextDirection = 'ltr' | 'rtl';
export type Script =
  | 'latin'
  | 'bengali'
  | 'devanagari'
  | 'arabic'
  | 'tamil'
  | 'telugu'
  | 'gujarati'
  | 'kannada'
  | 'malayalam'
  | 'gurmukhi'
  | 'japanese'
  | 'korean'
  | 'han';

export interface Capabilities {
  translate: boolean;
  explain: boolean;
  practice: boolean;
  ui: boolean;
  verifiedLive: boolean;
}

export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  locale: string;
  dir: TextDirection;
  script: Script;
  providers: { translate: string; gemini: string };
  capabilities: Capabilities;
}

const L = (
  code: string,
  name: string,
  nativeName: string,
  locale: string,
  dir: TextDirection,
  script: Script,
  translate: string,
  gemini: string,
  ui = false,
): LanguageInfo => ({
  code,
  name,
  nativeName,
  locale,
  dir,
  script,
  providers: { translate, gemini },
  capabilities: { translate: true, explain: true, practice: true, ui, verifiedLive: false },
});

export const LANGUAGES: readonly LanguageInfo[] = [
  L('en', 'English', 'English', 'en-US', 'ltr', 'latin', 'en', 'English', true),
  L('bn', 'Bengali', 'বাংলা', 'bn-BD', 'ltr', 'bengali', 'bn', 'Bengali (Bangla)', true),
  L('hi', 'Hindi', 'हिन्दी', 'hi-IN', 'ltr', 'devanagari', 'hi', 'Hindi'),
  L('ur', 'Urdu', 'اردو', 'ur-PK', 'rtl', 'arabic', 'ur', 'Urdu'),
  L('ta', 'Tamil', 'தமிழ்', 'ta-IN', 'ltr', 'tamil', 'ta', 'Tamil'),
  L('te', 'Telugu', 'తెలుగు', 'te-IN', 'ltr', 'telugu', 'te', 'Telugu'),
  L('mr', 'Marathi', 'मराठी', 'mr-IN', 'ltr', 'devanagari', 'mr', 'Marathi'),
  L('gu', 'Gujarati', 'ગુજરાતી', 'gu-IN', 'ltr', 'gujarati', 'gu', 'Gujarati'),
  L('kn', 'Kannada', 'ಕನ್ನಡ', 'kn-IN', 'ltr', 'kannada', 'kn', 'Kannada'),
  L('ml', 'Malayalam', 'മലയാളം', 'ml-IN', 'ltr', 'malayalam', 'ml', 'Malayalam'),
  L('pa', 'Punjabi', 'ਪੰਜਾਬੀ', 'pa-IN', 'ltr', 'gurmukhi', 'pa', 'Punjabi (Gurmukhi)'),
  L('es', 'Spanish', 'Español', 'es-ES', 'ltr', 'latin', 'es', 'Spanish'),
  L('pt', 'Portuguese', 'Português', 'pt-BR', 'ltr', 'latin', 'pt', 'Portuguese'),
  L('fr', 'French', 'Français', 'fr-FR', 'ltr', 'latin', 'fr', 'French'),
  L('de', 'German', 'Deutsch', 'de-DE', 'ltr', 'latin', 'de', 'German'),
  L('ar', 'Arabic', 'العربية', 'ar-SA', 'rtl', 'arabic', 'ar', 'Arabic (Modern Standard)'),
  L('ja', 'Japanese', '日本語', 'ja-JP', 'ltr', 'japanese', 'ja', 'Japanese'),
  L('ko', 'Korean', '한국어', 'ko-KR', 'ltr', 'korean', 'ko', 'Korean'),
  L('zh-CN', 'Chinese (Simplified)', '简体中文', 'zh-CN', 'ltr', 'han', 'zh-CN', 'Simplified Chinese'),
  L('id', 'Indonesian', 'Bahasa Indonesia', 'id-ID', 'ltr', 'latin', 'id', 'Indonesian'),
] as const;

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
export const DEFAULT_LEARNING_LANGUAGE = 'bn';
export const DEFAULT_UI_LANGUAGE = 'en';
export const UI_LOCALES = LANGUAGES.filter((l) => l.capabilities.ui).map((l) => l.code);

const ALIASES: Record<string, string> = { zh: 'zh-CN', 'zh-hans': 'zh-CN', 'zh-cn': 'zh-CN', 'pt-br': 'pt', 'pt-pt': 'pt', in: 'id' };

export function getLanguage(code: string | null | undefined, overrides?: Map<string, LanguageInfo>): LanguageInfo | undefined {
  if (!code) return undefined;
  const lower = code.trim().toLowerCase();
  const canon = ALIASES[lower] ?? LANGUAGES.find((l) => l.code.toLowerCase() === lower)?.code ?? LANGUAGES.find((l) => l.code.toLowerCase() === lower.split('-')[0])?.code;
  if (!canon) return undefined;
  return overrides?.get(canon) ?? LANGUAGES.find((l) => l.code === canon);
}

export function isSupportedLanguage(code: string): boolean {
  return getLanguage(code) !== undefined;
}

/** Font stacks per script so Bengali/Devanagari/Arabic/etc. render with system fonts. */
export const SCRIPT_FONTS: Record<Script, string> = {
  latin: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  bengali: '"Noto Sans Bengali", "Bangla Sangam MN", "Nirmala UI", "Vrinda", system-ui, sans-serif',
  devanagari: '"Noto Sans Devanagari", "Devanagari Sangam MN", "Nirmala UI", "Mangal", system-ui, sans-serif',
  arabic: '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", "Tahoma", system-ui, sans-serif',
  tamil: '"Noto Sans Tamil", "Tamil Sangam MN", "Nirmala UI", "Latha", system-ui, sans-serif',
  telugu: '"Noto Sans Telugu", "Telugu Sangam MN", "Nirmala UI", "Gautami", system-ui, sans-serif',
  gujarati: '"Noto Sans Gujarati", "Gujarati Sangam MN", "Nirmala UI", "Shruti", system-ui, sans-serif',
  kannada: '"Noto Sans Kannada", "Kannada Sangam MN", "Nirmala UI", "Tunga", system-ui, sans-serif',
  malayalam: '"Noto Sans Malayalam", "Malayalam Sangam MN", "Nirmala UI", "Kartika", system-ui, sans-serif',
  gurmukhi: '"Noto Sans Gurmukhi", "Gurmukhi MN", "Nirmala UI", "Raavi", system-ui, sans-serif',
  japanese: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "Meiryo", system-ui, sans-serif',
  korean: '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif',
  han: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif',
};

export function fontFor(code: string | null | undefined): string {
  const info = getLanguage(code);
  return SCRIPT_FONTS[info?.script ?? 'latin'];
}

/** Merge live capability flags from GET /v1/languages (backend is authoritative). */
export function mergeRegistry(remote: Array<{ code: string; capabilities: Capabilities; direction: 'ltr' | 'rtl' }> | null | undefined): Map<string, LanguageInfo> {
  const map = new Map<string, LanguageInfo>();
  for (const l of LANGUAGES) map.set(l.code, l);
  for (const r of remote ?? []) {
    const base = map.get(r.code);
    if (base) map.set(r.code, { ...base, dir: r.direction, capabilities: { ...base.capabilities, ...r.capabilities } });
  }
  return map;
}
