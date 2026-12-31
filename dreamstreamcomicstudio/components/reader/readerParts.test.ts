// @vitest-environment jsdom
// The small rules of the reader that need no page: words for what went wrong, links, colours, sizes, lists and places.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReaderError, type ReaderCapabilities, type ReaderTrouble } from '../../services/reader/types';
import type { LibraryHighlight } from '../../shared/library/types';
import { DEFAULT_LOOK, READER_SIZES } from '../chat/artifacts/news/readerLook';
import { findWords } from './FindBar';
import { largerText, typeOf, usualLook } from './LookPanel';
import { colourOf, lastHue, MARK_COLOURS, markOf, rememberHue, withSource } from './marks';
import { keyRows } from './ReaderDialogs';
import { headingAt, inOrder, railTabs } from './ReaderRail';
import { fakeAdapter } from './reader.testkit';
import { loadAdapter, putAdapter } from './registry';
import type { Finding } from './useFind';
import { toneStyle } from './tone';
import { nextStep } from './useReadAloud';
import { nameOf, pageOf, safeLink, troubleWords } from './words';
import { firstZoom, scaleIn, stepZoom, zoomWords } from './zoom';

const TROUBLES: ReaderTrouble[] = ['password', 'wrong-password', 'damaged', 'too-large', 'unsupported', 'unsafe', 'empty', 'gone', 'offline', 'refused', 'slow', 'failed'];
const can: ReaderCapabilities = { find: true, outline: true, thumbs: true, zoom: true, type: false, select: true, highlight: true, print: true, night: true, listen: true, steps: { count: 3, one: 'page', many: 'pages' } };

afterEach(() => vi.restoreAllMocks());

describe('what is said when a file cannot be shown', () => {
  it.each(TROUBLES)('%s is a plain sentence with a next step', (trouble) => {
    const { title, say, steps } = troubleWords(trouble, { name: 'report.pdf', size: 90e6, most: 50e6 });
    for (const words of [title, say]) {
      expect(words).toMatch(/^[A-Z]/);
      expect(words).not.toMatch(/[!–—]|undefined|null|error|exception|adapter|parse|render/i);
    }
    expect(say).toMatch(/\.$/);
    expect(steps.length).toBeGreaterThan(0);
  });

  it('names the size and what fits, the way on for an old kind of file, and the sentence of whoever knows more', () => {
    expect(troubleWords('too-large', { size: 90 * 1024 * 1024, most: 50 * 1024 * 1024 }).say).toMatch(/^It is 90 MB, and up to 50 MB can be shown/);
    // Small as a file, large inside: its size is not the reason, so it is not given as one.
    expect(troubleWords('too-large', { size: 374 * 1024, most: 100 * 1024 * 1024 }).say).toBe('There is more in it than this device can show. Download it and open it on your device.');
    expect(troubleWords('unsupported', { name: 'old.doc' }).say).toBe('Save it as .docx, then open it here.');
    expect(troubleWords('unsupported', { name: 'thing.xyz' }).say).toBe('Download it and open it on your device.');
    expect(troubleWords('damaged', {}, 'Page 4 is missing.').say).toBe('Page 4 is missing.');
    expect(troubleWords('damaged', {}, 'damaged').say).not.toBe('damaged');
  });

  it.each(TROUBLES)('%s never speaks of a button that is not there', (trouble) => {
    for (const at of [{ page: true, mail: false }, { page: false, mail: true }, { page: false, mail: false }]) {
      const { say, steps } = troubleWords(trouble, { name: 'report.pdf', download: false, ...at });
      expect(say).not.toMatch(/or download it|^Download it and/);
      if (/\bits (web )?page\b/.test(say)) expect(at.page && steps.includes('page')).toBe(true);
      if (/\bmail\b/.test(say)) expect(at.mail).toBe(true);
    }
  });
});

describe('links out of a file', () => {
  it.each([
    ['https://www.example.org/a?b=1', 'example.org', false],
    ['http://example.org', 'example.org', false],
    ['mailto:info@example.org?subject=Hello', 'info@example.org', true]
  ])('%s may be followed', (url, to, mail) => expect(safeLink(url)).toMatchObject({ to, mail }));
  it('a mail link writes to the address that is shown, and nothing the reader is not told of goes with it', () => {
    expect(safeLink('mailto:info@example.org')).toEqual({ url: 'mailto:info@example.org', to: 'info@example.org', mail: true });
    expect(safeLink('mailto:info@example.org?subject=The%20tides%20%26%20you')).toEqual({ url: 'mailto:info@example.org?subject=The%20tides%20%26%20you', to: 'info@example.org', mail: true, subject: 'The tides & you' });
    const filled = safeLink('mailto:info@example.org?cc=a@evil.example&BCC=b@evil.example&to=c@evil.example&subject=Hi&body=Send%20it%20to%20me&attach=/etc/passwd')!;
    expect(filled).toEqual({ url: 'mailto:info@example.org?subject=Hi', to: 'info@example.org', mail: true, subject: 'Hi', less: true });
    // Two addresses are two that are shown; a line end inside one could begin another line of the letter.
    expect(safeLink('mailto:a@example.org,b@example.org')).toMatchObject({ url: 'mailto:a@example.org,b@example.org', to: 'a@example.org, b@example.org' });
    expect(safeLink('mailto:a@example.org%0D%0ABcc:b@evil.example')).toBeNull();
    expect(safeLink('mailto:a@example.org?subject=Hi%0D%0ABcc:%20b@evil.example')).toMatchObject({ subject: 'Hi Bcc: b@evil.example', url: 'mailto:a@example.org?subject=Hi%20Bcc%3A%20b%40evil.example' });
    expect(safeLink('mailto:?bcc=b@evil.example')).toBeNull();
  });
  it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://example.org', 'https://example.org@evil.example/', 'vbscript:x', '#top', 'nonsense', ''])('%s may not', (url) => expect(safeLink(url)).toBeNull());
  it('the page a file came from is only ever a web page', () => {
    const source = { from: 'bytes' } as const;
    expect(pageOf({ name: 'a', source, about: { pageUrl: 'javascript:alert(1)' } })).toBeUndefined();
    expect(pageOf({ name: 'a', source: { from: 'link', url: 'https://example.org/a.pdf' } })).toBe('https://example.org/a.pdf');
    expect(nameOf({ name: 'a.pdf', about: { title: 'A book' } })).toBe('A book');
  });
});

describe('colours', () => {
  it('each has a name of its own, and the one used last comes back', () => {
    localStorage.clear();
    expect(new Set(MARK_COLOURS.map((c) => c.name)).size).toBe(MARK_COLOURS.length);
    expect(lastHue()).toBe(MARK_COLOURS[0].hue);
    rememberHue(7);
    expect(lastHue()).toBe(7);
    rememberHue(99);
    expect(lastHue()).toBe(MARK_COLOURS[0].hue);
    // A colour another version used is still drawn and named.
    expect(colourOf(4).name).toBe('Teal');
  });
  it('a mark with a note or a question is told apart by more than its colour', () => {
    const h: LibraryHighlight = { id: 'a', at: 'p:1', text: 'x', hue: 3, asked: [], createdAt: 1, updatedAt: 1 };
    expect(markOf(h)).not.toHaveProperty('noted');
    expect(markOf({ ...h, note: 'n' })).toHaveProperty('noted', true);
    expect(markOf({ ...h, at: 'nowhere' })).toBeNull();
  });
  it('a quote names its file and place', () => expect(withSource(' Words ', 'Tides.pdf', 'Chapter 3')).toBe('“Words”\nTides.pdf, Chapter 3'));
});

describe('size', () => {
  it('steps from the size in use, also when that is only known as a fit', () => {
    const el = document.createElement('div');
    expect(scaleIn(el)).toBe(1);
    el.setAttribute('data-scale', '1.3');
    expect(stepZoom('width', scaleIn(el), 1)).toBeGreaterThan(1.3);
    expect(stepZoom('width', scaleIn(el), -1)).toBeLessThan(1.3);
    expect(stepZoom(1, 5, 1)).toBeGreaterThan(1);
    expect(stepZoom(99, 1, 1)).toBeLessThan(99);
    expect(zoomWords('width')).toBe('Fit width');
    expect(zoomWords(1.25)).toBe('125%');
    expect(firstZoom('pdf')).toBe('width');
  });
  it('of flowing text is the news reader\'s, one setting for both', () => {
    expect(usualLook(DEFAULT_LOOK)).toBe(true);
    const larger = largerText(DEFAULT_LOOK, 1);
    expect(larger.size).toBe(DEFAULT_LOOK.size + 1);
    expect(largerText({ ...DEFAULT_LOOK, size: READER_SIZES.length - 1 }, 1).size).toBe(READER_SIZES.length - 1);
    expect(typeOf(DEFAULT_LOOK)).toMatchObject({ size: 0, face: DEFAULT_LOOK.face, width: DEFAULT_LOOK.width });
    expect(typeOf(larger).size).toBe(1);
  });
});

describe('the lists beside the page', () => {
  it('mark the last heading before the place in view', () => {
    const items = [1, 4, 9].map((page) => ({ title: `Part ${page}`, depth: 0, place: { in: 'page', page } as const }));
    const at = (page: number) => headingAt(items, { place: { in: 'page', page }, percent: 0, label: '' });
    expect([1, 3, 4, 20].map(at)).toEqual([0, 0, 1, 2]);
    expect(headingAt(items, null)).toBe(-1);
    const parts = [0.1, 0.45, 0.8].map((down, i) => ({ title: `5.${i + 1}`, depth: 1, place: { in: 'page', page: 9, down } as const }));
    const down = (d: number, percent = 50) => headingAt(parts, { place: { in: 'page', page: 9, ...(d ? { down: d } : {}) }, percent, label: '' });
    expect([down(0), down(0.4), down(0.8), down(0.3, 100)]).toEqual([0, 1, 2, 2]);
    const sheets = ['Costs', 'Notes', 'Empty'].map((sheet) => ({ title: sheet, depth: 0, place: { in: 'cells', sheet, range: 'A1' } as const }));
    expect(headingAt(sheets, { place: { in: 'cells', sheet: 'Costs', range: 'A29' }, percent: 40, label: 'Costs, row 29 of 62' })).toBe(0);
    const blocks = ['Opening', 'Keels'].map((title, i) => ({ title, depth: 0, place: { in: 'block', block: `b${i}` } as const }));
    expect(headingAt(blocks, { place: { in: 'block', block: 'zz' }, percent: 0, label: 'Keels' })).toBe(1);
  });
  it('put highlights in the order of the file', () => {
    const h = (id: string, at: string, createdAt: number) => ({ id, at, text: id, hue: 3, asked: [], createdAt, updatedAt: 1 }) as LibraryHighlight;
    expect(inOrder([h('c', 'p:9', 1), h('a', 'p:2:0.1', 3), h('b', 'p:2:0.8', 2)]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('are only those the file has', () => {
    expect(railTabs(can, true).map((t) => t.label)).toEqual(['Found', 'Contents', 'Pages', 'Highlights']);
    expect(railTabs({ ...can, outline: false, thumbs: false }, false).map((t) => t.label)).toEqual(['Highlights']);
  });
  it('name only the keys that do something here', () => {
    const { steps: _none, ...flowing } = { ...can, zoom: false, type: true };
    expect(keyRows(can, true).map(([, does]) => does)).toContain('Go to a page');
    expect(keyRows(flowing, false).map(([, does]) => does)).toEqual(expect.arrayContaining(['Find', 'Larger text, smaller text']));
    expect(keyRows(flowing, false).map(([, does]) => does).join()).not.toMatch(/Go to|Ask/);
  });
});

describe('what find says', () => {
  const f = (patch: Partial<Finding>): Finding => ({ query: 'x', setQuery: () => undefined, matchCase: false, setMatchCase: () => undefined, hits: [], at: -1, looking: false, more: false, step: () => undefined, go: () => undefined, ...patch });
  const hits = Array.from({ length: 1000 }, () => ({}) as never);
  it.each([
    [f({ query: ' ' }), ''],
    [f({ looking: true }), 'Looking'],
    [f({}), 'Nothing found'],
    [f({ hits: hits.slice(0, 5), at: 1 }), '2 of 5'],
    [f({ hits: hits.slice(0, 5), at: 1, looking: true }), '2 of 5 so far'],
    [f({ hits, at: 0, more: true }), '1 of 1,000 or more']
  ])('%#', (finding, words) => expect(findWords(finding)).toBe(words));
});

describe('a page of its own tone', () => {
  const colours = (tone: 'app' | 'paper' | 'night') => toneStyle({ ...DEFAULT_LOOK, tone }) as Record<string, string>;

  it('gives what stands on it its own colours too, so light words never land on a light menu', () => {
    for (const tone of ['paper', 'night'] as const) {
      const own = colours(tone);
      for (const name of ['--ds-canvas', '--ds-ink', '--ds-raised', '--ds-overlay-edge', '--ds-accent-fill', '--ds-on-accent', '--ds-hover', '--ds-control-border']) expect(own[name], `${tone} ${name}`).toBeTruthy();
      expect(own['--ds-on-accent']).toBe('var(--ds-canvas)');
    }
    expect(colours('night').colorScheme).toBe('dark');
    expect(colours('paper').colorScheme).toBe('light');
  });

  it('leaves the colours alone where the page follows the app', () => {
    expect(Object.keys(colours('app')).filter((n) => n.startsWith('--ds-') || n === 'colorScheme')).toEqual([]);
  });
});

describe('reading on', () => {
  it('goes to the next page or slide, and ends with the last', () => {
    expect(nextStep({ in: 'page', page: 2, down: 0.5 }, 3)).toEqual({ in: 'page', page: 3 });
    expect(nextStep({ in: 'page', page: 3 }, 3)).toBeNull();
    expect(nextStep({ in: 'slide', slide: 1 }, 2)).toEqual({ in: 'slide', slide: 2 });
    expect(nextStep({ in: 'words', offset: 3 }, undefined)).toBeNull();
  });
});

describe('the formats', () => {
  it('one that does not load says to try again, or to connect', async () => {
    const undo = putAdapter('pdf', fakeAdapter('pdf', { pages: [] }).adapter as never);
    expect((await loadAdapter('pdf')).kind).toBe('pdf');
    undo();
    await expect(loadAdapter('nothing' as never)).rejects.toMatchObject({ trouble: 'unsupported' });
    expect(new ReaderError('slow', 'Say').say).toBe('Say');
  });
});
