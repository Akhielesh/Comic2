// A synthetic comic for the Page design demos (LAY-4): the Gallery, the `page-design` QA scene and the sheet's tests.
// Two pages lettered over the art: page 1 drawn (a caption, two speakers and a sound effect), page 2 planned. Nothing
// here is a real person's comic; the picture is an inline drawing.

import { createEmptyDoc, emptyRender, type ComicDoc, type Line, type Page, type PageDesign, type Panel } from '../../../shared/comic/doc';

/** Where page 1's drawing lives in the demo (served from DESIGN_DEMO_IMAGES). */
export const DESIGN_DEMO_ART = 'gallery/design-page-1.png';

/** A simple three-panel harbour scene at 2:3 (sea, a boat, a light on the far shore). */
const pageArt = (): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1500">` +
      `<rect width="1000" height="1500" fill="#fdfaf3"/>` +
      `<rect x="20" y="20" width="960" height="700" fill="#2b4c7e"/><circle cx="800" cy="200" r="70" fill="#f6e7a1"/>` +
      `<path d="M20 560 Q260 500 500 560 T980 560 V720 H20Z" fill="#1d3557"/><path d="M380 520 h240 l-40 60 h-160z" fill="#e9c46a"/>` +
      `<rect x="20" y="740" width="470" height="740" fill="#3d5a80"/><circle cx="255" cy="1010" r="110" fill="#f4a261"/>` +
      `<rect x="510" y="740" width="470" height="740" fill="#293241"/><circle cx="880" cy="900" r="16" fill="#ffd166"/>` +
      `</svg>`
  )}`;

/** The demo studio's pictures by path. */
export const DESIGN_DEMO_IMAGES: Readonly<Record<string, string>> = { [DESIGN_DEMO_ART]: pageArt() };

const line = (id: string, kind: Line['kind'], text: string, speakerId?: string): Line => ({ id, kind, text, ...(speakerId ? { speakerId } : {}) });

const panel = (id: string, n: number, lines: Line[], castIds: string[] = []): Panel =>
  ({ id, n, size: n === 1 ? 'wide' : 'medium', shot: n === 1 ? 'wide' : 'medium', action: `Beat ${n}.`, castIds, lines }) as Panel;

export interface DesignDemoOptions {
  /** The design the pages wear (none: Classic, the pages as drawn). */
  design?: PageDesign | null;
  /** Words lettered into the picture (they stay there: no Words row, no band). */
  inArt?: boolean;
}

export const designGalleryDoc = (opts: DesignDemoOptions = {}): ComicDoc => {
  const doc = createEmptyDoc('doc_gallery_designs', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', lettering: opts.inArt ? 'in_art' : 'overlay' };
  doc.cast = [
    { id: 'ch_mara', name: 'Mara', tier: 'lead', look: { summary: 'A sailor in a yellow coat' }, refs: [], sheet: { status: 'none', history: [] } },
    { id: 'ch_ivo', name: 'Ivo', tier: 'support', look: { summary: 'A lighthouse keeper' }, refs: [], sheet: { status: 'none', history: [] } }
  ] as unknown as ComicDoc['cast'];
  const first: Page = {
    id: 'pg_1',
    n: 1,
    summary: 'Mara and Ivo see a light across the harbour.',
    layout: '',
    panels: [
      panel('pg_1_p1', 1, [line('pg_1_l1', 'caption', 'The harbour was quiet that night.')]),
      panel('pg_1_p2', 2, [line('pg_1_l2', 'speech', 'There! A light on the far shore.', 'ch_mara')], ['ch_mara']),
      panel('pg_1_p3', 3, [line('pg_1_l3', 'speech', 'Then we row. Now.', 'ch_ivo'), line('pg_1_l4', 'sfx', 'SPLASH')], ['ch_mara', 'ch_ivo'])
    ],
    render: { ...emptyRender(), status: 'ready', asset: { path: DESIGN_DEMO_ART, source: 'generated', at: 1, w: 1000, h: 1500 } },
    balloons: []
  } as unknown as Page;
  const second: Page = {
    id: 'pg_2',
    n: 2,
    summary: 'They row out.',
    layout: '',
    panels: [panel('pg_2_p1', 1, [line('pg_2_l1', 'caption', 'The oars dipped in the dark water.')])],
    render: emptyRender(),
    balloons: []
  } as unknown as Page;
  doc.pages = [first, second];
  doc.format = { ...doc.format, pageCount: 2 };
  if (opts.design) doc.pageDesign = opts.design;
  return { ...doc, gate: null };
};
