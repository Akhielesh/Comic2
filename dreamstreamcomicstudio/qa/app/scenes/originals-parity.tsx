// QA scene `originals-parity` (LAY-5; the scene contract is in qa/app/index.tsx): the nine Studio Originals' page designs
// (docs/features/page-compositions.md § The Originals' designs) page beside page with the Originals' own pages.
// Each card shows, side by side at the same width:
//   - "This design": a synthetic page 2 (numbered, words under the art where the design sets them) on that design's
//     plate at the Original's page size, the book's own layout (its LAY-1 generators, best fit, exactly as
//     shared/comic/composition/originalDesigns.parity.test.ts scores it) drawn as plain frames in the live area, and
//     the Original's measured content edges as a dashed outline over it;
//   - "The Original, measured": one Original page redrawn from its measurements alone (its paper tone, its frames, its
//     words, its running head and page number), the page whose fit is the book's median unless &page= picks one;
// then the fit (mean IoU over the book, and this page's) and the plate's edges against the measured ones (within 2%
// of the page is a match). Labels are "As in <title>" (owner decision 11).
//
//   ?surface=app&scene=originals-parity              all nine, a grid (one column on a phone)
//                                     &book=<key>    one Original, large (orchard, fox, … hat-shop)
//                                     &page=<n>      that measured page of each book (when it has one)
//                                     &outline=0     the plates alone, no measured outline
//
// Pure: no controller, no requests, nothing spends. Measured numbers only (scripts/ops/measureOriginalLayouts.ts);
// no pixels of the Originals, and server/assets/originals/ is never read here.

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { createEmptyDoc, emptyRender, ORIGINAL_DESIGN_IDS, type Box, type OriginalDesignId as OriginalKey, type Page } from '../../../shared/comic/doc';
import { ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns';
import { platePage, plateSvgMarkup, PLATE_W, type Plate } from '../../../shared/comic/composition/plate';
import designFixture from '../../../shared/comic/composition/__fixtures__/originalDesigns.json';
import frameFixture from '../../../shared/comic/composition/__fixtures__/originals.json';
import { artAspect, bestFit, median, type FrameFit, type MeasuredFramePage } from '../../../shared/comic/composition/__fixtures__/originalsFit';
import type { QaAppScene } from '../index';

interface MeasuredPage {
  page: number;
  tone: string;
  margin: { left: number; top: number; right: number; bottom: number };
  zones?: Box[];
  head?: Box;
  folio?: Box;
}
const designBooks = (designFixture as unknown as { books: Record<string, MeasuredPage[]> }).books;
const frameBooks = (frameFixture as unknown as { books: Record<string, MeasuredFramePage[]> }).books;

/** Within this share of the page, an edge matches (the parity test's tolerance). */
export const PARITY_TOL = 0.02;
/** The book's layouts sit where its frames sit at this mean IoU or better (the parity test's floor). */
export const FIT_FLOOR = 0.85;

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

/** One Original page as measured (fractions of that page): what the scene redraws beside the design. */
export interface MeasuredOriginalPage {
  page: number;
  aspect: number;
  tone?: string;
  frames: Box[];
  zones: Box[];
  head?: Box;
  folio?: Box;
}

export interface ParityCard {
  key: OriginalKey;
  title: string;
  plate: Plate;
  /** The Original's content edges, as fractions of its page. */
  measured: Box;
  rows: ParityRow[];
  /** The page shown beside the plate. */
  original: MeasuredOriginalPage;
  /** The book's own layout on that page, placed in the plate's live area (fractions of the plate), in reading order. */
  frames: Box[];
  /** How well the book's layouts sit where its frames sit: over every measured page, and on the page shown. */
  fit: { mean: number; page: number; generator?: string };
}

/** One Original's plate and its edges against the measured ones (the parity test's numbers). */
export function parityCard(key: OriginalKey, pick?: number): ParityCard | null {
  const o = ORIGINAL_DESIGNS[key];
  const pages = designBooks[key];
  const frames = frameBooks[key];
  if (!o || !pages?.length || !frames?.length) return null;
  const pageAspect = median(frames.map((p) => p.aspect));
  const { doc, page } = sceneDoc(key);
  const plate = platePage(doc, page, artAspect(o, pageAspect));
  if (!plate) return null;
  // The fit is scored on the parity test's plate: the same page with no words, so the band keeps the design's minimum
  // and the page is the Original's size (every page of a book was measured at one size). The art sits at the same
  // pixels on both plates, so the frames move onto this card's plate (taller when its words grow the band) by scale.
  const bare = platePage(doc, { ...page, panels: [] } as Page, artAspect(o, pageAspect));
  if (!bare) return null;
  const k = bare.h / plate.h;
  const onPlate = (b: Box): Box => ({ x: b.x, y: b.y * k, w: b.w, h: b.h * k });
  const fits = frames.map((p) => ({ p, fit: bestFit(key, p, bare.live) }));
  const byScore = [...fits].sort((a, b) => a.fit.score - b.fit.score);
  const shown: { p: MeasuredFramePage; fit: FrameFit } = fits.find((f) => f.p.page === pick) ?? byScore[(byScore.length - 1) >> 1];
  const design = pages.find((p) => p.page === shown.p.page);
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
    rows: [row('Top', live.y, top), row('Left', live.x, left), row('Right', 1 - live.x - live.w, right), row('Foot', plateFoot, foot)],
    original: { page: shown.p.page, aspect: shown.p.aspect, tone: design?.tone, frames: shown.fit.measured, zones: design?.zones ?? [], head: design?.head, folio: design?.folio },
    frames: shown.fit.boxes.map(onPlate),
    fit: { mean: fits.reduce((s, f) => s + f.fit.score, 0) / fits.length, page: shown.fit.score, generator: shown.fit.id }
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** A frame of art: a plain block with an ink edge (the same on the plate and on the measured page, so they compare). */
const FRAME_STYLE = 'fill:var(--ds-surface-strong);stroke:var(--ds-ink);stroke-width:3';
const frameRect = (b: Box, w: number, h: number) => `<rect x="${b.x * w}" y="${b.y * h}" width="${b.w * w}" height="${b.h * h}" style="${FRAME_STYLE}"/>`;

const PlateFigure: React.FC<{ card: ParityCard; outline: boolean }> = ({ card, outline }) => {
  const { plate, measured, frames } = card;
  const markup = useMemo(() => plateSvgMarkup(plate, `<g data-testid="parity-frames">${frames.map((b) => frameRect(b, plate.w, plate.h)).join('')}</g>`), [plate, frames]);
  return (
    <svg viewBox={`0 0 ${plate.w} ${plate.h}`} className="block h-auto w-full" role="img" aria-label={`A page in the design of ${card.title}, with its own layout`}>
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

/** The Original's page redrawn from its measurements only: paper tone, frames, words, running head, page number. */
const OriginalFigure: React.FC<{ card: ParityCard }> = ({ card }) => {
  const { original } = card;
  const w = PLATE_W;
  const h = PLATE_W / original.aspect;
  const box = (b: Box, key: string, style: React.CSSProperties) => <rect key={key} x={b.x * w} y={b.y * h} width={b.w * w} height={b.h * h} style={style} />;
  const words = { fill: 'var(--ds-ink)', fillOpacity: 0.14 };
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="block h-auto w-full"
      role="img"
      aria-label={`Page ${original.page} of ${card.title}, redrawn from its measurements`}
      data-testid="parity-original"
    >
      <rect x={0} y={0} width={w} height={h} style={{ fill: original.tone ?? 'var(--ds-surface)' }} />
      {original.zones.map((z, i) => box(z, `z${i}`, words))}
      {original.head && box(original.head, 'head', { fill: 'var(--ds-ink)', fillOpacity: 0.5 })}
      {original.folio && box(original.folio, 'folio', { fill: 'var(--ds-ink)', fillOpacity: 0.5 })}
      {original.frames.map((f, i) => box(f, `f${i}`, { fill: 'var(--ds-surface-strong)', stroke: 'var(--ds-ink)', strokeWidth: 3 }))}
    </svg>
  );
};

const iouText = (v: number) => v.toFixed(2);

const CardView: React.FC<{ card: ParityCard; outline: boolean }> = ({ card, outline }) => {
  const off = card.rows.filter((r) => !r.ok).length;
  return (
    <article
      aria-labelledby={`parity-${card.key}`}
      className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)}
      data-testid="parity-card"
      data-book={card.key}
      data-off={off}
      data-fit={iouText(card.fit.mean)}
    >
      <h2 id={`parity-${card.key}`} className="m-0 text-[13px] font-semibold text-[var(--ds-ink)]">
        As in {card.title}
      </h2>
      <div className="grid min-w-0 grid-cols-2 items-start gap-2">
        <figure className="m-0 flex min-w-0 flex-col gap-1">
          <div className="overflow-hidden border border-[var(--ds-hairline-soft)]">
            <PlateFigure card={card} outline={outline} />
          </div>
          <figcaption className={cn('text-[11px]', MUTED)}>This design</figcaption>
        </figure>
        <figure className="m-0 flex min-w-0 flex-col gap-1">
          <div className="overflow-hidden border border-[var(--ds-hairline-soft)]">
            <OriginalFigure card={card} />
          </div>
          <figcaption className={cn('text-[11px]', MUTED)}>The Original, page {card.original.page}, measured</figcaption>
        </figure>
      </div>
      <p className="m-0 text-[11.5px] tabular-nums text-[var(--ds-ink)]" data-testid="parity-fit">
        Its layouts sit where its frames sit: {iouText(card.fit.mean)} over the book, {iouText(card.fit.page)} on this page{' '}
        <span className={card.fit.mean >= FIT_FLOOR ? MUTED : 'font-semibold'}>{card.fit.mean >= FIT_FLOOR ? '(match)' : `(under ${iouText(FIT_FLOOR)})`}</span>
      </p>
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
  const pick = useMemo(() => Number(param('page')) || undefined, []);
  const cards = useMemo(() => (book ? [book] : [...ORIGINAL_DESIGN_IDS]).map((k) => parityCard(k, pick)).filter((c): c is ParityCard => !!c), [book, pick]);
  return (
    <main aria-labelledby="originals-parity-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Page designs</p>
        <h1 id="originals-parity-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The Originals’ page designs
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Each design on a page the size of its Original, with the book’s own layout, beside one of the Original’s pages redrawn from its measurements. The dashed line is where the Original’s pages keep their pictures and words; within 2% of the page is a match, and the layouts match at a mean overlap (IoU) of 0.85 or more.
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
