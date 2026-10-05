import { describe, expect, it } from 'vitest';
import { UI_TABLES, bn, completeLocales, en, t } from '@/lib/i18n';
import { UI_LOCALES } from '@/lib/languages';

describe('i18n', () => {
  it('English and Bengali tables are complete and no other locale is offered', () => {
    expect(completeLocales().sort()).toEqual(['bn', 'en']);
    expect(Object.keys(UI_TABLES).sort()).toEqual(UI_LOCALES.slice().sort());
    const keys = Object.keys(en);
    for (const k of keys) expect(typeof (bn as Record<string, string>)[k]).toBe('string');
    expect(Object.keys(bn).length).toBe(keys.length);
  });
  it('interpolates variables and falls back to English for unknown locales', () => {
    expect(t('en')('stuck.selected', { n: 3 })).toBe('3 lines selected');
    expect(t('bn')('stuck.selected', { n: 3 })).toBe('৩টি লাইন নির্বাচিত'.replace('৩', '3'));
    expect(t('hi')('tabs.learn')).toBe('Learn');
  });
  it('never contains the word unlimited', () => {
    for (const tbl of Object.values(UI_TABLES)) for (const v of Object.values(tbl)) expect(v.toLowerCase()).not.toContain('unlimited');
  });
});
