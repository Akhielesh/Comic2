// Made-up whole pages: panel frames, page designs, overlays, the cast page, the story so far. No real person's comic is
// in here.
//
// layouts.json holds one framed page for each cell layout of the web's catalogue (shared/comic/composition), as a
// publication carries it, in turn with every page design.

import {
  createEmptyDoc, PAGE_DESIGN_IDS, PANEL_BORDER_STYLES, type ComicDoc, type Page, type PageDesignId, type PageLayer
} from '../../../../dreamstreamcomicstudio/shared/comic/doc';
import { FX_GENERATORS, fxDefaultsOf } from '../../../../dreamstreamcomicstudio/shared/comic/fx/registry';
import layouts from './layouts.json';

export interface WholePage {
  name: string;
  doc: ComicDoc;
  /** 'cast', 'previously' or a page's id. */
  page: string;
  language: string;
  /** The shape the drawing's file has, when the document does not know better (0: as recorded). */
  aspect: number;
}

/**
 * Chromium draws an ellipse given as arcs a hair differently from the same ellipse given as curves, which is all the
 * engine writes. On these the edges of a large ellipse or a wavy border differ, and nothing else does: they may differ in
 * 1 of 800 pixels. Look at a page's two pictures before it joins them.
 */
export const EDGES_DIFFER: ReadonlySet<string> = new Set(['frames-borders-2', 'frames-cells', 'overlays-shapes', 'layout-round-window-poster']);

const at = (name: string) => `pub/AAAAAAAAAAAAAAAAAAAAAA/${name}.webp`;
const [DRAWING, TAKE, PHOTO] = [at('page-1'), at('take-2'), at('lamp')];
/**
 * The invented pictures and their sizes. The cast's are what a publication has, a figure already cut (3 by 4), and what a
 * person's own comic has, the whole model sheet: a wide, a tall and a square one.
 */
export const PICTURES: Record<string, [number, number]> = {
  [DRAWING]: [1024, 1536], [TAKE]: [1536, 1024], [PHOTO]: [800, 600],
  [at('cast-1')]: [600, 800], [at('cast-2')]: [1200, 800], [at('cast-3')]: [700, 1400], [at('cast-4')]: [600, 800], [at('cast-5')]: [900, 900]
};

const BOXES = [{ x: 0.03, y: 0.02, w: 0.94, h: 0.3 }, { x: 0.03, y: 0.34, w: 0.46, h: 0.3 }, { x: 0.51, y: 0.34, w: 0.46, h: 0.3 }, { x: 0.03, y: 0.66, w: 0.94, h: 0.32 }];
/** kind, words, who says them; the panels take them in turn. */
const WORDS = [
  ['caption', 'Night on the paper sea.', ''],
  ['speech', 'Did you hear the lamp? It hums when the tide is near.', 'ch_a'],
  ['speech', 'I heard it fold.', 'ch_b'],
  ['sfx', 'KRAKOOM', ''],
  ['caption', 'And the lighthouse, which had been a map, was a lighthouse again.', ''],
  ['thought', 'He never listens to lamps.', 'ch_a']
] as const;
const CAST = [['Wren', 'lead'], ['Old Toma', 'support'], ['The Lamp', 'extra'], ['Captain Lindqvist-Abernathy', 'support'], ['Pip', 'extra']];

type Change = (doc: ComicDoc, page: Page) => void;

function book(change?: Change): ComicDoc {
  const doc = createEmptyDoc('made-up', 'The Paper Lighthouse', 0);
  doc.brief = { title: 'The Paper Lighthouse', notes: [] };
  doc.format.lettering = 'overlay';
  doc.pages = [1, 2, 3].map((n) => ({
    id: `p${n}`, n, summary: '', layout: '', ...(n === 1 ? { chapterTitle: 'The tide' } : {}), balloons: [],
    panels: BOXES.map((_, i) => ({
      id: `p${n}_p${i}`, n: i + 1, size: 'wide', shot: 'medium', action: '', castIds: ['ch_a', 'ch_b'],
      lines: WORDS.flatMap(([kind, text, by], k) => (k % 4 === i ? [{ id: `p${n}_l${k}`, kind, text, ...(by ? { speakerId: by } : {}) }] : []))
    })),
    render: {
      status: 'ready', history: [], asset: { path: DRAWING, source: 'generated', at: 0, w: 1024, h: 1536 },
      cuts: { status: 'ok', by: 'both', at: 0, cuts: BOXES.map((box, i) => ({ panelId: `p${n}_p${i}`, drawn: i + 1, box, conf: 1 })) }
    }
  })) as unknown as Page[];
  doc.cast = CAST.map(([name, tier], i) => {
    const path = at(`cast-${i + 1}`);
    const [w, h] = PICTURES[path];
    return { id: `ch_${'abcde'[i]}`, name, role: '', tier, look: '', refs: [], sheet: { status: 'ready', history: [], asset: { path, source: 'generated', at: 0, w, h } } };
  }) as unknown as ComicDoc['cast'];
  change?.(doc, doc.pages[0]);
  return doc;
}

const framed = (change?: Change) =>
  book((doc, page) => {
    page.artMode = 'panels';
    page.panels.forEach((panel, i) => { panel.frame = { box: BOXES[i] }; });
    change?.(doc, page);
  });
const designed = (id: PageDesignId, change?: Change) => book((doc, page) => { doc.pageDesign = { id }; change?.(doc, page); });
const withCast = (change?: (doc: ComicDoc) => void) =>
  book((doc) => { doc.book = { ...doc.book, castPage: true } as ComicDoc['book']; change?.(doc); });
const withRecap = (text: string, change?: (doc: ComicDoc) => void) =>
  book((doc) => { doc.book = { ...doc.book, previously: { on: true, text } } as ComicDoc['book']; change?.(doc); });
const layer = (id: string, more: object): PageLayer => ({ id: `ly_${id}`, kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 }, ...more }) as PageLayer;

export function wholePages(): WholePage[] {
  const out: WholePage[] = [];
  const add = (name: string, doc: ComicDoc, more: Partial<WholePage> = {}) => out.push({ name, doc, page: 'p1', language: 'en', aspect: 0, ...more });

  add('frames', framed());
  add('frames-radius-paper', framed((_d, page) => { page.frameStyle = { gutter: 0.02, margin: 0.02, border: 0.008, color: '#1d3557', bg: '#f1e7d0', radius: 0.03 }; }));
  for (let i = 0; i < PANEL_BORDER_STYLES.length; i += BOXES.length)
    add(`frames-borders-${i / BOXES.length + 1}`, framed((_d, page) => {
      page.panels.forEach((panel, k) => { panel.frame!.border = { style: PANEL_BORDER_STYLES[(i + k) % PANEL_BORDER_STYLES.length], w: 0.008, seed: 11 + k }; });
    }));
  add('frames-cells', framed((_d, page) => {
    page.composition = {
      id: 'c', v: 1, by: 'person', shapes: { p1_p0: { kind: 'poly', pts: [0, 0, 1, 0, 1, 0.8, 0, 1] }, p1_p1: { kind: 'ellipse' } },
      edges: { p1_p2: 'open', p1_p3: 'bleed' }, shadow: { dx: 0.008, dy: 0.01, color: '#8a8a8a' }
    } as unknown as Page['composition'];
  }));
  add('frames-other-pictures', framed((_d, page) => {
    page.panels[0].frame!.src = { path: TAKE };
    page.panels[2].frame!.src = { path: PHOTO, box: { x: 0.2, y: 0.1, w: 0.5, h: 0.6 } };
    page.panels[3].frame!.fit = { s: 2.2, x: -0.5, y: 0.4 };
  }));
  add('frames-empty', framed((_d, page) => { page.render.cuts!.cuts!.splice(1, 1); }));

  for (const id of PAGE_DESIGN_IDS) add(`design-${id}`, designed(id));
  for (const id of ['editorial', 'picturebook', 'story_under'] as PageDesignId[]) add(`design-${id}-frames`, framed((doc) => { doc.pageDesign = { id }; }));
  add('design-studio-in-art', designed('studio', (doc) => { doc.format.lettering = 'in_art'; }));
  add('design-studio-page2', designed('studio'), { page: 'p2' });
  add('design-studio-other-shape', designed('studio'), { aspect: 0.6 });
  add('design-editorial-long', designed('editorial', (_d, page) => {
    page.panels.forEach((panel) => panel.lines.forEach((line) => { line.text = Array(4).fill(line.text).join(' '); }));
  }));

  add('overlays-shapes', book((_d, page) => {
    page.layers = [
      layer('a', { shape: { type: 'rect', fill: '#e63946', stroke: '#111111', strokeW: 0.01, radius: 0.2 }, opacity: 0.5, rot: 14 }),
      layer('b', { box: { x: 0.5, y: 0.3, w: 0.4, h: 0.3 }, shape: { type: 'ellipse', fill: '#457b9d' }, blend: 'multiply' }),
      layer('c', { box: { x: 0.1, y: 0.6, w: 0.7, h: 0.2 }, shape: { type: 'line', stroke: '#f1fa3c', strokeW: 0.02 }, blend: 'screen', opacity: 0.8 }),
      layer('d', { box: { x: 0.4, y: 0.55, w: 0.5, h: 0.3 }, shape: { type: 'rect', fill: '#2a9d8f', stroke: '#ffffff', strokeW: 0.02 }, blend: 'overlay', opacity: 0.7, clip: 'p1_p3' })
    ];
  }));
  add('overlays-pictures', framed((_d, page) => {
    page.layers = [
      layer('a', { kind: 'image', src: { path: PHOTO }, box: { x: 0.2, y: 0.1, w: 0.4, h: 0.2 }, rot: -20, opacity: 0.8 }),
      layer('b', { kind: 'image', src: { path: PHOTO, crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } }, box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 }, flip: 'h', blend: 'multiply' }),
      layer('c', { kind: 'image', src: { path: PHOTO }, box: { x: 0.3, y: 0.7, w: 0.7, h: 0.4 }, clip: 'p1_p3', blend: 'screen', opacity: 0.6 })
    ];
  }));
  // Every effect, three to a page: as it is, half transparent, and mixed with the page and turned.
  for (let i = 0; i < FX_GENERATORS.length; i += 3)
    add(`overlays-effects-${i / 3 + 1}`, book((_d, page) => {
      page.layers = FX_GENERATORS.slice(i, i + 3).map((one, k) =>
        layer(`f${k}`, {
          kind: 'effect', box: { x: 0.08, y: 0.04 + k * 0.31, w: 0.8, h: 0.29 }, fx: { gen: one.gen, v: one.v, seed: 7 + k, params: fxDefaultsOf(one) },
          ...(k === 1 ? { opacity: 0.6 } : {}), ...(k === 2 ? { blend: 'multiply', rot: 8 } : {})
        }));
    }));

  for (const n of [1, 2, 4, 5]) add(`cast-${n}`, withCast((doc) => { doc.cast = doc.cast.slice(0, n); }), { page: 'cast' });
  add('cast-design', withCast((doc) => { doc.pageDesign = { id: 'story_under' }; }), { page: 'cast' });
  add('cast-ar', withCast((doc) => {
    doc.format.language = 'ar';
    doc.cast.forEach((one, i) => { one.name = ['ورد', 'توما العجوز', 'المصباح', 'القبطان', 'بيب'][i]; });
  }), { page: 'cast' });

  const RECAP = 'Wren found the paper lighthouse folded in her coat, and Old Toma swore that he had never seen it. That night the lamp began to hum.';
  add('previously', withRecap(RECAP), { page: 'previously' });
  add('previously-long', withRecap(`${RECAP} ${RECAP}`.slice(0, 300), (doc) => { doc.format.pageAspect = '3:2'; }), { page: 'previously' });
  add('previously-design', withRecap(RECAP, (doc) => { doc.pageDesign = { id: 'story_under' }; }), { page: 'previously' });
  add('previously-ar', withRecap('وجدت ورد المنارة الورقية مطوية في معطفها، وفي تلك الليلة بدأ المصباح يهمهم.', (doc) => { doc.format.language = 'ar'; }), { page: 'previously' });

  for (const one of layouts as unknown as { name: string; doc: ComicDoc }[]) add(one.name, one.doc, { page: 'pg_1' });
  return out;
}
