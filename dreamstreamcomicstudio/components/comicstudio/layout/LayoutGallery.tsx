// Gallery demo "Page layouts" (LAY-1; docs/features/page-compositions.md): the true thumbs, the book strip (row layouts,
// cells layouts, still planning, all drawn, waiting for an approval, for kids) and an older comic's Design these pages;
// then a synthetic composed comic's Layout sheet on
// an undrawn page (the Director's pick first, a "Same as page 1" card), the same sheet on a drawn page (Redraw with its
// price, in dollars on an own key and as a share of the usage on the allowance), the kids sheet, the family sheet and
// the layout card in chat with its Undo. Drawn to the layout (LAY-2, with COMIC_COMPOSED_PAGES on): a page drawing into
// its cells (the making sweep over them), the loose notice (Reframe) and the off notice (Keep it as drawn, free, or
// Redraw to the layout, priced in usage on the allowance and in dollars on an own key). Shape it by hand (LAY-3): Layout
// mode on a drawn page shown in its frames (the lines, the chosen panel's corners, the bar, the fit words), a panel
// reshaped past its drawing with "Redraw panel 2 to fit" priced in usage and in dollars, the kids' bar and a page that
// reads out of order with its free Renumber. Page designs (LAY-4): the Page design sheet over a drawn page 1, each card a
// mini-page of it in that design, with the Fine-tune rows; the four big cards young voices see; and a book lettered into
// its pictures, where the words stay put (no Words row). From the Library (LAY-5): the sheet with an Original's design on
// the pages ("As in Hat Shop", then "Use its layouts too"), and the layout card in chat after the Director's
// set_page_design (page 1 before and after on its paper, Undo). Taps change the demo's own copy of the comic; nothing is
// sent and nothing spends.

import React from 'react';
import type { ComicDoc, Page, Panel } from '../../../shared/comic/doc';
import { createEmptyDoc, emptyRender } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { familyChangeOps, layoutChangeCardFor, pickComposition } from '../../../shared/comic/composition/change';
import { cellsOf, guideCutOps, type CellsStatus } from '../../../shared/comic/composition/cells';
import { cn } from '../../../lib/utils';
import { RADIUS_PANEL } from '../../chat/studioDesign';
import { ComicPageView } from '../board/ComicPageView';
import { Demo, useGalleryStudio, type Who } from '../style/StyleSamplesGallery';
import { LayoutPicker } from './LayoutSheet';
import { FamilyPicker } from './FamilySheet';
import LayoutChangeChatCard from './LayoutChangeCard';
import { CellsNotice } from './CellsNotice';
import { CellsSweep } from '../board/CellsSweep';
import { layoutSheetView } from './layoutModel';
import { PageDesignPicker } from './PageDesignSheet';
import { DESIGN_DEMO_IMAGES, designGalleryDoc } from './designGalleryDoc';
import { designChangeOf, designPickOps } from '../../../shared/comic/composition/designPick';
import type { PageDesign } from '../../../shared/comic/doc';
import { LayoutMode } from './LayoutMode';
import { LayoutPanel } from './LayoutPanel';
import { layoutModeOf } from '../../../shared/comic/editor/handLayout';
import { COMPOSITIONS } from '../../../shared/comic/composition/catalog';
import { compositionName } from '../../../shared/comic/composition/why';
import { BookLayoutRow } from '../board/BookLayoutRow';
import { CompositionThumb } from './CompositionThumb';
import { RhythmStrip } from './RhythmStrip';
import { rhythmDemoDoc, rhythmDemoImages, type RhythmDemoOptions } from './rhythmDemoDoc';
import { thumbFor } from './layoutModel';

const ACTIONS = ['Mara reads the map.', 'The boat leans into the wind.', 'A light on the far shore.', 'Everyone looks up.'];

const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({
    id: `pn_${pageN}_${k + 1}`,
    n: k + 1,
    size: k === 0 ? 'large' : 'medium',
    shot: k === 0 ? 'wide' : 'medium',
    action: ACTIONS[k % ACTIONS.length],
    castIds: [],
    lines: []
  })) as Panel[];

/** A four-page Classic comic the Director laid out; page 1 repeats page 2's second-best layout, so page 2 shows "Same as page 1". */
export const layoutGalleryDoc = (): ComicDoc => {
  const doc = createEmptyDoc('doc_gallery_layouts', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  doc.pages = [3, 3, 4, 3].map(
    (count, i) => ({ id: `pg_${i + 1}`, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, count), render: emptyRender(), balloons: [] }) as unknown as Page
  );
  doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  const other = layoutSheetView(doc, doc.pages[1]).options.find((o) => !o.pick && !o.current && o.sameAs === null);
  const op = other && pickComposition(doc, doc.pages[0], other.entry);
  return op ? applyOps(doc, [op]) : doc;
};

// ── Drawn to the layout (LAY-2) ──────────────────────────────────────────────────────────────────────────────────

/** Each page of the cells comic and what its drawing came to: drawn into its cells and checked, or still drawing. */
export const CELLS_DEMO_PAGES = [
  { id: 'pg_1', state: 'ok', entry: 'slant-trio', scores: [0.96, 0.93, 0.91] },
  { id: 'pg_2', state: 'loose', entry: 'offset-trio', scores: [0.94, 0.62, 0.9] },
  { id: 'pg_3', state: 'off', entry: 'slant-trio', scores: [0.82, 0.31, 0.55] },
  { id: 'pg_4', state: 'drawing', entry: 'offset-trio', scores: [] }
] as const satisfies readonly { id: string; state: CellsStatus | 'drawing'; entry: string; scores: readonly number[] }[];

export type CellsDemoState = (typeof CELLS_DEMO_PAGES)[number]['state'];

/**
 * A four-page comic lettered over the art, each page composed with a cells layout (three panels): page 1 drew into its
 * cells and fits (shown in its frames), page 2 is loose (panel 2 cropped tight), page 3 is off (shown as drawn) and
 * page 4 is drawing into its cells now. The guide's verdicts are the ones the server's check writes (guideCutOps).
 */
export const cellsDemoDoc = (): ComicDoc => {
  const base = createEmptyDoc('doc_gallery_cells', 'Harbor Lights', 1);
  let doc: ComicDoc = { ...base, format: { ...base.format, pageAspect: '2:3', layoutFamily: 'action', layoutVariety: 'bold', lettering: 'overlay' } };
  doc.pages = CELLS_DEMO_PAGES.map(
    ({ id }, i) => ({ id, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, 3), render: emptyRender(), balloons: [] }) as unknown as Page
  );
  doc = applyOps(
    doc,
    CELLS_DEMO_PAGES.map(({ id, entry }) => ({ op: 'page_composition' as const, pageId: id, composition: { id: entry, v: 1 as const, by: 'person' as const } }))
  );
  CELLS_DEMO_PAGES.forEach(({ id, state, scores }, i) => {
    const page = doc.pages.find((p) => p.id === id)!;
    if (state === 'drawing') {
      doc = { ...doc, pages: doc.pages.map((p) => (p.id === id ? { ...p, render: { ...emptyRender(), status: 'rendering', updatedAt: 1 } } : p)) as Page[] };
      return;
    }
    const path = `gallery/drawing-${i + 1}.png`;
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === id ? { ...p, render: { ...emptyRender(), status: 'ready', asset: { path, source: 'generated', at: 1, w: 1000, h: 1500 } } } : p)) as Page[] };
    const cells = cellsOf(doc, page);
    const verdict = { status: state, score: Math.min(...scores), cells: cells.map((c, k) => ({ panelId: c.panelId, score: scores[k], cut: { ...c.box } })) };
    doc = applyOps(doc, guideCutOps(page, path, cells, verdict, 2));
  });
  return { ...doc, gate: null };
};

/** A demo studio with composed pages on (COMIC_COMPOSED_PAGES). */
const useComposedStudio = (doc: ComicDoc, who?: Who) => {
  const base = useGalleryStudio(doc, who);
  return React.useMemo(() => ({ ...base, caps: { ...base.caps, composedPages: true } }), [base]);
};

const NoticeDemo: React.FC<{ pageId: string; who?: Who }> = ({ pageId, who }) => {
  const studio = useComposedStudio(cellsDemoDoc(), who);
  return (
    <Frame>
      <CellsNotice studio={studio} pageId={pageId} byok={who === 'own-key'} />
    </Frame>
  );
};

const SweepDemo: React.FC = () => {
  const studio = useComposedStudio(cellsDemoDoc());
  const doc = studio.doc!;
  const page = doc.pages.find((p) => p.id === 'pg_4')!;
  return (
    <Frame className="max-w-[12rem]">
      <ComicPageView doc={doc} page={page} alt={`Page ${page.n}`} develop={false}>
        <CellsSweep doc={doc} page={page} caps={studio.caps} />
      </ComicPageView>
    </Frame>
  );
};

/** The same comic with page 2 drawn. */
const drawnDoc = (): ComicDoc => {
  const doc = layoutGalleryDoc();
  return {
    ...doc,
    pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { ...p.render, status: 'ready', asset: { path: 'gallery/page-2.png', w: 1000, h: 1500 } } } : p)) as Page[]
  };
};

const Frame: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('max-w-[30rem] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL, className)}>{children}</div>
);

const PickerDemo: React.FC<{ doc: ComicDoc; who?: Who; kids?: boolean }> = ({ doc, who, kids }) => {
  const base = useGalleryStudio(doc, who);
  const studio = React.useMemo(() => (kids ? { ...base, caps: { ...base.caps, youngCreator: true as const } } : base), [base, kids]);
  return (
    <Frame>
      <LayoutPicker studio={studio} pageId="pg_2" byok={who === 'own-key'} />
    </Frame>
  );
};

const FamilyDemo: React.FC = () => {
  const studio = useGalleryStudio(layoutGalleryDoc());
  return (
    <Frame>
      <FamilyPicker studio={studio} />
    </Frame>
  );
};

const CardDemo: React.FC = () => {
  const { after, card } = React.useMemo(() => {
    const was = layoutGalleryDoc();
    const now = applyOps(was, familyChangeOps(was, 'cinematic', 'varied').ops);
    return {
      after: now,
      card: layoutChangeCardFor('lc_gallery', was, now, was.pages.map((p) => p.id), { before: 'classic', after: 'cinematic', variety: 'varied', beforeVariety: 'varied' })
    };
  }, []);
  const studio = useGalleryStudio(after);
  return card ? (
    <div className="max-w-[30rem]">
      <LayoutChangeChatCard card={card} studio={studio} />
    </div>
  ) : null;
};

/** The Page design sheet over the demo's drawn page 1 (composed pages on; young voices: four big cards). */
const DesignDemo: React.FC<{ kids?: boolean; inArt?: boolean; design?: PageDesign }> = ({ kids, inArt, design }) => {
  const doc = React.useMemo(() => designGalleryDoc({ design: design ?? (kids ? null : { id: 'story_under' }), inArt }), [kids, inArt, design]);
  const base = useGalleryStudio(doc, 'allowance', undefined, DESIGN_DEMO_IMAGES);
  const studio = React.useMemo(() => ({ ...base, caps: { ...base.caps, composedPages: true, ...(kids ? { youngCreator: true as const } : {}) } }), [base, kids]);
  return (
    <Frame className="max-w-[34rem]">
      <PageDesignPicker studio={studio} />
    </Frame>
  );
};

// ── Shape it by hand (LAY-3) ─────────────────────────────────────────────────────────────────────────────────────

/** A wide panel over two, with gutters: the frames of the drawn page and the drawing's cuts (the drawing fills the page). */
const HAND_BOXES = [
  { x: 0.03, y: 0.03, w: 0.94, h: 0.45 },
  { x: 0.03, y: 0.52, w: 0.45, h: 0.45 },
  { x: 0.52, y: 0.52, w: 0.45, h: 0.45 }
];
export type HandDemoState = 'fits' | 'reshaped' | 'order';

/**
 * A one-page comic drawn and shown in its frames (artMode 'panels', its panels' edges confirmed). `reshaped`: the line
 * between the rows moved up, so panels 2 and 3 are taller than they were drawn (each needs a redraw to fit); `order`:
 * panels 2 and 3 swapped places, so the page reads panel 3 first.
 */
export const handLayoutDemoDoc = (state: HandDemoState = 'fits'): ComicDoc => {
  const base = createEmptyDoc('doc_gallery_hand_layout', 'Harbor Lights', 1);
  const frames = HAND_BOXES.map((b) => ({ ...b }));
  if (state === 'reshaped') {
    frames[0] = { ...frames[0], h: 0.3 };
    frames[1] = { ...frames[1], y: 0.37, h: 0.6 };
    frames[2] = { ...frames[2], y: 0.37, h: 0.6 };
  }
  if (state === 'order') [frames[1], frames[2]] = [frames[2], frames[1]];
  const panels = panelsOf(1, 3).map((p, i) => ({ ...p, frame: { box: frames[i] } }));
  const page = {
    id: 'pg_1',
    n: 1,
    summary: 'Page 1.',
    layout: '',
    artMode: 'panels',
    panels,
    render: {
      ...emptyRender(),
      status: 'ready',
      asset: { path: 'gallery/hand-layout-1.png', source: 'generated', at: 1, w: 1000, h: 1500 },
      cuts: { status: 'ok', by: 'user', at: 1, cuts: panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: { ...HAND_BOXES[i] }, conf: 1 })) }
    },
    balloons: []
  } as unknown as Page;
  return { ...base, format: { ...base.format, pageAspect: '2:3', pageCount: 1 }, pages: [page], gate: null };
};

const HandDemo: React.FC<{ state?: HandDemoState; who?: Who; kids?: boolean; panelN?: number | null }> = ({ state = 'fits', who, kids, panelN = 2 }) => {
  const base = useComposedStudio(handLayoutDemoDoc(state), who);
  const studio = React.useMemo(() => (kids ? { ...base, caps: { ...base.caps, youngCreator: true as const } } : base), [base, kids]);
  const [host, setHost] = React.useState<HTMLDivElement | null>(null);
  const [preview, setPreview] = React.useState<ComicDoc | null>(null);
  const doc = studio.doc!;
  const page = doc.pages[0];
  const shown = preview ?? doc;
  const view = layoutModeOf(doc, page, studio.caps);
  const panelId = panelN ? (page.panels.find((p) => p.n === panelN)?.id ?? null) : null;
  return (
    <Frame className="p-0">
      <div className="mx-auto w-full max-w-[16rem] p-3 pb-6">
        <ComicPageView doc={shown} page={shown.pages[0]} alt={`Page ${page.n}`} develop={false} className="isolate overflow-visible">
          {view.on && (
            <LayoutMode
              studio={studio}
              page={page}
              view={view}
              rtl={false}
              presentation="dock"
              barHost={host}
              byok={who === 'own-key'}
              onPreviewDoc={setPreview}
              onLeave={() => undefined}
              initialPanelId={panelId}
            />
          )}
        </ComicPageView>
      </div>
      <div ref={setHost} className="min-w-0" />
    </Frame>
  );
};

const HAT_SHOP: PageDesign = { id: 'hat-shop' };

/** The layout card after the Director's set_page_design: Studio → As in Hat Shop on page 1, with Undo. */
const DesignChangeDemo: React.FC = () => {
  const { after, card } = React.useMemo(() => {
    const was = designGalleryDoc({ design: { id: 'studio' } });
    const now = applyOps(was, designPickOps(was, 'hat-shop'));
    return { after: now, card: layoutChangeCardFor('lc_gallery_design', was, now, [], undefined, designChangeOf(was, now)) };
  }, []);
  const studio = useGalleryStudio(after, 'allowance', undefined, DESIGN_DEMO_IMAGES);
  return card ? (
    <div className="max-w-[30rem]">
      <LayoutChangeChatCard card={card} studio={studio} />
    </div>
  ) : null;
};

// ── The book strip and true thumbs ───────────────────────────────────────────────────────────────────────────────

/** One layout of each kind a thumb has to draw truthfully: slants, a bleed, an inset, a round, an open edge, plain rows. */
const THUMB_DEMO_IDS = ['two-tiers', 'slant-trio', 'blade-cuts', 'impact-then-cuts', 'low-bleed', 'inset-first', 'insets-down', 'round-window', 'open-memory', 'shadow-lone', 'crescendo-four', 'six-landing'];

const ThumbDemo: React.FC = () => {
  const doc = React.useMemo(() => layoutGalleryDoc(), []);
  const entries = COMPOSITIONS.filter((c) => THUMB_DEMO_IDS.includes(c.id));
  return (
    <ul className="m-0 flex max-w-[34rem] list-none flex-wrap gap-3 p-0">
      {entries.map((e) => (
        <li key={e.id} className="w-16 text-center text-[11px] leading-tight text-[var(--ds-muted)]">
          <CompositionThumb {...thumbFor(doc, e)} />
          <span className="mt-1 block">{compositionName(e)}</span>
        </li>
      ))}
    </ul>
  );
};

/** The strip over its own copy of the comic (rhythmDemoDoc); `approval`: pages 3 and 4 wait for an Approve. */
const StripDemo: React.FC<{ options: RhythmDemoOptions; kids?: boolean; approval?: boolean }> = ({ options, kids, approval }) => {
  const doc = React.useMemo(() => rhythmDemoDoc(options), [options]);
  const images = React.useMemo(() => rhythmDemoImages(doc), [doc]);
  const base = useGalleryStudio(doc, 'allowance', undefined, images);
  const studio = React.useMemo(
    () => ({ ...base, caps: { ...base.caps, composedLayouts: true, ...(options.cells ? { composedPages: true } : {}), ...(kids ? { youngCreator: true as const } : {}) } }),
    [base, kids, options.cells]
  );
  const waiting = React.useMemo(() => (approval ? new Set(['pg_3', 'pg_4']) : undefined), [approval]);
  return (
    <Frame className="max-w-[46rem]">
      <RhythmStrip studio={studio} doc={studio.doc!} byok={false} waiting={waiting} />
    </Frame>
  );
};

// ── The page editor's Layout panel ───────────────────────────────────────────────────────────────────────────────

/** The panel as the editor holds it, panel 2 picked: a page not drawn yet, or a drawn one (its own picture in each layout). */
const PanelDemo: React.FC<{ drawn?: boolean; cells?: boolean }> = ({ drawn, cells }) => {
  const doc = React.useMemo(() => rhythmDemoDoc({ ...(drawn ? { drawn: [1, 2] } : {}), ...(cells ? { cells: true } : {}) }), [drawn, cells]);
  const images = React.useMemo(() => rhythmDemoImages(doc), [doc]);
  const base = useGalleryStudio(doc, 'allowance', undefined, images);
  const studio = React.useMemo(() => ({ ...base, caps: { ...base.caps, composedLayouts: true, ...(cells ? { composedPages: true } : {}) } }), [base, cells]);
  const [panelId, setPanelId] = React.useState<string | undefined>(() => doc.pages.find((p) => p.id === 'pg_2')?.panels[1]?.id);
  return (
    <Frame className="max-h-[36rem] max-w-[24rem] overflow-y-auto">
      <LayoutPanel studio={studio} pageId="pg_2" byok={false} {...(panelId ? { panelId } : {})} onPanelId={setPanelId} />
    </Frame>
  );
};

const STRIP_ROWS: RhythmDemoOptions = { drawn: [1, 2], chosen: [7] };
const STRIP_CELLS: RhythmDemoOptions = { cells: true };
const STRIP_PLANNING: RhythmDemoOptions = { arrived: 5 };
const STRIP_DRAWN: RhythmDemoOptions = { drawn: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };

const OlderDemo: React.FC = () => {
  const base = useGalleryStudio(React.useMemo(() => rhythmDemoDoc({ older: true, drawn: [1, 2] }), []));
  const studio = React.useMemo(() => ({ ...base, caps: { ...base.caps, composedLayouts: true } }), [base]);
  return (
    <Frame>
      <BookLayoutRow studio={studio} doc={studio.doc!} />
    </Frame>
  );
};

export function LayoutGallery() {
  return (
    <div className="grid min-w-0 gap-5" data-testid="layout-gallery">
      <Demo title="A layout's small picture draws what the page will look like: slants, rounds, a picture that runs off the page, an inset in its ring of paper, an open edge.">
        <ThumbDemo />
      </Demo>
      <Demo title="The book, page by page: each page's layout and moment. Two pages are drawn and page 7 is the person's pick. Tap a page for its layouts; Re-pace the book shows what would change first.">
        <StripDemo options={STRIP_ROWS} />
      </Demo>
      <Demo title="The same book where pages are drawn into their layouts.">
        <StripDemo options={STRIP_CELLS} />
      </Demo>
      <Demo title="While the Director is still planning: five pages in, seven to come.">
        <StripDemo options={STRIP_PLANNING} />
      </Demo>
      <Demo title="Every page drawn: their layouts stay, so there is nothing to re-pace.">
        <StripDemo options={STRIP_DRAWN} />
      </Demo>
      <Demo title="Pages 3 and 4 in an open approval: their layouts wait with it.">
        <StripDemo options={STRIP_CELLS} approval />
      </Demo>
      <Demo title="For kids: plain words, no beats.">
        <StripDemo options={STRIP_ROWS} kids />
      </Demo>
      <Demo title="A comic planned before page families: Design these pages says how many pages change and which stay.">
        <OlderDemo />
      </Demo>
      <Demo title="The Layout sheet on an undrawn page: the Director's pick first, each layout's reason and fit, and a card that would repeat page 1.">
        <PickerDemo doc={layoutGalleryDoc()} />
      </Demo>
      <Demo title="A drawn page on the allowance: the layout previews, and Redraw says its share of the usage.">
        <PickerDemo doc={drawnDoc()} />
      </Demo>
      <Demo title="A drawn page on an own key: Redraw in dollars.">
        <PickerDemo doc={drawnDoc()} who="own-key" />
      </Demo>
      <Demo title="For kids: three big cards and Try another.">
        <PickerDemo doc={layoutGalleryDoc()} kids />
      </Demo>
      <Demo title="The page family for the whole book: what changes and what stays, before Use.">
        <FamilyDemo />
      </Demo>
      <Demo title="The layout card in chat: each page before and after, and Undo.">
        <CardDemo />
      </Demo>
      <Demo title="Drawn to the layout: a page drawing into its cells, each one sweeping while it draws.">
        <SweepDemo />
      </Demo>
      <Demo title="A panel came out cropped tight: Reframe opens it in the editor, free.">
        <NoticeDemo pageId="pg_2" />
      </Demo>
      <Demo title="The drawing didn't follow its layout, on the allowance: keep it as drawn (free) or redraw to the layout for a share of the usage.">
        <NoticeDemo pageId="pg_3" />
      </Demo>
      <Demo title="The same on an own key: the redraw in dollars.">
        <NoticeDemo pageId="pg_3" who="own-key" />
      </Demo>
      <Demo title="Page design: every card is page 1 in that design (paper, margins, page numbers, words under the art). Fine-tune changes the design on the pages; free, with Undo.">
        <DesignDemo />
      </Demo>
      <Demo title="Page design for young voices: four big cards, Picture book first, no fine-tune rows.">
        <DesignDemo kids />
      </Demo>
      <Demo title="Words lettered into the pictures stay there: the designs dress the paper and margins, and there is no Words row.">
        <DesignDemo inArt />
      </Demo>
      <Demo title="From the Library: the nine Studio Originals' own pages, each card As in its title. Hat Shop's design is on the pages, so Use its layouts too gives the book Hat Shop's page family; free, with Undo.">
        <DesignDemo design={HAT_SHOP} />
      </Demo>
      <Demo title="The layout card after the Director's set_page_design: page 1 before and after on its paper, and Undo.">
        <DesignChangeDemo />
        </Demo>
      <Demo title="Shape it by hand: Layout mode on a drawn page. Drag a line between pictures or a corner; the page re-crops its drawing, free, with Undo.">
        <HandDemo />
      </Demo>
      <Demo title="A panel made taller than it was drawn, on the allowance: it needs a redraw to fit, and Redraw panel 2 to fit says its share of the usage.">
        <HandDemo state="reshaped" />
      </Demo>
      <Demo title="The same on an own key: the redraw in dollars.">
        <HandDemo state="reshaped" who="own-key" />
      </Demo>
      <Demo title="For kids: big round handles, Bigger · Split · Join, and plain words.">
        <HandDemo kids />
      </Demo>
      <Demo title="Panels that now read out of order: a soft note and a free Renumber.">
        <HandDemo state="order" panelN={null} />
      </Demo>
      <Demo title="The page editor's Layout panel: panel 2 picked, its size, camera, place and shape, then every layout this page can take. A tap changes the page, free, with Undo.">
        <PanelDemo cells />
      </Demo>
      <Demo title="The same on a drawn page: each layout shows the page's own pictures, and a change says what the redraw costs before anything moves.">
        <PanelDemo drawn />
      </Demo>
    </div>
  );
}

export default LayoutGallery;
