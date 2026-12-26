import { describe, expect, it } from 'vitest';
import { dictionaries, isLang, langFromAccept, LANGS, money, percent } from '@/lib/i18n';

describe('i18n', () => {
  it('a toutes les clés, non vides, dans les trois langues', () => {
    const keys = Object.keys(dictionaries.fr).sort();
    for (const lang of LANGS) {
      expect(Object.keys(dictionaries[lang]).sort()).toEqual(keys);
      for (const k of keys) expect((dictionaries[lang] as Record<string, string>)[k].trim().length, `${lang}.${k}`).toBeGreaterThan(0);
    }
  });
  it('mêmes nombres d’éléments de forfait dans chaque langue', () => {
    for (const k of ['planBaseItems', 'planPremiumItems', 'planVipItems'] as const) {
      const counts = LANGS.map((l) => dictionaries[l][k].split('|').length);
      expect(new Set(counts).size).toBe(1);
    }
  });
  it('choisit la langue depuis Accept-Language', () => {
    expect(langFromAccept('es-ES,es;q=0.9,en;q=0.8')).toBe('es');
    expect(langFromAccept('de-DE,en-US;q=0.7')).toBe('en');
    expect(langFromAccept('de-DE')).toBe('fr');
    expect(langFromAccept(null)).toBe('fr');
    expect(isLang('fr')).toBe(true);
    expect(isLang('de')).toBe(false);
  });
  it('formate les montants en dollars canadiens', () => {
    expect(money(123456, 'en')).toContain('1,234.56');
    expect(money(123456, 'fr')).toMatch(/1\s?234,56/);
  });
  it('formate les variations selon la langue (virgule en français)', () => {
    expect(percent(17.2, 'fr')).toMatch(/^\+17,2\s%$/);
    expect(percent(-11.5, 'en')).toBe('-11.5%');
    expect(percent(0, 'en')).toBe('0%');
  });
});
