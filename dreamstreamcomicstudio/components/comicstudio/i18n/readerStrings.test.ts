import { describe, expect, it } from 'vitest';
import { APP_LANGUAGES, appLanguage } from '../../../shared/appLanguage';
import { appT, READER_STRINGS, readerLangTag, readerString, readerStrings, withoutFullStop, type ReaderStringKey } from './readerStrings';

const KEYS = Object.keys(READER_STRINGS.en) as ReaderStringKey[];
const t = appT;

// Owner decision 24: the readers' words are the app's (English), whatever edition is on screen. One table per app
// language, every lookup through appLanguage(), so a later app-language setting changes one place.
describe('the readers’ words come from the app language', () => {
  it('has one table per app language, English only, and every key in it', () => {
    expect(Object.keys(READER_STRINGS)).toEqual([...APP_LANGUAGES]);
    expect(KEYS.length).toBeGreaterThanOrEqual(100);
    for (const k of KEYS) expect(READER_STRINGS.en[k], k).toBeTruthy();
    expect(readerStrings()).toBe(READER_STRINGS[appLanguage()]);
  });

  it('is written in English: no word in another script', () => {
    for (const k of KEYS) expect(READER_STRINGS.en[k], k).not.toMatch(/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u);
  });

  it('interpolates; a missing variable stays visible instead of "undefined"', () => {
    expect(readerString('pageOf', { n: 3, total: 12 })).toBe('Page 3 of 12');
    expect(readerString('pageOf', { n: 3 })).toBe('Page 3 of {total}');
    expect(appT('pagesOf', { from: 4, to: 5, total: 12 })).toBe('Pages 4–5 of 12');
  });

  it('keeps the words these surfaces always used in English', () => {
    expect(t('shareComic')).toBe('Share this comic');
    expect(t('preparingDownload')).toBe('Preparing download…');
    expect(t('startFromBeginning')).toBe('Start from the beginning');
    expect(t('readHere')).toBe('Read on this page');
    expect(t('report')).toBe('Report this comic');
    expect(t('theEnd')).toBe('The End.');
    expect(t('downloadPdf')).toBe('Download PDF');
    expect(t('downloadImages')).toBe('Download page images (.zip)');
    expect(t('downloadAll', { n: 3 })).toBe('Download all 3 languages (.zip)');
    expect(t('readInLanguage', { name: 'Telugu' })).toBe('Read in: Telugu');
    expect(t('readIn', { name: 'Telugu' })).toBe('Read in Telugu');
    // Handmade Books' "Their page" and Read to me (fn-readaloud).
    expect(t('theirPageLayer')).toBe('Their page: the handwritten page this page came from. Press Escape to go back to the comic page.');
    expect(t('handwrittenPageOf', { n: 1, total: 2 })).toBe('The handwritten page 1 of 2');
    expect(t('readToMe')).toBe('Read to me');
    expect(t('stopReading')).toBe('Stop reading');
  });

  it('a label drops the full stop ("The End." → "The End")', () => {
    expect(withoutFullStop(t('theEnd'))).toBe('The End');
    expect(withoutFullStop('Done')).toBe('Done');
  });

  it("lang=\"\" for the comic's own words gets the stored tag (a region falls back to its language)", () => {
    expect(readerLangTag('te-IN')).toBe('te');
    expect(readerLangTag('zh-CN')).toBe('zh-Hans');
    expect(readerLangTag('hi')).toBe('hi');
    expect(readerLangTag('xx')).toBe('xx');
  });
});
