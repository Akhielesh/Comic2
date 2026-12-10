// Guard (owner decision 24, LANG-1): the app is English. Every reader — the studio's inline reader, the full-screen
// reader, the End card, the public cover card and the reading-language picker — keeps every control, label and notice
// in English whatever edition is on screen, and the comic's own words (its lettering, transcript, title) keep their
// language and say so with lang and dir. The rule this enforces: any text in another script sits inside an element
// that declares a non-English language; every name a screen reader hears (aria-label, alt, title) is English apart
// from the comic's own words inside it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { localizeDoc } from '../../../shared/comic/i18n';
import { appLanguage } from '../../../shared/appLanguage';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { EndCard } from '../immersive/EndCard';
import { ImmersiveReader } from '../immersive/ImmersiveReader';
import { pageImageCache } from '../immersive/pageImageCache';
import { ComicReaderView } from '../reader/ComicReaderView';
import { ReaderCoverCard } from '../reader/ReaderCoverCard';
import { ReaderLanguagePicker, type ReaderLanguageSlot } from './ReaderLanguagePicker';
import { readerLanguageOptions } from './readerLanguage';

const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('../export/pdfExport', () => pdfMock);

/** A character outside the Latin script (digits, punctuation, symbols and spaces are fine in English). */
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

interface Edition {
  lang: 'hi' | 'ar';
  dir: 'ltr' | 'rtl';
  title: string;
  caption: string;
}
const EDITIONS: Edition[] = [
  { lang: 'hi', dir: 'ltr', title: 'केसर चोर', caption: 'पुरानी दिल्ली। गर्मी से पहले।' },
  { lang: 'ar', dir: 'rtl', title: 'لص الزعفران', caption: 'دلهي القديمة.' }
];

/** The drawn sample book with one published edition: its title and first caption translated. */
const editionDoc = (e: Edition): ComicDoc => {
  const doc = makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    });
  });
  const text = (t: string) => ({ text: t, status: 'reviewed', sourceHash: 'x', at: 1 });
  const first = doc.pages[0].panels[0].lines[0];
  doc.i18n = {
    glossary: [],
    editions: { [e.lang]: { lang: e.lang, register: 'everyday', lines: { [first.id]: text(e.caption) }, balloons: {}, cover: { title: text(e.title) }, brief: { title: text(e.title) } } }
  } as unknown as ComicDoc['i18n'];
  return doc;
};

/** The slot a reader gets for a published edition (the source and the edition, both ready). */
const slotFor = (doc: ComicDoc, current: string): ReaderLanguageSlot => ({ current, options: readerLanguageOptions(doc, { published: [current] }), onChange: () => undefined });

/**
 * Every place another script shows in `root` must be the comic's own words, marked: each text node in another script
 * sits inside an element whose nearest lang is not English (an <option>'s text cannot be marked: it may only follow an
 * English name, "Hindi (हिन्दी)"), and every accessible name or tooltip is English once the comic's own words are
 * taken out of it.
 */
const expectEnglishChrome = (root: HTMLElement, content: readonly string[]) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const unmarked: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.nodeValue ?? '';
    if (!OTHER_SCRIPT.test(value)) continue;
    const parent = node.parentElement!;
    const option = parent.closest('option');
    if (option) {
      expect(option.textContent, 'an option names its language in English first').toMatch(/^[A-Za-z][A-Za-z ()]* \(/);
      continue;
    }
    const lang = parent.closest('[lang]')?.getAttribute('lang');
    if (!lang || lang === appLanguage()) unmarked.push(value.trim());
  }
  expect(unmarked, 'text in another script that is not marked as the comic’s own words').toEqual([]);
  // No control ever sits inside the comic's own words: every button, link, slider, menu item and select is in English.
  const controls = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], select, [role="slider"], [role="menuitem"], [role="option"]'));
  const insideContent = controls.filter((el) => {
    const lang = el.closest('[lang]')?.getAttribute('lang');
    return !!lang && lang !== appLanguage();
  });
  expect(insideContent.map((el) => el.getAttribute('aria-label') || el.textContent), 'controls inside an element marked with another language').toEqual([]);
  const strip = (s: string) => content.reduce((acc, c) => acc.split(c).join(''), s);
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[aria-label], [alt], [title]'))) {
    for (const attr of ['aria-label', 'alt', 'title']) {
      const value = el.getAttribute(attr);
      if (value && el.closest('[lang]')?.getAttribute('lang') === appLanguage()) expect(strip(value), `${attr}="${value}"`).not.toMatch(OTHER_SCRIPT);
    }
  }
};

let reduce = true;
beforeEach(() => {
  reduce = true;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : query.includes('hover: hover') || query.includes('any-pointer: fine'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  document.documentElement.setAttribute('lang', 'en');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

describe.each(EDITIONS)('every reader stays English in the $lang edition', (e) => {
  it('the full-screen reader: English chrome on an English root; the transcript, title and lettering say the edition', () => {
    const doc = editionDoc(e);
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} language={slotFor(doc, e.lang)} endCard={{ shareUrl: 'https://comics.example.test/c/AbCdEfGhIjKlMnOpQ' }} onExit={() => undefined} />);
    const root = screen.getByTestId('immersive-reader');
    expect(root).toHaveAttribute('lang', 'en');
    expect(root).toHaveAttribute('dir', 'ltr');
    expect(screen.getByTestId('reader-hud-counter').textContent).toBe('Page 1 of 6');
    for (const name of ['Close reader', 'Share this comic', 'Download', 'Reader settings']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // The language picker names the edition in English.
    expect(screen.getByRole('button', { name: `Read in: ${e.lang === 'hi' ? 'Hindi' : 'Arabic'}` })).toBeInTheDocument();
    const transcript = screen.getByTestId('reader-transcript');
    expect(transcript).toHaveAttribute('lang', e.lang);
    expect(transcript).toHaveAttribute('dir', e.dir);
    expect(transcript.textContent).toContain(e.caption);
    expect(within(screen.getByTestId('reader-hud')).getByText(e.title)).toHaveAttribute('lang', e.lang);
    expectEnglishChrome(root, [e.title, e.caption]);
    // The End card, a page of the same book: English, its title in the edition.
    fireEvent.keyDown(root, { key: 'End' });
    const end = screen.getByTestId('end-card');
    expect(end).toHaveAttribute('lang', 'en');
    expect(within(end).getByRole('heading', { name: 'The End' })).toBeInTheDocument();
    expectEnglishChrome(root, [e.title, e.caption]);
  });

  it('the inline reader: English labels; the page lettering keeps the edition’s language', () => {
    const doc = editionDoc(e);
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="scroll" language={slotFor(doc, e.lang)} allowDownload onReport={() => undefined} />);
    const reader = screen.getByTestId('comic-reader');
    expect(screen.getByRole('button', { name: `Read in: ${e.lang === 'hi' ? 'Hindi' : 'Arabic'}` })).toBeInTheDocument();
    const lettered = screen.getAllByText(e.caption);
    expect(lettered.length).toBeGreaterThan(0);
    for (const el of lettered) expect(el.closest('[lang]')).toHaveAttribute('lang', e.lang);
    expectEnglishChrome(reader, [e.title, e.caption]);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: 'Report this comic' })).toBeInTheDocument();
    expectEnglishChrome(reader, [e.title, e.caption]);
  });

  it('the End card on its own: English words, the title in the edition', () => {
    const doc = editionDoc(e);
    render(<EndCard doc={localizeDoc(doc, e.lang)} titleLang={e.lang} endCard={{ browseLibraryHref: '/?view=gallery', authorName: 'Asha' }} active={false} chapters={[]} language={slotFor(doc, e.lang)} onReadAgain={() => undefined} onShare={() => undefined} onDownload={() => undefined} dense={false} />);
    const card = screen.getByTestId('end-card');
    expect(card).toHaveAttribute('lang', 'en');
    expect(within(card).getByRole('link', { name: 'Browse the Library' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Read in English/ })).toBeInTheDocument();
    expect(within(card).getByText(e.title)).toHaveAttribute('lang', e.lang);
    expectEnglishChrome(card, [e.title]);
  });

  it('the public cover card and the language picker: English, each edition by its English name, its own name marked', () => {
    const doc = editionDoc(e);
    const slot = slotFor(doc, e.lang);
    render(<ReaderCoverCard title={e.title} lang={e.lang} creator="Asha" pageCount={6} rtl={e.dir === 'rtl'} languageChoice={slot} onRead={() => undefined} onReadHere={() => undefined} cta={{ label: 'Made with Comic Studio', href: '/' }} />);
    const card = screen.getByTestId('reader-cover-card');
    expect(screen.getByRole('heading', { name: e.title })).toHaveAttribute('lang', e.lang);
    expectEnglishChrome(card, [e.title]);
    cleanup();
    const { container } = render(<ReaderLanguagePicker {...slot} />);
    fireEvent.click(screen.getByRole('button', { name: /^Read in: / }));
    expectEnglishChrome(container as HTMLElement, []);
  });
});

describe('the comic’s own words beyond its lettering keep its language (a Hindi comic read in Hindi)', () => {
  const STARS = ['आशा', 'रवि'];
  const CREDITS = 'कहानी और चित्र: आशा';
  const DEDICATION = 'मेरी दादी के लिए';
  /** A Hindi-source book: its cast's names, its credits line and its dedication are the creator's own Hindi words. */
  const hindiDoc = (): ComicDoc =>
    makeSampleDoc((d) => {
      d.format.language = 'hi';
      d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
      d.pages.forEach((p, i) => {
        p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
      });
      d.cast = d.cast.map((c, i) => (i < STARS.length ? { ...c, name: STARS[i] } : c));
      d.reader = { ...d.reader, credits: CREDITS, dedication: DEDICATION };
    });

  it('the End card: Starring names and the credits line say Hindi inside the English sentence', () => {
    const doc = hindiDoc();
    render(<EndCard doc={doc} titleLang="hi" chapterLang="hi" endCard={{ browseLibraryHref: '/?view=gallery' }} active={false} chapters={[]} onReadAgain={() => undefined} dense={false} />);
    const card = screen.getByTestId('end-card');
    expect(card).toHaveAttribute('lang', 'en');
    const starring = within(card).getByText((_, el) => el?.tagName === 'P' && el.textContent === `Starring ${STARS.join(', ')}`);
    for (const name of STARS) expect(within(starring).getByText(name)).toHaveAttribute('lang', 'hi');
    expect(within(card).getByText(CREDITS)).toHaveAttribute('lang', 'hi');
    expectEnglishChrome(card, [...STARS, CREDITS]);
  });

  it('the inline reader: the dedication on the inside cover says Hindi', () => {
    render(<ComicReaderView doc={hindiDoc()} urlFor={fakeUrlFor} initialMode="spread" />);
    const reader = screen.getByTestId('comic-reader');
    fireEvent.keyDown(reader, { key: 'ArrowRight' });
    const endpaper = screen.getByTestId('endpaper-front');
    expect(within(endpaper).getByText(DEDICATION)).toHaveAttribute('lang', 'hi');
    expectEnglishChrome(reader, [DEDICATION]);
  });
});
