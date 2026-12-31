// The comic behind the Gallery's "Review my comic in the chat" and "A finished drawing in the chat" demos: three drawn
// pages of an invented harbour story with a stored page check, a page that changed since it was drawn, and nothing else. The drawing is made here
// (cards/structure/demoArt.ts), so the demo asks no server for anything.

import { bookReview, cardLines } from '../../../shared/comic/bookReview';
import { createEmptyDoc, emptyRender, pageSpecHash, type Card, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { partsOf } from '../../../shared/comic/parts';
import type { ReviewCard } from '../../../shared/comic/review/card';
import { STRUCTURE_DEMO_ART } from '../conversation/cards/structure/demoArt';

type RendersCard = Extract<Card, { type: 'renders' }>;

const BEATS = ['Mara reads the map on the pier.', 'The boat leans into the wind.', 'A light on the far shore.'];

const pageOf = (n: number): Page =>
  ({
    id: `pg_${n}`,
    n,
    summary: BEATS[(n - 1) % BEATS.length],
    layout: '',
    render: emptyRender(),
    balloons: [],
    panels: BEATS.map((action, i): Panel => ({ id: `pn_${n}_${i + 1}`, n: i + 1, size: i === 0 ? 'wide' : 'medium', shot: 'medium', action, castIds: ['ch_mara'], lines: [] }))
  }) as unknown as Page;

type Fault = { panel: number; severity: 'major' | 'minor'; note: string };
const FAULTS: Readonly<Record<number, readonly Fault[]>> = {
  1: [{ panel: 2, severity: 'major', note: 'Mara’s coat is blue here; on her sheet it is yellow' }],
  2: [{ panel: 0, severity: 'minor', note: 'The harbour wall is on the other side' }]
};

/** Page `n` as the plan now has it: its first picture shows something else than what was drawn. */
const changeInPlan = (doc: ComicDoc, n: number): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.n === n ? { ...p, panels: p.panels.map((x, i) => (i === 0 ? { ...x, action: 'Mara runs along the pier in the rain.' } : x)) } : p))
});

/** Every page drawn from the plan as it is, with its check; then page 3's first picture is changed in the plan. */
export const reviewDemoDoc = (pages = 3, faults: Readonly<Record<number, readonly Fault[]>> = FAULTS): ComicDoc => {
  const doc = createEmptyDoc('doc_gallery_review', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: pages, pageAspect: '2:3' };
  doc.cast = [{ id: 'ch_mara', name: 'Mara', tier: 'lead', look: { summary: 'A sailor in a yellow coat' }, refs: [], sheet: { status: 'none', history: [] } }] as unknown as ComicDoc['cast'];
  doc.pages = Array.from({ length: pages }, (_, i) => pageOf(i + 1));
  doc.pages = doc.pages.map((p) => {
    const count = p.panels.length;
    const qc = {
      score: 0.8,
      issues: [],
      checkedAt: 1,
      findings: (faults[p.n] ?? []).map((f, i) => ({ id: `f${i}`, kind: 'identity', ...f })),
      boxesFrom: 'vision',
      panelBoxes: p.panels.map((_, i) => ({ x: 0, y: i / count, w: 1, h: 1 / count })),
      beats: p.panels.map((_, i) => i + 1),
      crosses: [],
      panelShapes: p.panels.map(() => 'rect')
    };
    return { ...p, render: { ...emptyRender(), status: 'ready', asset: { path: STRUCTURE_DEMO_ART, w: 480, h: 720, model: 'demo', at: 1 }, specHash: pageSpecHash(doc, p), parts: partsOf(doc, p), qc } } as unknown as Page;
  });
  return faults === FAULTS ? changeInPlan(doc, 3) : doc;
};

/** A run of three pages that just finished: page 1 has a fault, page 2 changed since it was drawn, page 3 is fine. */
export const drawnRunDemoDoc = (): ComicDoc => changeInPlan(reviewDemoDoc(3, { 1: FAULTS[1] }), 2);

export const drawnRunDemoCard = (doc: ComicDoc, id: string): RendersCard => ({ type: 'renders', id, label: 'Drawing pages 1–3', targets: doc.pages.map((p) => ({ kind: 'page', id: p.id })) });

/** A long book: eight pages with a note each and one serious one, so the card opens with a few and "Show all". */
export const reviewDemoLongDoc = (): ComicDoc =>
  reviewDemoDoc(8, Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, [{ panel: (i % 3) + 1, severity: i === 6 ? 'major' : 'minor', note: i === 6 ? 'the lantern is in the wrong hand' : 'the rope is a different colour' } as Fault]])));

export const reviewDemoCard = (doc: ComicDoc): ReviewCard => ({ type: 'review', id: 'gl_review', lines: cardLines(bookReview(doc, { device: false }).lines) });
