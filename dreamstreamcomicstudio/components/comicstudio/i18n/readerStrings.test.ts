import { describe, expect, it } from 'vitest';
import { LANGUAGES, SCRIPTS } from '../../../shared/comic/languages';
import { fullStop, READER_STRINGS, readerLangTag, readerString, readerStrings, readerT, withoutFullStop, type ReaderStringKey } from './readerStrings';

const KEYS = Object.keys(READER_STRINGS.en) as ReaderStringKey[];
const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort();

// Completeness, interpolation and fallback are covered in readerLanguage.test.ts; these guard quality.
describe('readerStrings quality', () => {
  it('keeps exactly the same {placeholders} as English for every key in every language', () => {
    for (const l of LANGUAGES) {
      for (const k of KEYS) expect(placeholders(readerStrings(l.code)[k]), `${l.code}.${k}`).toEqual(placeholders(READER_STRINGS.en[k]!));
    }
  });

  it('non-Latin tables are written in their own script (no English left behind)', () => {
    for (const l of LANGUAGES.filter((x) => x.script !== 'Latn')) {
      const letters = KEYS.map((k) => readerStrings(l.code)[k]).join(' ').match(/\p{L}/gu) || [];
      const own = letters.filter((ch) => SCRIPTS[l.script].letters.test(ch)).length;
      expect(own / letters.length, l.code).toBeGreaterThan(0.8);
    }
  });

  it('region tags resolve to the table; a missing variable stays visible instead of "undefined"', () => {
    expect(readerString('te-IN', 'language')).toBe(readerString('te', 'language'));
    expect(readerString('te', 'language')).not.toBe('Language');
    expect(readerString('en', 'pageOf', { n: 3 })).toBe('Page 3 of {total}');
  });
});

// fx-readerchrome: the immersive and public reader chrome in every reader language.
describe('reader chrome strings (fx-readerchrome)', () => {
  const CHROME: ReaderStringKey[] = ['pagesOf', 'insideCover', 'shareComic', 'preparingDownload', 'startFromBeginning', 'linkCopied', 'readHere', 'opening', 'more', 'report', 'madeWith', 'closeReader', 'readerSettings', 'downloadPdf', 'downloadImages', 'downloadAll', 'preparingImages', 'preparingAll', 'dismiss'];

  it('every reader language has its own words for the chrome (none left in English)', () => {
    for (const l of LANGUAGES.filter((x) => x.code !== 'en')) {
      for (const k of CHROME) expect(readerString(l.code, k), `${l.code}.${k}`).not.toBe(readerString('en', k));
    }
  });

  it('Handmade Books’ "Their page" has its own words in every reader language, English kept as it was', () => {
    const THEIR: ReaderStringKey[] = ['theirPage', 'backToComicPage', 'theirPageSheet', 'theirPageLayer', 'handwrittenPage', 'handwrittenPageOf'];
    for (const l of LANGUAGES.filter((x) => x.code !== 'en')) {
      for (const k of THEIR) expect(readerString(l.code, k), `${l.code}.${k}`).not.toBe(readerString('en', k));
    }
    const t = readerT('en');
    expect(t('theirPage')).toBe('Their page');
    expect(t('backToComicPage')).toBe('Back to the comic page');
    expect(t('theirPageSheet')).toBe('Their page: the handwritten page this page came from');
    expect(t('theirPageLayer')).toBe('Their page: the handwritten page this page came from. Press Escape to go back to the comic page.');
    expect(t('handwrittenPage')).toBe('The handwritten page');
    expect(t('handwrittenPageOf', { n: 1, total: 2 })).toBe('The handwritten page 1 of 2');
  });

  it('Read to me has its own words in every reader language (fn-readaloud)', () => {
    const READ: ReaderStringKey[] = ['readToMe', 'previousLine', 'nextLine', 'readingSpeed', 'stopReading', 'flagLine', 'lineFlagged', 'skipSoundEffects'];
    for (const l of LANGUAGES.filter((x) => x.code !== 'en')) {
      for (const k of READ) expect(readerString(l.code, k), `${l.code}.${k}`).not.toBe(readerString('en', k));
    }
    expect(readerT('en')('readToMe')).toBe('Read to me');
    expect(readerT('ar')('readToMe')).toBe('اقرأ لي');
  });

  it('English keeps the words these surfaces always used', () => {
    const t = readerT('en');
    expect(t('pageOf', { n: 11, total: 12 })).toBe('Page 11 of 12');
    expect(t('pagesOf', { from: 4, to: 5, total: 12 })).toBe('Pages 4–5 of 12');
    expect(t('shareComic')).toBe('Share this comic');
    expect(t('preparingDownload')).toBe('Preparing download…');
    expect(t('startFromBeginning')).toBe('Start from the beginning');
    expect(t('readHere')).toBe('Read on this page');
    expect(t('report')).toBe('Report this comic');
    expect(t('theEnd')).toBe('The End.');
    // The public reader's Download menu and its notices.
    expect(t('downloadPdf')).toBe('Download PDF');
    expect(t('downloadImages')).toBe('Download page images (.zip)');
    expect(t('downloadAll', { n: 3 })).toBe('Download all 3 languages (.zip)');
    expect(t('preparingImages')).toBe('Preparing the page images…');
    expect(t('preparingAll')).toBe('Preparing every language…');
    expect(t('dismiss')).toBe('Dismiss');
  });

  it('the page slider is named "page", never a layout: Chinese reads 页码, not 单页 (single page)', () => {
    expect(readerString('zh-Hans', 'page')).toBe('页码');
    expect(readerString('zh-Hans', 'page')).not.toBe(readerString('zh-Hans', 'singlePage'));
  });

  it('Hindi, Japanese, Korean and Arabic read the counter their own way', () => {
    expect(readerString('hi', 'pagesOf', { from: 4, to: 5, total: 12 })).toBe('पेज 4–5 / 12');
    expect(readerString('ja', 'pageOf', { n: 3, total: 12 })).toBe('3 / 12 ページ');
    expect(readerString('ko', 'pagesOf', { from: 4, to: 5, total: 12 })).toBe('12쪽 중 4–5쪽');
    expect(readerString('ar', 'pageOf', { n: 3, total: 12 })).toBe('الصفحة 3 من 12');
  });

  it('labels drop the language’s own full stop; announcements end with it', () => {
    expect(withoutFullStop(readerString('en', 'theEnd'))).toBe('The End');
    expect(withoutFullStop(readerString('hi', 'theEnd'))).toBe('समाप्त');
    expect(withoutFullStop(readerString('ja', 'theEnd'))).toBe('おしまい');
    expect(withoutFullStop(readerString('ur', 'theEnd'))).toBe('ختم');
    expect(fullStop('hi')).toBe('।');
    expect(fullStop('ja')).toBe('。');
    expect(fullStop('ur')).toBe('۔');
    expect(fullStop('fr')).toBe('.');
    expect(fullStop('xx')).toBe('.');
  });

  it('lang="" gets the stored tag (a region falls back to its language), an unknown one passes through', () => {
    expect(readerLangTag('te-IN')).toBe('te');
    expect(readerLangTag('zh-CN')).toBe('zh-Hans');
    expect(readerLangTag('hi')).toBe('hi');
    expect(readerLangTag('xx')).toBe('xx');
  });
});
