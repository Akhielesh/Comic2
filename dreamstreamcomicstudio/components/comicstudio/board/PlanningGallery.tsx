// Gallery demos (Settings → Gallery → Comic Studio) for planning a comic (docs/features/comic-studio-v4.md § Watch the
// plan, § One approval): the Pages tab while the Director paces the story, while it writes page 5 of 8, and as the strip
// over a plan being replaced; then the plan card (the pages, the price, one Approve) on an own key and on the allowance.
// Synthetic only: an invented comic; nothing reaches the server.

import React from 'react';
import type { PlanPreviewPage, PlanPreviewPanel } from '../../../shared/comic/events';
import { createEmptyDoc, type ComicDoc, type Page, type PanelSize, type ShotType } from '../../../shared/comic/doc';
import type { PlanPreview } from '../types';
import type { ComicStudioController } from '../useStudio';
import { GateCard } from '../conversation/cards/GateCard';
import { PlanProgress } from './PlanProgress';

const BEATS = [
  'The tide clock on the harbour wall stops at four, and the sea stops with it.',
  'Ada climbs the frozen tower with a borrowed lantern and finds the great gear cracked.',
  'Inside the clock a child is sitting on the pendulum, holding it still with both hands.',
  'The child will let go only if somebody tells the sea to give the boats back.',
  'Ada rows out over the stopped water and reads eleven names aloud.',
  'One by one the harbour lamps answer her from the dark.',
  'She comes back at dawn with a rope over her shoulder and every boat behind it.',
  'The child lets go. The clock strikes, and the tide comes home.'
];
const G = 0.03;
const row = (y: number, h: number, widths: number[]) => {
  const free = 1 - 2 * G - (widths.length - 1) * G * 0.6;
  const sum = widths.reduce((a, b) => a + b, 0);
  let x = G;
  return widths.map((w) => {
    const box = { x, y, w: (free * w) / sum, h };
    x += box.w + G * 0.6;
    return box;
  });
};
/** Rows of a page as [share of the height, panel widths]. */
const LAYOUTS: [number, number[]][][] = [
  [[3, [1]], [2, [1, 1]]],
  [[2, [3, 2]], [2, [1]], [2, [1, 1]]],
  [[1, [1]]],
  [[2, [1, 1]], [2, [2, 3]]],
  [[2, [1]], [3, [1]], [1.6, [1, 1, 1]]]
];
const SHOTS: ShotType[] = ['establishing', 'medium', 'close_up', 'over_shoulder', 'insert', 'wide'];

/** A page as the writer has just finished it. */
export const previewPage = (n: number): PlanPreviewPage => {
  const layout = LAYOUTS[(n - 1) % LAYOUTS.length];
  const free = 1 - 2 * G - (layout.length - 1) * G * 0.6;
  const sum = layout.reduce((a, [h]) => a + h, 0);
  const panels: PlanPreviewPanel[] = [];
  let y = G;
  for (const [share, widths] of layout) {
    const h = (free * share) / sum;
    for (const box of row(y, h, widths)) panels.push({ n: panels.length + 1, box, shot: SHOTS[(n + panels.length) % SHOTS.length], speech: panels.length % 3, captions: panels.length ? 0 : 1, sfx: 0 });
    y += h + G * 0.6;
  }
  return { n, summary: BEATS[n - 1], panels };
};

const preview = (id: string, over: Partial<PlanPreview>): PlanPreview => ({
  id, phase: 'pages', total: BEATS.length, done: 0, outline: [], pages: {}, startedAt: Date.now() - 34_000, streamIds: [], ...over
});
const written = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, previewPage(i + 1)]));
const outline = BEATS.map((summary, i) => ({ n: i + 1, summary }));

// ── The plan card ───────────────────────────────────────────────────────────
const SIZES: PanelSize[][] = [
  ['wide', 'medium', 'medium'],
  ['large', 'small', 'wide', 'medium', 'medium'],
  ['splash'],
  ['medium', 'medium', 'wide', 'small', 'large'],
  ['wide', 'wide', 'small', 'small', 'small']
];
const planPage = (n: number): Page => ({
  id: `gl_pg_${n}`,
  n,
  summary: BEATS[n - 1],
  layout: '',
  panels: SIZES[(n - 1) % SIZES.length].map((size, i) => ({
    id: `gl_pg_${n}_${i}`, n: i + 1, size, shot: SHOTS[(n + i) % SHOTS.length], action: BEATS[n - 1], castIds: [],
    lines: i % 2 ? [{ id: `gl_ln_${n}_${i}`, kind: 'speech' as const, text: 'Hold it still.' }] : []
  })),
  render: { status: 'none', history: [] },
  balloons: []
});
const planDoc = (id: string, gate: Partial<NonNullable<ComicDoc['gate']>> = {}, over: Partial<ComicDoc> = {}): ComicDoc => {
  const doc = createEmptyDoc(id, 'The Tide Clock', 1);
  return {
    ...doc,
    format: { ...doc.format, pageCount: BEATS.length, storyShape: 'slice' },
    ...over,
    pages: BEATS.map((_, i) => planPage(i + 1)),
    planStatus: 'draft',
    gate: {
      id: `${id}_gate`, reason: 'plan_review', title: 'Draw 8 pages and the cover?', summary: '8 pages, the cover and 2 character sheets.', estimateUsd: 0.88, imageCount: 11,
      model: 'gemini-3.1-flash-image-preview', action: { type: 'render_pages', includeCover: true, pageIds: BEATS.map((_, i) => `gl_pg_${i + 1}`), quotedUsd: 0.88 }, status: 'open', createdAt: 1, ...gate
    }
  };
};
const studioOf = (doc: ComicDoc, governed: boolean): ComicStudioController =>
  ({
    doc, byok: !governed, act: async () => undefined, patch: async () => undefined, openPage: () => undefined, urlFor: () => undefined,
    caps: governed ? { usage: { governed: true, pctPerStandardPage: 2 } } : null
  }) as unknown as ComicStudioController;

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>;

export function PlanningGallery() {
  const demos = React.useMemo(
    () => ({
      pacing: preview('gl_plan_pacing', { phase: 'outline', total: 4, startedAt: Date.now() }),
      writing: preview('gl_plan_writing', { done: 4, outline, pages: written(4) }),
      replacing: preview('gl_plan_replacing', { done: 6, outline, pages: written(6), startedAt: Date.now() - 71_000 }),
      own: studioOf(planDoc('gl_plan_own'), false),
      allowance: studioOf(planDoc('gl_plan_allowance', {}, { format: { ...createEmptyDoc('gl', '', 1).format, pageCount: BEATS.length, storyShape: 'action', storyShapeBy: 'person' }, planInputHash: 'before' }), true),
      approved: studioOf(planDoc('gl_plan_approved', { status: 'approved' }), false)
    }),
    []
  );
  return (
    <div className="space-y-5" data-slot="planning-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>Watch the plan: each page’s idea turns into its wireframe, in place, as it is written</Caption>
        <PlanProgress preview={demos.writing} aspect="2:3" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The first seconds: the story is being paced, and every page already has its place</Caption>
        <PlanProgress preview={demos.pacing} aspect="2:3" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Planning again: a strip over the pages that stay until the new plan is ready</Caption>
        <PlanProgress preview={demos.replacing} aspect="2:3" replacing={8} />
      </figure>
      <div className="grid gap-5 lg:grid-cols-2">
        <figure className="m-0 min-w-0 space-y-1.5">
          <Caption>The plan card: every page, the price of drawing them and one Approve (an own key reads dollars)</Caption>
          <GateCard card={{ type: 'gate', id: 'gl_plan_own_card', gateId: 'gl_plan_own_gate' }} studio={demos.own} />
        </figure>
        <figure className="m-0 min-w-0 space-y-1.5">
          <Caption>On an included plan the same card reads a share of the usage. Here another pace was picked, so planning again has its own price</Caption>
          <GateCard card={{ type: 'gate', id: 'gl_plan_allowance_card', gateId: 'gl_plan_allowance_gate' }} studio={demos.allowance} />
        </figure>
        <figure className="m-0 min-w-0 space-y-1.5">
          <Caption>Approved: the pages stay, the buttons go</Caption>
          <GateCard card={{ type: 'gate', id: 'gl_plan_approved_card', gateId: 'gl_plan_approved_gate' }} studio={demos.approved} />
        </figure>
      </div>
    </div>
  );
}

export default PlanningGallery;
