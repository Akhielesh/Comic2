// What is seen is what is downloaded: the boxes of a slide on the screen, in the PowerPoint file and in the PDF are laid
// beside each other, for every kind of slide. Words are text in both files, charts and tables are real in PowerPoint,
// hidden slides stay out of the PDF, and a picture that does not arrive costs only that picture.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOOK_IDS, layoutStory, type DeckScenes, type DeckStory, type FaceId, type Scene, type SceneItem, type SceneText } from '../../../../packages/platform-core/src/models/deck';
import { renderScenes } from '../../../../packages/platform-render/src/scenes';
import { deckSampleStory } from '../../gallery/deckSample';
import { writeDeckPdf, type DeckPdfOptions } from './deckPdf';
import { withoutPictures } from './deckFiles';
import { SlideView } from './SlideView';

const ROOT = path.resolve(__dirname, '../../../..');
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const PICTURE = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;

const FILE: Record<FaceId, (bold: boolean) => string> = {
  plex: (b) => `public/fonts/ibm-plex-sans-latin-${b ? 600 : 400}-normal.woff`,
  grotesk: (b) => `public/fonts/space-grotesk-latin-${b ? 700 : 500}-normal.woff`,
  atkinson: (b) => `node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-${b ? 700 : 400}-normal.woff`,
  fredoka: () => 'node_modules/@fontsource/fredoka/files/fredoka-latin-600-normal.woff',
  dela: () => 'node_modules/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff',
  ultra: () => 'node_modules/@fontsource/ultra/files/ultra-latin-400-normal.woff',
};
const pdfOptions: DeckPdfOptions = { loadFace: async (f, b) => new Uint8Array(readFileSync(path.join(ROOT, FILE[f](b)))), picture: async () => ({ bytes: PNG, mime: 'image/png' }) };

/** One slide of every kind. */
const every: DeckStory = {
  v: 1, title: 'Every kind', size: '16:9', look: 'studio',
  slides: [
    { id: 'o', title: 'Every kind of slide', say: 'One after the other.', picture: { alt: 'A dot', url: PICTURE, credit: 'Picture: a test' } },
    { id: 'sec', kind: 'section', title: 'A part' },
    { id: 'st', title: 'One thing, said large' },
    { id: 'f1', title: 'One figure', figures: [{ value: '28.7%', label: 'of the sea floor' }], say: 'The rest is an estimate.', sources: [{ name: 'A survey', url: 'https://example.com/a' }] },
    { id: 'f3', title: 'Three figures', figures: [{ value: '38%', label: 'by bike' }, { value: '$4.2bn', label: 'spent' }, { value: '11 days', label: 'to build' }] },
    { id: 'cmp', title: 'Two ways', sides: [{ name: 'Ships', points: ['Exact', 'Few'] }, { name: 'Others', points: ['Many'] }] },
    { id: 'col', title: 'Three ways', sides: [{ name: 'Bus', points: ['Cheap'] }, { name: 'Tram', points: ['Quiet'] }, { name: 'Metro', points: ['Fast'] }] },
    { id: 'time', title: 'When', steps: [{ when: '1960', name: 'First' }, { when: '2012', name: 'Second' }] },
    { id: 'proc', title: 'How', steps: [{ name: 'Ask' }, { name: 'Draw' }, { name: 'Build' }] },
    { id: 'bar', title: 'Bars', chart: { type: 'bar', labels: ['2017', '2026'], series: [{ name: 'Mapped', values: [6, 28.7] }], after: '%', reading: 'It grew.' } },
    { id: 'line', title: 'Lines', chart: { type: 'line', labels: ['a', 'b', 'c'], series: [{ name: 'City', values: [1, 3, 2] }, { name: 'Suburbs', values: [2, 2, 3] }] } },
    { id: 'share', title: 'Shares', chart: { type: 'share', labels: ['Track', 'Trains'], series: [{ name: 'Money', values: [40, 60] }] } },
    { id: 'tab', title: 'A table', table: { head: ['Zone', 'Depth'], rows: [['Sunlight', '200 m'], ['Twilight', '1,000 m']] } },
    { id: 'q', title: 'In their words', quote: { text: 'We have better maps of Mars.', who: 'An oceanographer' } },
    { id: 'pic', title: 'With points', picture: { alt: 'A dot', url: PICTURE }, points: [{ text: 'One thing' }, { text: 'Another' }] },
    { id: 'full', title: 'All picture', picture: { alt: 'A dot', url: PICTURE, full: true } },
    { id: 'hid', title: 'Left out of the show', points: [{ text: 'Kept in the file' }], hidden: true, notes: 'Only if asked.' },
    { id: 'end', title: 'Thank you', points: [{ text: 'Write to us' }], notes: 'Stay for questions.' },
  ],
};

type Rect = [number, number, number, number];
const EMU = 12700;

/** The objects of a slide in the file, by the name the item gave them. */
const objectsOf = (xml: string): Map<string, Rect> => {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = new Map<string, Rect>();
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    if (!/^(p:sp|p:pic|p:graphicFrame)$/.test(el.tagName)) continue;
    const name = el.getElementsByTagName('p:cNvPr')[0]?.getAttribute('name') ?? '';
    const off = el.getElementsByTagName('a:off')[0];
    const ext = el.getElementsByTagName('a:ext')[0]?.hasAttribute('cx') ? el.getElementsByTagName('a:ext')[0] : Array.from(el.getElementsByTagName('a:ext')).find((e) => e.hasAttribute('cx'));
    if (off && ext) out.set(name, [Number(off.getAttribute('x')) / EMU, Number(off.getAttribute('y')) / EMU, Number(ext.getAttribute('cx')) / EMU, Number(ext.getAttribute('cy')) / EMU]);
  }
  return out;
};

/** The boxes on the screen, as parts of the slide put back into points. */
const boxesOnScreen = (scene: Scene, deck: DeckScenes): Map<string, Rect> => {
  const { container, unmount } = render(<SlideView scene={scene} width={deck.width} height={deck.height} label="Slide" />);
  const out = new Map<string, Rect>();
  container.querySelectorAll<HTMLElement>('[data-item]').forEach((el) => {
    const part = (v: string, of: number): number => (parseFloat(v) / 100) * of;
    out.set(el.dataset.item as string, [part(el.style.left, deck.width), part(el.style.top, deck.height), part(el.style.width, deck.width), part(el.style.height, deck.height)]);
  });
  unmount();
  return out;
};

const near = (a: Rect, b: Rect, what: string): void => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${what} ${'xywh'[i]}: ${v} and ${b[i]}`).toBeLessThan(0.06));
const slideXml = (files: Record<string, Uint8Array>, n: number): string => strFromU8(files[`ppt/slides/slide${n}.xml`]);
const drawnText = (i: SceneItem): i is SceneText => i.kind === 'text' && !!i.text;

describe('the screen and the PowerPoint file', () => {
  let deck: DeckScenes;
  let files: Record<string, Uint8Array>;
  beforeAll(async () => {
    deck = layoutStory(every);
    files = unzipSync(await renderScenes(deck, { resolveAsset: async (url) => url }));
  });

  it('have the same slides, with every item in the same box', () => {
    expect(Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))).toHaveLength(deck.scenes.length);
    let compared = 0;
    deck.scenes.forEach((scene, i) => {
      const onScreen = boxesOnScreen(scene, deck);
      const inFile = objectsOf(slideXml(files, i + 1));
      expect(Array.from(onScreen.keys()).sort(), scene.id).toEqual(scene.items.map((x) => x.id).sort());
      for (const item of scene.items) {
        const seen = onScreen.get(item.id) as Rect;
        near(seen, item.box, `${scene.id} ${item.id} on the screen`);
        const name = item.id === 'number' && /^\d+$/.test((item as SceneText).text) ? 'Slide Number Placeholder' : item.id;
        const key = Array.from(inFile.keys()).find((k) => k === name || (name !== item.id && k.startsWith(name)));
        expect(key, `${scene.id} ${item.id} is in the file`).toBeDefined();
        near(inFile.get(key as string) as Rect, seen, `${scene.id} ${item.id} in the file`);
        compared++;
      }
    });
    expect(compared).toBeGreaterThan(120);
  });

  it('hold words as words, tables as tables and charts as charts with their figures', () => {
    const all = deck.scenes.map((_, i) => slideXml(files, i + 1));
    expect(all.join('')).toContain('We have better maps of Mars.');
    const at = (id: string): string => all[deck.scenes.findIndex((s) => s.of === id)];
    expect(at('tab')).toContain('<a:tbl>');
    expect(at('tab')).toContain('1,000 m');
    for (const id of ['bar', 'line', 'share']) expect(at(id), id).toContain('drawingml/2006/chart');
    const charts = Object.keys(files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).map((f) => strFromU8(files[f]));
    expect(charts).toHaveLength(3);
    expect(charts.some((c) => c.includes('<c:barChart>') && c.includes('28.7'))).toBe(true);
    // The figures can be edited: every chart carries its own sheet.
    expect(Object.keys(files).filter((f) => /embeddings\/.*\.xlsx$/.test(f))).toHaveLength(3);
    // Only the pictures of the deck are pictures.
    expect(all.join('').match(/<p:pic>/g)).toHaveLength(3);
  });

  it('keep the title of each slide, the notes, and what is left out of the show', () => {
    const at = (id: string): string => slideXml(files, deck.scenes.findIndex((s) => s.of === id) + 1);
    expect(at('f3')).toMatch(/<p:ph[^>]*type="title"/);
    expect(at('hid')).toContain('show="0"');
    expect(at('end')).not.toContain('show="0"');
    expect(Object.keys(files).filter((f) => /notesSlides\/notesSlide\d+\.xml$/.test(f)).map((f) => strFromU8(files[f])).join('')).toContain('Stay for questions.');
  });
});

/** The words of a PDF by page, each with where its first letter stands (points from the top left). */
const readPdf = async (bytes: Uint8Array): Promise<{ str: string; x: number; y: number }[][]> => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages: { str: string; x: number; y: number }[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push(items.flatMap((i) => ('str' in i && i.str.trim() ? [{ str: i.str, x: i.transform[4] as number, y: height - (i.transform[5] as number) }] : [])));
  }
  await task.destroy();
  return pages;
};
const squeezed = (t: string): string => t.replace(/\s+/g, '');

describe('the screen and the PDF', () => {
  it('have the same words in the same boxes, on every slide that is shown', async () => {
    const deck = layoutStory(every);
    const pages = await readPdf(await writeDeckPdf(deck, pdfOptions));
    const shown = deck.scenes.filter((s) => !s.hidden);
    expect(pages).toHaveLength(shown.length);
    shown.forEach((scene, i) => {
      const page = squeezed(pages[i].map((t) => t.str).join(''));
      for (const item of scene.items) {
        if (item.kind === 'table') item.rows.flat().forEach((c) => expect(page, scene.id).toContain(squeezed(c.text)));
        if (!drawnText(item)) continue;
        expect(page, `${scene.id} ${item.id}`).toContain(squeezed(item.text));
        // The opening quote mark hangs from its line, so its foot is not in its box.
        if (item.text === '\u201c') continue;
        const [x, y, w, h] = item.box;
        const inside = pages[i].filter((t) => t.x >= x - 0.5 && t.x <= x + w + 0.5 && t.y >= y - 0.5 && t.y <= y + h + 0.5).map((t) => t.str).join('');
        expect(squeezed(inside), `${scene.id} ${item.id} in its box`).toContain(squeezed(item.text));
      }
    });
    expect(pages.flat().some((t) => t.str.includes('Left out of the show'))).toBe(false);
  });

  it('writes words in every look with the faces of that look', async () => {
    for (const look of LOOK_IDS) {
      const pages = await readPdf(await writeDeckPdf(layoutStory({ ...every, look, slides: every.slides.slice(2, 5) }), pdfOptions));
      expect(squeezed(pages[0].map((t) => t.str).join('')), look).toContain('Onething,saidlarge');
    }
  });

  it('keeps words in other scripts as words, over a drawing of them', async () => {
    const paint = vi.fn(async (item: SceneText) => ({ png: PNG, lines: [item.text] }));
    const story: DeckStory = { v: 1, title: 'x', size: '16:9', look: 'studio', slides: [{ id: 'a', title: '東京の地図' }, { id: 'b', title: 'Карта моря' }] };
    const pages = await readPdf(await writeDeckPdf(layoutStory(story), { ...pdfOptions, paint }));
    expect(paint).toHaveBeenCalledTimes(2);
    expect(pages.map((p) => squeezed(p.map((t) => t.str).join('')))).toEqual([expect.stringContaining('東京の地図'), expect.stringContaining(squeezed('Карта моря'))]);
  });

  it('with notes, has a page a slide with what the speaker says under it, and goes on when they are long', async () => {
    const story: DeckStory = { ...every, slides: [{ id: 'a', title: 'Short', notes: 'Say hello.' }, { id: 'b', title: 'Long', notes: Array.from({ length: 90 }, (_, i) => `Line ${i + 1} of the talk.`).join('\n') }] };
    const pages = await readPdf(await writeDeckPdf(layoutStory(story), { ...pdfOptions, notes: true }));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[0].map((t) => t.str).join(' ')).toContain('Say hello.');
    expect(pages.slice(1).flat().map((t) => t.str).join(' ')).toContain('Line 90 of the talk.');
  });

  it('stops when it is cancelled', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(writeDeckPdf(layoutStory(every), { ...pdfOptions, signal: stop.signal })).rejects.toThrow('Stopped');
  });
});

describe('a picture that does not arrive', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves its slide laid out without it, and nothing else changes', () => {
    const story = withoutPictures(deckSampleStory, new Set(['/assets/original-looks/night-atlas.webp']));
    const deck = layoutStory(story);
    expect(deck.scenes.some((s) => s.items.some((i) => i.kind === 'picture'))).toBe(false);
    expect(deck.scenes[0].items.some((i) => i.kind === 'text' && /Drawing:/.test(i.text))).toBe(false);
    expect(deck.scenes.slice(1)).toEqual(layoutStory(deckSampleStory).scenes.slice(1));
    expect(withoutPictures(deckSampleStory, new Set())).toBe(deckSampleStory);
  });
});
