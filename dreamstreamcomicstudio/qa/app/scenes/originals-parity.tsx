// QA scene `originals-parity` (LAY-5; the scene contract is in qa/app/index.tsx): the nine Studio Originals' page designs
// (docs/features/page-compositions.md § The Originals' designs) beside what was measured on the Originals' own pages.
// Each card is a synthetic page 2 (numbered, words under the art where the design sets them) drawn on that design's plate
// at the Original's page size, the art area a plain block, with the Original's measured content edges as a dashed
// outline over it; under it, the plate's edges against the measured ones (within 2% of the page is a match, as in
// shared/comic/composition/originalDesigns.parity.test.ts). Labels are "As in <title>" (owner decision 11).
//
//   ?surface=app&scene=originals-parity              all nine, a grid (one column on a phone)
//                                     &book=<key>    one Original, large (orchard, fox, … hat-shop)
//                                     &outline=0     the plates alone, no measured outline
//
// Pure: no controller, no requests, nothing spends. Measured numbers only (scripts/ops/measureOriginalLayouts.ts);
// no pixels of the Originals, and server/assets/originals/ is never read here.

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { createEmptyDoc, emptyRender, ORIGINAL_DESIGN_IDS, type Box, type OriginalDesignId as OriginalKey, type Page } from '../../../shared/comic/doc';
import { ORIGINAL_DESIGNS, type OriginalDesign } from '../../../shared/comic/composition/originalDesigns';
import { platePage, plateSvgMarkup, PLATE_W, type Plate } from '../../../shared/comic/composition/plate';
import designFixture from '../../../shared/comic/composition/__fixtures__/originalDesigns.json';
import frameFixture from '../../../shared/comic/composition/__fixtures__/originals.json';
import type { QaAppScene } from '../index';

interface MeasuredPage {
  margin: { left: number; top: number; right: number; bottom: number };
  zones?: Box[];
}
const designBooks = (designFixture as unknown as { books: Record<string, MeasuredPage[]> }).books;
const frameBooks = (frameFixture as unknown as { books: Record<string, { aspect: number }[]> }).books;

/** Within this share of the page, an edge matches (the parity test's tolerance). */
export const PARITY_TOL = 0.02;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The art area a design leaves on a page of this shape (as the parity test draws it). */
const artAspect = (o: OriginalDesign, pageAspect: number): number => {
  const e = o.entry;
  const band = e.band.max > 0 ? 0.022 + e.band.min : 0;
  const liveH = PLATE_W / pageAspect - (e.margin.top + e.margin.bottom + band) * PLATE_W;
  return (PLATE_W * (1 - 2 * e.margin.side)) / liveH;
};

const LINES = [
  { id: 'l1', kind: 'caption', text: 'The lamps came on along the street.' },
  { id: 'l2', kind: 'speech', text: 'Is the shop still open?', speakerId: 'ch_a' },
  { id: 'l3', kind: 'speech', text: 'For you, always.', speakerId: 'ch_b' }
] as const;

/** A synthetic page 2 in the Original's design: three panels, one line each. */
const sceneDoc = (key: OriginalKey) => {
  const doc = createEmptyDoc(`doc_qa_parity_${key}`, 'Synthetic Tale', 1);
  doc.pageDesign = { id: key };
  doc.cast = [
    { id: 'ch_a', name: 'Ada', tier: 'lead', look: { summary: 'A traveller' }, refs: [], sheet: { status: 'none', history: [] } },
    { id: 'ch_b', name: 'Bo', tier: 'support', look: { summary: 'A shopkeeper' }, refs: [], sheet: { status: 'none', history: [] } }
  ] as unknown as typeof doc.cast;
  const panels = LINES.map((l, i) => ({ id: `pn_${i + 1}`, n: i + 1, size: 'medium', shot: 'medium', action: '', castIds: [], lines: [{ ...l }] }));
  const page = { id: 'pg_2', n: 2, summary: '', layout: '', panels, render: emptyRender(), balloons: [] } as unknown as Page;
  doc.pages = [{ ...page, id: 'pg_1', n: 1, panels: [] } as Page, page];
  return { doc, page };
};

export interface ParityRow {
  edge: 'Top' | 'Left' | 'Right' | 'Foot';
  plate: number;
  measured: number;
  ok: boolean;
}

export interface ParityCard {
  key: OriginalKey;
  title: string;
  plate: Plate;
  /** The Original's content edges, as fractions of its page. */
  measured: Box;
  rows: ParityRow[];
}

/** One Original's plate and its edges against the measured ones (the parity test's numbers). */
export function parityCard(key: OriginalKey): ParityCard | null {
  const o = ORIGINAL_DESIGNS[key];
  const pages = designBooks[key];
  const frames = frameBooks[key];
  if (!o || !pages?.length || !frames?.length) return null;
  const pageAspect = median(frames.map((p) => p.aspect));
  const { doc, page } = sceneDoc(key);
  const plate = platePage(doc, page, artAspect(o, pageAspect));
  if (!plate) return null;
  const left = median(pages.map((p) => p.margin.left));
  const right = median(pages.map((p) => p.margin.right));
  const top = median(pages.map((p) => p.margin.top));
  const foot = median(pages.map((p) => Math.max(1 - p.margin.bottom, ...(p.zones ?? []).map((z) => z.y + z.h))));
  const live = plate.live;
  const plateFoot = plate.band ? (plate.band.y + plate.band.h) / plate.h : live.y + live.h;
  const row = (edge: ParityRow['edge'], at: number, measured: number): ParityRow => ({ edge, plate: at, measured, ok: Math.abs(at - measured) <= PARITY_TOL });
  return {
    key,
    title: o.title,
    plate,
    measured: { x: left, y: top, w: 1 - left - right, h: foot - top },
    rows: [row('Top', live.y, top), row('Left', live.x, left), row('Right', 1 - live.x - live.w, right), row('Foot', plateFoot, foot)]
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

const PlateFigure: React.FC<{ card: ParityCard; outline: boolean }> = ({ card, outline }) => {
  const { plate, measured } = card;
  const live = plate.live;
  const art = `<rect x="${live.x * plate.w}" y="${live.y * plate.h}" width="${live.w * plate.w}" height="${live.h * plate.h}" style="fill:var(--ds-surface-strong)"/>`;
  const markup = useMemo(() => plateSvgMarkup(plate, art), [plate, art]);
  return (
    <svg viewBox={`0 0 ${plate.w} ${plate.h}`} className="block h-auto w-full" role="img" aria-label={`A page in the design of ${card.title}`}>
      <g dangerouslySetInnerHTML={{ __html: markup }} />
      {outline && (
        <rect
          data-testid="parity-outline"
          x={measured.x * plate.w}
          y={measured.y * plate.h}
          width={measured.w * plate.w}
          height={measured.h * plate.h}
          fill="none"
          style={{ stroke: 'var(--ds-ink)' }}
          strokeWidth={4}
          strokeDasharray="16 10"
          aria-hidden
        />
      )}
    </svg>
  );
};

const CardView: React.FC<{ card: ParityCard; outline: boolean }> = ({ card, outline }) => {
  const off = card.rows.filter((r) => !r.ok).length;
  return (
    <article
      aria-labelledby={`parity-${card.key}`}
      className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)}
      data-testid="parity-card"
      data-book={card.key}
      data-off={off}
    >
      <h2 id={`parity-${card.key}`} className="m-0 text-[13px] font-semibold text-[var(--ds-ink)]">
        As in {card.title}
      </h2>
      <div className="overflow-hidden border border-[var(--ds-hairline-soft)]">
        <PlateFigure card={card} outline={outline} />
      </div>
      <table className="w-full text-[11.5px] tabular-nums">
        <caption className="sr-only">Content edges of {card.title}: this design and the Original</caption>
        <thead>
          <tr className={MUTED}>
            <th scope="col" className="text-start font-medium">
              Edge
            </th>
            <th scope="col" className="text-end font-medium">
              Design
            </th>
            <th scope="col" className="text-end font-medium">
              Original
            </th>
            <th scope="col" className="text-end font-medium">
              <span className="sr-only">Match</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {card.rows.map((r) => (
            <tr key={r.edge} className="text-[var(--ds-ink)]">
              <th scope="row" className="text-start font-normal">
                {r.edge}
              </th>
              <td className="text-end">{pct(r.plate)}</td>
              <td className="text-end">{pct(r.measured)}</td>
              <td className={cn('text-end', r.ok ? MUTED : 'font-semibold')}>{r.ok ? 'match' : `off ${pct(Math.abs(r.plate - r.measured))}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
};

const param = (name: string): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name));

function OriginalsParityScene() {
  const book = useMemo(() => {
    const v = param('book');
    return (ORIGINAL_DESIGN_IDS as readonly string[]).includes(v ?? '') ? (v as OriginalKey) : null;
  }, []);
  const outline = useMemo(() => param('outline') !== '0', []);
  const cards = useMemo(() => (book ? [book] : [...ORIGINAL_DESIGN_IDS]).map(parityCard).filter((c): c is ParityCard => !!c), [book]);
  return (
    <main aria-labelledby="originals-parity-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Page designs</p>
        <h1 id="originals-parity-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The Originals’ page designs
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Each design on a page the size of its Original. The dashed line is where the Original’s own pages keep their pictures and words; within 2% of the page is a match.
        </p>
        <div className={cn('grid min-w-0 gap-3', book ? 'max-w-md grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3')} data-testid="parity-grid">
          {cards.map((c) => (
            <CardView key={c.key} card={c} outline={outline} />
          ))}
        </div>
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'originals-parity', title: "Style: the Originals' page designs beside their measured pages", Scene: OriginalsParityScene };
export default scene;
