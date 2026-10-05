import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_LEARNING_LANGUAGE, LANGUAGES, SCRIPT_FONTS, UI_LOCALES, fontFor, getLanguage, isSupportedLanguage, mergeRegistry } from '@/lib/languages';
import { LangText, RichText } from '@/ui/components/primitives';

const TWENTY = ['en', 'bn', 'hi', 'ur', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'es', 'pt', 'fr', 'de', 'ar', 'ja', 'ko', 'zh-CN', 'id'];

describe('language registry', () => {
  it('has the twenty learning languages with native names, locales and directions', () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(TWENTY);
    for (const l of LANGUAGES) {
      expect(l.nativeName.length).toBeGreaterThan(0);
      expect(l.locale).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
      expect(l.providers.translate.length).toBeGreaterThan(0);
      expect(SCRIPT_FONTS[l.script]).toBeTruthy();
    }
    expect(getLanguage('ar')?.dir).toBe('rtl');
    expect(getLanguage('ur')?.dir).toBe('rtl');
    expect(LANGUAGES.filter((l) => l.dir === 'rtl').map((l) => l.code)).toEqual(['ur', 'ar']);
  });
  it('defaults learning to Bengali and keeps UI locales separate (en + bn only)', () => {
    expect(DEFAULT_LEARNING_LANGUAGE).toBe('bn');
    expect(UI_LOCALES).toEqual(['en', 'bn']);
  });
  it('resolves aliases and rejects unknown codes', () => {
    expect(getLanguage('zh')?.code).toBe('zh-CN');
    expect(getLanguage('zh-Hans')?.code).toBe('zh-CN');
    expect(getLanguage('pt-BR')?.code).toBe('pt');
    expect(getLanguage('EN')?.code).toBe('en');
    expect(getLanguage('sw')).toBeUndefined();
    expect(isSupportedLanguage('tlh')).toBe(false);
  });
  it('never claims live verification by default; backend flags override', () => {
    expect(LANGUAGES.every((l) => l.capabilities.verifiedLive === false)).toBe(true);
    const merged = mergeRegistry([{ code: 'ur', direction: 'rtl', capabilities: { translate: true, explain: false, practice: false, ui: false, verifiedLive: true } }]);
    expect(merged.get('ur')?.capabilities.explain).toBe(false);
    expect(merged.get('ur')?.capabilities.verifiedLive).toBe(true);
    expect(merged.get('bn')?.capabilities.explain).toBe(true);
    expect(getLanguage('ur', merged)?.capabilities.practice).toBe(false);
  });
  it('picks script-aware fonts', () => {
    expect(fontFor('bn')).toContain('Bengali');
    expect(fontFor('ar')).toContain('Arabic');
    expect(fontFor('xx')).toBe(SCRIPT_FONTS.latin);
  });
});

describe('LangText / RichText rendering', () => {
  it('sets lang and dir and keeps Unicode intact', () => {
    const html = renderToStaticMarkup(<LangText code="bn">একটি ফর লুপ</LangText>);
    expect(html).toContain('lang="bn"');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('একটি ফর লুপ');
    expect(renderToStaticMarkup(<LangText code={null}>x</LangText>)).toContain('dir="auto"');
  });
  it('renders RTL for Urdu and Arabic', () => {
    expect(renderToStaticMarkup(<LangText code="ur">لوپ کوڈ دہراتا ہے</LangText>)).toContain('dir="rtl"');
    expect(renderToStaticMarkup(<LangText code="ar">حلقة</LangText>)).toContain('dir="rtl"');
  });
  it('keeps backtick code as <code> text nodes (no HTML injection) with indentation preserved', () => {
    const html = renderToStaticMarkup(<RichText code="bn" text={'লুপ: `for i in range(3):` <b>x</b>\n    `print(i)`'} />);
    expect(html).toContain('<code');
    expect(html).toContain('for i in range(3):');
    expect(html).not.toContain('<b>x</b>'); // escaped
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('    '); // indentation preserved in whitespace-pre-wrap text
  });
  it('wraps long CJK text', () => {
    expect(renderToStaticMarkup(<LangText code="ja">{'あ'.repeat(500)}</LangText>)).toContain('break-words');
  });
});
