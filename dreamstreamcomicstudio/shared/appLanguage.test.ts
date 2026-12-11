import { describe, expect, it } from 'vitest';
import { APP_LANGUAGES, appDir, appLanguage, languageName, ownLanguageName } from './appLanguage';
import { LANGUAGES } from './comic/languages';

describe('the app language (owner decision 24)', () => {
  it('is English, left to right, and the only app language there is', () => {
    expect(appLanguage()).toBe('en');
    expect(appDir()).toBe('ltr');
    expect(APP_LANGUAGES).toEqual(['en']);
  });

  it('names every supported language in English, whatever language the comic is in', () => {
    expect(languageName('te')).toBe('Telugu');
    expect(languageName('te-IN')).toBe('Telugu');
    expect(languageName('zh-CN')).toBe('Chinese (Simplified)');
    expect(languageName('ar')).toBe('Arabic');
    expect(languageName('en')).toBe('English');
    for (const l of LANGUAGES) expect(languageName(l.code), l.code).toMatch(/^[A-Za-z ()]+$/);
  });

  it('keeps an unknown code as it is', () => {
    expect(languageName('xx')).toBe('xx');
    expect(ownLanguageName('xx')).toBeUndefined();
  });

  it("gives a language's own name only when it differs from the English one (secondary text)", () => {
    expect(ownLanguageName('te')).toBe('తెలుగు');
    expect(ownLanguageName('es')).toBe('Español');
    expect(ownLanguageName('en')).toBeUndefined();
  });
});
