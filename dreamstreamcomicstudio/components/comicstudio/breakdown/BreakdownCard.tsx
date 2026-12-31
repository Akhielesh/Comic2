// Your book: the whole comic in the chat, as pictures (contract §13.3; softwarefirst.md §2.6; decisions-final #3).
// Owner: P1-BOOKMODEL.
//
//   ┌ Your book ──────────────────────────────────── [Pages | Cost] ┐
//   │ 3 pages · 9 panels · all drawn                                │
//   │ [cover] [p1] [p2] [p3]   the strip: every page, ←/→ to move   │
//   │ ┌─────────┐  Page 2 · what happens on it                      │
//   │ │ page 2, │  1  The door slides open.  Wide shot · Mina       │
//   │ │  large  │  2  She holds out the ticket.  Close-up · Mina    │
//   │ └─────────┘  [Edit] [Ask AI to change…]                       │
//   │ [Read it]                                                     │
//   └───────────────────────────────────────────────────────────────┘
//
// A drawn page or cover is always shown as its picture; the plan's boxes stand in only for a page that is not drawn
// yet. A tile says its status only when there is something to know (not drawn, drawing, out of date, failed, held
// back), and its price only in the Cost view: the total is in the header line and on the button that spends it. The
// chosen page is shown large beside its panels in words. In a narrow column the page comes first and its panels are
// one tap away. The two views are Pages and Cost; the stored and posted values 'plan' and 'status' both mean Pages.
//
// LIVE like every card: it re-reads `studio.doc`; the payload only scopes it (pageIds, cover,
// view, gateId). Legacy `{type:'plan'}` payloads render through the same component with defaults,
// so old conversations upgrade visually without a migration.
//
// Money is honest: quotes come from shared/comic/plan.ts (the server gate's own targeting and
// registry estimate), spent amounts from the doc's ledger. A drawn, current page is never quoted
// as "to draw". Inside a gate (`gateId`) every spend button is hidden — the gate owns approval.
// Every amount is printed for THIS user (conversation/cost.ts useCostFormat): governed users read a
// share of their usage ("≈2% of your usage") and never a dollar figure — also before their usage
// status has loaded; admins and comics on the user's own key read dollars.
// Easy shows the pages and ONE primary action (what a page costs to redraw is one tap away); Pro adds the view
// switcher, the per-page price, word counts and QC.
// The Cost view is ../insights/CostInsights (models.md §4.1: the cost card, its Overview · Pages · Models ·
// Trends tabs — inline for Pro, "More details" for Easy — and the lock line).
//
// Plan fit (plan §4.1, §6; decision PD-1). A planned panel whose words are tight or too full is marked on its page
// (amber ring, red diamond) and its row says it in words ("Tight: 30 of 32 words"); Pro also reads the ones that fit
// on a page still to be drawn. A page "Render all"
// would draw with a panel too full for its words is HELD BACK: its tile is outlined in red, it is left out of the
// quote and of the run (the server's gate does the same, jobs.ts planCheckGate), and its detail row lists the free
// fixes first — "Use the layout that fits" (shared ops.layoutFixOps: the blueprint plus panel sizes that agree with
// it, never a bare page.layout patch; offered only when it really fits once applied), the page editor, split or
// shorten with the director — then "Draw anyway". Outside a gate, Draw anyway adds the page to this card's
// `drawOverfull` and re-quotes; the primary action then sends `render_pages { drawOverfull }`. A gate owns its own
// approval: the server stores it bound to the pages it draws (jobs.ts bindSpendAction: held-back pages left out, no
// drawOverfull, no quote) and posts its breakdown scoped to those pages, so a held-back page is never inside it. The
// held-back notice posted beside the gate carries "Draw page N anyway (with the rest)", which extends that run.

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { openHandmadeBench } from '../handmade/openBench';
import { StoryMap } from './StoryMap';
import {
  BookOpen,
  ChevronDown,
  Coins,
  LayoutTemplate,
  Pencil,
  PanelsTopLeft,
  RectangleHorizontal,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TriangleAlert
} from 'lucide-react';
import {
  findCharacter,
  type Card,
  type Character,
  type ComicDoc,
  type Page,
  type ShotType
} from '../../../shared/comic/doc';
import {
  LOW_QC_SCORE,
  coverNeedsDraw,
  quoteRenderPages,
  summarizeBook,
  unitPrice,
  type BookSummary,
  type PanelSummary,
  type PageSummary
} from '../../../shared/comic/plan';
import type { DocOp, StudioAction } from '../../../shared/comic/ops';
import { planUsd } from '../../../shared/comic/priceBook';
import { boardTray, changedPagesLabel, changedPagesOffer } from '../../../shared/comic/direct/tray';
import { everyPageHasPicture } from '../../../shared/comic/direct/pictured';
import { SEE_WHAT_CHANGED } from '../../../shared/comic/chipPolicy';
import { bookHold } from '../board/bookHold';
import { layoutFitFix } from '../../../shared/comic/layoutFit';
import { needMeter } from '../../../shared/comic/density';
import { letteringAspect } from '../../../shared/comic/lettering/layout';
import { panelWords, textUnitFor, unitCount, type TextUnit } from '../../../shared/comic/panelRules';
import { aspectMismatch, bookHasCover, continuityHint } from '../../../shared/comic/book';
import { canServeToOwner, effectiveRating } from '../../../shared/comic/safety';
import { ACCENT_SOFT_BG, FOCUS_RING, FOCUS_RING_FLUSH, PRESS, RADIUS_CONTROL, RADIUS_PILL, TONE_CHIP, TONE_FILL, TONE_SURFACE, TONE_TEXT, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { byokFromDoc, cssAspect, drawWhat, plural } from '../board/boardModel';
import { edgeFadeMask, useEdgeClip } from '../board/ui';
import { composeInStudio } from '../conversation/composerBus';
import { CardShell, ChipBadge, ChipButton, GhostButton, PrimaryButton, Segmented, cx } from '../conversation/ui';
import { useAction } from '../conversation/cards/useAction';
import { storyboardOffered } from '../confidence/storyboardModel';
import { noticePrice } from '../conversation/cards/NoticeCard';
import { useCostFormat, type CostFormat } from '../conversation/cost';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { useStudioPrices } from '../usage/useStudioPrices';
import { amountInSentence, compactUsageShare } from '../../../services/costDisplay';
import { unsignableOf } from '../conversation/cards/renderTile';
import type { CardProps } from '../extensions';
import { PageArt, pageSources } from './PageArt';
import { bookTint } from './bookTint';
import { FIT_DOT_COLOR, PageWireframe, fitDotOf, wireframeFramesOf, type FitDot } from './PageWireframe';
import { layoutCaptionOf } from '../../../shared/comic/composition/change';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { CostInsights } from '../insights/CostInsights';

export type BreakdownCardData = Extract<Card, { type: 'breakdown' }>;
/** The pre-v5 plan card payload; rendered by this component with defaults. */
export type LegacyPlanCardData = Extract<Card, { type: 'plan' }>;

export type BreakdownCardProps = CardProps<BreakdownCardData | LegacyPlanCardData> & { compact?: boolean };

export type BreakdownView = 'plan' | 'status' | 'cost';

/** localStorage key (contract §13.5): { [cardId]: view }, capped. */
export const BREAKDOWN_VIEW_KEY = 'comicstudio.breakdown.view';
const MAX_STORED_VIEWS = 60;
/** The strip's pages: big enough to know a page by its picture, small enough that the chosen one is the large one. */
const TILE_W = 108;
const TILE_W_COMPACT = 84;

const VIEWS: BreakdownView[] = ['plan', 'status', 'cost'];
const isView = (v: unknown): v is BreakdownView => typeof v === 'string' && (VIEWS as string[]).includes(v);

export const readStoredView = (cardId: string): BreakdownView | undefined => {
  try {
    const raw = window.localStorage.getItem(BREAKDOWN_VIEW_KEY);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as unknown;
    const v = map && typeof map === 'object' ? (map as Record<string, unknown>)[cardId] : undefined;
    return isView(v) ? v : undefined;
  } catch {
    return undefined;
  }
};

export const storeView = (cardId: string, view: BreakdownView): void => {
  try {
    const raw = window.localStorage.getItem(BREAKDOWN_VIEW_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    const map: Record<string, BreakdownView> = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (k !== cardId && isView(v)) map[k] = v;
    }
    const keys = Object.keys(map);
    for (const k of keys.slice(0, Math.max(0, keys.length - (MAX_STORED_VIEWS - 1)))) delete map[k];
    map[cardId] = view;
    window.localStorage.setItem(BREAKDOWN_VIEW_KEY, JSON.stringify(map));
  } catch {
    /* private mode / quota: the view just isn't remembered */
  }
};

const prefersReducedMotion = (): boolean => {
  try {
    return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

interface CardSpec { pageIds?: string[]; cover?: boolean; view?: BreakdownView; gateId?: string }
const specOf = (card: BreakdownCardData | LegacyPlanCardData): CardSpec =>
  card.type === 'breakdown'
    ? {
        pageIds: Array.isArray(card.pageIds) ? card.pageIds.filter((id): id is string => typeof id === 'string') : undefined,
        cover: typeof card.cover === 'boolean' ? card.cover : undefined,
        view: isView(card.view) ? card.view : undefined,
        gateId: typeof card.gateId === 'string' && card.gateId ? card.gateId : undefined
      }
    : {};

type Status = PageSummary['status'];
const STATUS_LABEL: Record<Status, string> = {
  planned: 'Not drawn',
  queued: 'Queued',
  rendering: 'Drawing',
  ready: 'Drawn',
  stale: 'Changed',
  failed: 'Failed',
  custom: 'Your art'
};
const STATUS_DOT: Record<Status, string> = {
  planned: 'bg-[var(--ds-hairline)]',
  queued: 'bg-[var(--ds-muted)]',
  rendering: 'bg-[var(--ds-accent)] motion-safe:animate-pulse',
  ready: TONE_FILL.success,
  stale: TONE_FILL.warning,
  failed: TONE_FILL.danger,
  custom: TONE_FILL.success
};

const StatusPill: React.FC<{ status: Status; className?: string }> = ({ status, className }) => (
  <span className={cx('inline-flex min-w-0 items-center gap-1 text-[11px] text-[var(--ds-muted)]', className)}>
    <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[status])} aria-hidden />
    <span className="truncate">{STATUS_LABEL[status]}</span>
  </span>
);

/** A held-back page's status word (the hue always comes with the word). */
const HeldPill: React.FC<{ className?: string }> = ({ className }) => (
  <span className={cx('inline-flex min-w-0 items-center gap-1 text-[11px] font-medium', TONE_TEXT.danger, className)}>
    <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', TONE_FILL.danger)} aria-hidden />
    <span className="truncate">Held back</span>
  </span>
);

const isDrawnStatus = (s: Status) => s === 'ready' || s === 'custom';
const isBusyStatus = (s: Status) => s === 'queued' || s === 'rendering';

/** A quiet text control inside a sentence or a row: a real 44 px target on touch. */
const TEXT_BTN = cx('inline-flex items-center gap-1 rounded text-[12px] font-medium text-[var(--ds-muted)] hover:text-[var(--ds-ink)] coarse:min-h-11 coarse:px-1', TRANSITION, FOCUS_RING);

// ── Plan fit (plan §4.1, §6) ─────────────────────────────────────────────────

/**
 * A paid amount in THIS user's terms: a share of the usage for governed users (never dollars), dollars "on your
 * key" for comics drawn on the user's own key, plain dollars for admins. One implementation, shared with the
 * notice fix chips (NoticeCard.noticePrice).
 */
export const paidAmount: (cost: CostFormat, usd: number, byok: boolean) => string = noticePrice;

/** "Fits (18 of 32 words)" · "Tight (30 of 32 words)" · "Too full (29 words, fits about 11)". */
export const fitWords = (dot: FitDot, words: number, budget: number, unit: Pick<TextUnit, 'noun'>): string => {
  const u = unit as TextUnit;
  if (dot === 'overfull') return `Too full (${unitCount(words, u)}, fits about ${budget})`;
  if (dot === 'tight') return `Tight (${words} of ${unitCount(budget, u)})`;
  return `Fits (${words} of ${unitCount(budget, u)})`;
};

/** The free "Use the layout that fits" fix for a held-back page (shared/comic/layoutFit.ts: the Pages header offers it too). */
export { layoutFitFix };

/**
 * Pages a gate's run draws whatever their fit: every page it names (the server stores a gate bound to the pages it
 * draws, held-back pages left out — jobs.ts bindSpendAction — and an explicit draw is never held back), every page
 * for a forced redraw, or — a gate stored before gates were bound — its drawOverfull.
 */
const gateDrawsAnyway = (doc: ComicDoc, gateId: string): string[] => {
  const action = doc.gate && doc.gate.id === gateId ? doc.gate.action : null;
  if (!action || action.type !== 'render_pages') return [];
  if (Array.isArray(action.pageIds) && action.pageIds.length) return action.pageIds.filter((id): id is string => typeof id === 'string');
  if (action.force) return doc.pages.map((p) => p.id);
  return Array.isArray(action.drawOverfull) ? action.drawOverfull.filter((id): id is string => typeof id === 'string') : [];
};

/** "6", "3 and 6", "2, 3 and 6". */
const listNumbers = (ns: number[]): string => (ns.length <= 1 ? ns.join('') : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`);

/** Panels (1-based) of a summary that are too full for their words. */
const overfullPanels = (s: Pick<PageSummary, 'panels'>): number[] => s.panels.filter((p) => p.fitState === 'overfull').map((p) => p.n);
/** Panels (1-based) of a summary whose words are tight (allowed, amber). */
const tightPanels = (s: Pick<PageSummary, 'panels'>): number[] => s.panels.filter((p) => p.fitState === 'tight').map((p) => p.n);

/** What the selected page's detail row can do about its plan fit (computed by the card, which owns the run). */
interface PageFitActions {
  /** Left out of this card's run and quote: overfull and not drawn anyway. */
  heldBack: boolean;
  /** Outside a gate: the user chose "Draw anyway" for this overfull page (it is in the run and the quote). */
  anyway: boolean;
  /** The free "Use the layout that fits" ops, when they really fit (layoutFitFix). */
  layoutFix: DocOp[] | null;
  fixPending: boolean;
  onLayoutFix?(): void;
  /** Outside a gate: what adding this page to the run adds to its quote. */
  anywayUsd?: number;
  onAnyway?(on: boolean): void;
}

/** The pure part of PageFitActions for one page (memoized by the card: plan checks and quotes, no handlers). */
interface PageFitCalc {
  pageId: string;
  heldBack: boolean;
  anyway: boolean;
  layoutFix: DocOp[] | null;
  anywayUsd?: number;
}

/**
 * A share for a narrow cell: "≈2%" / "<0.1%" for governed users (the panel says "of your usage"
 * once), the dollar string otherwise. Undefined when a governed user's share isn't known yet — a
 * narrow cell then shows nothing rather than a vague phrase (and never dollars).
 */
export const shortCost = (cost: CostFormat, usd: number, kind: 'spent' | 'quote'): string | undefined => {
  if (!cost.governed) return kind === 'quote' ? cost.badge(usd) : cost.exact(usd);
  return compactUsageShare(cost.exact(usd));
};

/** Spent (drawn) or to-draw cost of a tile, printed for this user; undefined when there is no real number. */
const tileCost = (
  s: { status: Status; spentUsd?: number; costUsd?: number; quoteUsd?: number },
  cost: CostFormat
): { text?: string; spoken: string } | undefined => {
  const spent = s.spentUsd ?? s.costUsd;
  if (isDrawnStatus(s.status) && typeof spent === 'number' && spent > 0) {
    return { text: shortCost(cost, spent, 'spent'), spoken: `${amountInSentence(cost.governed ? cost.spoken(spent) : cost.exact(spent))} spent` };
  }
  if (typeof s.quoteUsd === 'number' && s.quoteUsd > 0) return { text: shortCost(cost, s.quoteUsd, 'quote'), spoken: `${amountInSentence(cost.spoken(s.quoteUsd))} to draw` };
  return undefined;
};

/** Each shot in words anyone can picture. */
export const SHOT_WORDS: Record<ShotType, string> = {
  establishing: 'The whole place, from far off',
  wide: 'From a distance',
  full: 'Head to toe',
  medium: 'From the waist up',
  close_up: 'Close up',
  extreme_close_up: 'Very close, one detail',
  over_shoulder: 'Over a shoulder',
  insert: 'A detail on its own',
  pov: 'Through their eyes'
};

/** What a screen reader hears after the tile's visible label: ", about $0.07 to draw, not drawn, 2 panels". */
const tileSpoken = (t: { status: Status; summary?: PageSummary; cost?: { spoken: string }; extra: string[] }): string =>
  `, ${[t.cost?.spoken, STATUS_LABEL[t.status].toLowerCase(), t.summary ? plural(t.summary.panels.length, 'panel') : '', ...t.extra].filter(Boolean).join(', ')}`;

// ── Tiles ────────────────────────────────────────────────────────────────────

interface Tile {
  key: string; // 'cover' | page id
  kind: 'cover' | 'page';
  label: string;
  status: Status;
  page?: Page;
  summary?: PageSummary;
  /** Extra words for screen readers after the visible ones (panel count, flags, the page's layout and why). */
  extra: string[];
  /** The page's layout and why (composed books): "Big reveal: one big picture, two small reactions, for the reveal". */
  layout?: string;
  cost?: { text?: string; spoken: string };
  flag?: string;
  /** This picture's wash in the book's colours, while it loads or waits to be drawn. */
  tint?: string;
  /** Overfull and left out of "Render all" and its quote until fixed or drawn anyway (PD-1). */
  heldBack?: boolean;
}

/** Held by the safety check, or above the book's rating: never an image. */
const isHeldTile = (tile: Tile, book: BookSummary): 'blocked' | 'over_rating' | undefined => {
  const s = tile.kind === 'cover' ? book.cover.safety : tile.summary?.safety;
  return s === 'blocked' || s === 'over_rating' ? s : undefined;
};

/** A cover that is not drawn yet: its title, set where the art will be. */
const CoverFace: React.FC<{ title: string; large?: boolean }> = ({ title, large }) => (
  <span className="flex h-full w-full items-end p-[9%]" aria-hidden>
    <span className={cx('line-clamp-4 min-w-0 font-semibold leading-tight tracking-tight text-[var(--ds-ink)] [overflow-wrap:anywhere]', large ? 'text-[24px]' : 'text-[12px]')}>{title || 'Untitled'}</span>
  </span>
);

/** The picture of a page or the cover: its art when drawn, else what is planned for it. Used small in the strip and large beside the panels. */
const PagePicture: React.FC<{
  tile: Tile;
  doc: ComicDoc;
  book: BookSummary;
  studio: BreakdownCardProps['studio'];
  large?: boolean;
  /** The panel being read about (large only). */
  spot?: number | null;
}> = ({ tile, doc, book, studio, large, spot }) => {
  const asset = tile.kind === 'cover' ? doc.cover.render.asset : tile.page?.render.asset;
  const held = isHeldTile(tile, book);
  // Phones say a smaller size than they show, so a chat on a phone never pulls the 1080 px file.
  const sizes = large ? '(max-width: 640px) 180px, 400px' : `${TILE_W}px`;
  const sources = held ? { heavy: false } : pageSources(studio.urlFor, asset, sizes, { large, isUnsignable: unsignableOf(studio) });
  const title = book.cover.title;
  // The drawn page's own measured panels: the only boxes that may be laid over its art.
  const measured = tile.page?.render.qc?.boxesFrom !== 'estimate' && tile.page?.render.qc?.panelBoxes?.length === tile.summary?.panels.length;
  const spotBox = large && spot && sources.url && measured ? tile.summary?.panels.find((p) => p.n === spot)?.box : undefined;
  return (
    <PageArt
      sources={sources}
      asset={asset}
      aspect={cssAspect(doc.format.pageAspect)}
      tint={tile.tint}
      data-held-back={tile.heldBack && !large ? 'true' : undefined}
      className={cx(
        large ? RADIUS_CONTROL : RADIUS_PILL,
        'border',
        tile.heldBack ? 'border-[var(--ds-danger)] ring-1 ring-[var(--ds-danger)]' : 'border-[var(--ds-hairline)]'
      )}
      fallback={
        held || (asset?.path && canServeToOwner(asset)) ? (
          // Drawn: its art is on the way (the wash alone) or can't be fetched. Never the plan's boxes.
          <span className="grid h-full w-full place-items-center p-2 text-center text-[11px] leading-snug text-[var(--ds-muted)]" aria-hidden>
            {!held && (sources.url || sources.unavailable) ? 'Preview unavailable' : null}
          </span>
        ) : tile.kind === 'cover' ? (
          <CoverFace title={title} large={large} />
        ) : (
          <PageWireframe
            panels={tile.summary?.panels ?? []}
            aspect={doc.format.pageAspect}
            scale={large ? 'page' : 'tile'}
            activePanel={large && spot ? spot : undefined}
            frames={tile.page ? wireframeFramesOf(tile.page) : undefined}
            caption={tile.layout}
          />
        )
      }
    >
      {spotBox && (
        <span
          aria-hidden
          className={cx('pointer-events-none absolute border-2 border-[var(--ds-accent)] ring-2 ring-[var(--ds-raised)]', TRANSITION)}
          style={{ left: `${spotBox.x * 100}%`, top: `${spotBox.y * 100}%`, width: `${spotBox.w * 100}%`, height: `${spotBox.h * 100}%` }}
        />
      )}
      {held ? (
        <OnPicture icon={<ShieldAlert className="h-3 w-3 shrink-0" aria-hidden />}>{held === 'blocked' ? 'Held for review' : 'Above rating'}</OnPicture>
      ) : isBusyStatus(tile.status) ? (
        <OnPicture>{tile.status === 'queued' ? 'Queued' : 'Drawing…'}</OnPicture>
      ) : null}
      {tile.flag && !large && (
        <span className={cx('absolute left-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--ds-surface)]', TONE_FILL.warning)} title={tile.flag} aria-hidden />
      )}
    </PageArt>
  );
};

/** A short label on the picture itself. */
const OnPicture: React.FC<{ children: React.ReactNode; icon?: React.ReactNode }> = ({ children, icon }) => (
  <span aria-hidden className={cx('absolute inset-x-1 bottom-1 flex min-w-0 items-center justify-center gap-1 bg-[var(--ds-surface-strong)] px-1 py-0.5 text-[10.5px] font-medium text-[var(--ds-ink)]', RADIUS_PILL)}>
    {icon}
    <span className="min-w-0 truncate">{children}</span>
  </span>
);

// ── The card ─────────────────────────────────────────────────────────────────

export const BreakdownCard: React.FC<BreakdownCardProps> = ({ card, studio, compact }) => {
  const doc = studio.doc;
  const spec = useMemo(() => specOf(card), [card]);
  const pro = studio.mode === 'pro';
  const inGate = !!spec.gateId;
  const byok = typeof (studio as { byok?: unknown }).byok === 'boolean' ? !!(studio as { byok?: boolean }).byok : doc ? byokFromDoc(doc) : false;
  const { run, isPending, anyPending } = useAction(studio.act);
  // Prices in the viewer's terms (governed users never see dollars, even before their status loads).
  const cost = useCostFormat({ byok, caps: studio.caps });
  // The person's PriceBook (the studio's price sheet): every price on this card is the one its approval names.
  const prices = useStudioPrices(studio);
  const priced = useMemo(() => (prices ? { prices } : {}), [prices]);

  const [wholeBook, setWholeBook] = useState(false);
  const pageKey = doc ? doc.pages.map((p) => `${p.id}:${p.n}`).join(',') : '';
  const scope = useMemo(() => {
    if (!doc || wholeBook || !spec.pageIds?.length) return { ids: undefined as string[] | undefined, gone: false };
    const ids = spec.pageIds.filter((id) => doc.pages.some((p) => p.id === id));
    return ids.length ? { ids, gone: false } : { ids: undefined, gone: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, wholeBook, spec.pageIds]);

  // "Draw anyway" (plan §4.1, PD-1): overfull pages this card will draw although they are too full. Outside a gate
  // it is the user's choice here (sent as render_pages.drawOverfull with the primary action); inside a gate it is
  // what that gate's run already draws regardless of fit (its drawOverfull, or the pages an explicit draw names).
  const [chosenAnyway, setChosenAnyway] = useState<string[]>([]);
  const gateAnywayKey = doc && spec.gateId ? gateDrawsAnyway(doc, spec.gateId).join(',') : '';
  const drawAnyway = useMemo(() => {
    if (!doc) return [] as string[];
    const ids = spec.gateId ? gateAnywayKey.split(',').filter(Boolean) : chosenAnyway;
    return ids.filter((id) => doc.pages.some((p) => p.id === id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, spec.gateId, gateAnywayKey, chosenAnyway]);
  const setAnyway = useCallback((pageId: string, on: boolean) => {
    setChosenAnyway((prev) => (on ? (prev.includes(pageId) ? prev : [...prev, pageId]) : prev.filter((id) => id !== pageId)));
  }, []);

  const rating = doc ? effectiveRating(doc).rating : 'PG-13';
  const book = useMemo(
    () => (doc ? summarizeBook(doc, { pageIds: scope.ids, byok, rating, drawOverfull: drawAnyway, ...priced }) : null),
    [doc, scope.ids, byok, rating, drawAnyway, priced]
  );
  const tier = doc?.settings.quality ?? 'standard';
  const override = doc?.settings.imageModelOverride;
  // One need meter per doc for every hold-back quote below (built exactly as plan.ts builds its own), so a line is
  // measured once per doc, not once per quote.
  const meter = useMemo(() => (doc ? needMeter(doc, { aspect: letteringAspect(doc, null) }) : undefined), [doc]);
  // The quote leaves held-back pages out, exactly like the server's "Render all" gate (and, for a subset, the
  // explicit page list the primary action sends is this quote's pageIds — held-back pages are not in it).
  const quote = useMemo(
    () => (doc ? quoteRenderPages(doc, { pageIds: scope.ids, byok, tier, modelOverride: override, holdBack: { drawOverfull: drawAnyway, meter }, ...priced }) : null),
    [doc, scope.ids, byok, tier, override, drawAnyway, meter, priced]
  );

  const [view, setViewState] = useState<BreakdownView>(() => readStoredView(card.id) ?? spec.view ?? 'plan');
  const setView = useCallback(
    (v: BreakdownView) => {
      setViewState(v);
      storeView(card.id, v);
    },
    [card.id]
  );
  const showCover = !scope.ids && !!doc && bookHasCover(doc) && (spec.cover ?? (doc.pages.length > 1 || doc.cover.render.status !== 'none'));

  // Kids read the plain layout names and reasons (the Layout sheet's and the plan card's words).
  const kidsLayouts = doc ? layoutAudienceOf(doc, studio.caps) : false;
  // A page carries its own price only in the Cost view; elsewhere the total says it once.
  const showCosts = view === 'cost';
  const tiles: Tile[] = useMemo(() => {
    if (!doc || !book) return [];
    const out: Tile[] = [];
    if (showCover) {
      const c = book.cover;
      const rc = doc.cover.render.costUsd;
      const tc = showCosts ? tileCost({ status: c.status, spentUsd: c.spentUsd, costUsd: typeof rc === 'number' ? rc : undefined, quoteUsd: c.quoteUsd }, cost) : undefined;
      const held = c.safety === 'blocked' ? 'held for review' : c.safety === 'over_rating' ? 'above rating' : '';
      out.push({
        key: 'cover',
        kind: 'cover',
        label: 'Cover',
        status: c.status,
        cost: tc,
        tint: bookTint(doc, 0),
        extra: [held].filter(Boolean)
      });
    }
    for (const s of book.pages) {
      const page = doc.pages.find((p) => p.id === s.id);
      if (!page) continue;
      const heldBack = !!s.planFit?.heldBack;
      // A held-back page is not in the price: its tile shows no "to draw" amount.
      const tc = heldBack || !showCosts ? undefined : tileCost(s, cost);
      const flags: string[] = [];
      if (s.aspectOk === false) flags.push(`Not ${doc.format.pageAspect}`);
      if (typeof s.qcScore === 'number' && s.qcScore < LOW_QC_SCORE) flags.push('Quality check flagged it');
      const held = s.safety === 'blocked' ? 'held for review' : s.safety === 'over_rating' ? 'above rating' : '';
      const over = overfullPanels(s);
      const tight = tightPanels(s);
      // The fit in words for screen readers (the dots' hue and shape are not enough): "panel 6 too full, panel 3 tight".
      const fit = [
        over.length ? `${heldBack ? 'held back: ' : ''}${over.length === 1 ? 'panel' : 'panels'} ${listNumbers(over)} too full` : '',
        tight.length ? `${tight.length === 1 ? 'panel' : 'panels'} ${listNumbers(tight)} tight` : ''
      ]
        .filter(Boolean)
        .join(', ');
      const layout = layoutCaptionOf(doc, page, kidsLayouts) ?? undefined;
      out.push({
        key: s.id,
        kind: 'page',
        label: `Page ${s.n}`,
        status: s.status,
        page,
        summary: s,
        cost: tc,
        tint: bookTint(doc, s.n),
        flag: flags.length ? flags.join(' · ') : undefined,
        extra: [held, fit, ...flags, layout ? `layout: ${layout}` : ''].filter(Boolean),
        ...(layout ? { layout } : {}),
        ...(heldBack ? { heldBack: true } : {})
      });
    }
    return out;
  }, [doc, book, showCover, showCosts, cost, kidsLayouts]);

  // A held-back page opens first: its free fixes are the next thing to do (else the first page, as before).
  const firstPageKey = tiles.find((t) => t.heldBack)?.key ?? tiles.find((t) => t.kind === 'page')?.key ?? tiles[0]?.key ?? '';
  const [selectedKey, setSelectedKey] = useState<string>('');
  const selected = tiles.find((t) => t.key === selectedKey) ?? tiles.find((t) => t.key === firstPageKey);

  // ── Plan fit of the selected page (plan §4.1, §4.4, PD-1): the free layout fix and the "Draw anyway" quotes ──
  // Pure plan checks over the book (applyOps + checkPagePlan for the layout fix, one or two hold-back quotes), so
  // computed once per doc / selection / choice — not on every render (a pending spinner, a usage update, a hover).
  const selectedPageId = selected?.kind === 'page' ? selected.page?.id : undefined;
  const selectedSummary = selected?.kind === 'page' ? selected.summary : undefined;
  const fitCalc = useMemo((): PageFitCalc | null => {
    if (!doc || !quote || !selectedPageId || !selectedSummary) return null;
    const page = doc.pages.find((p) => p.id === selectedPageId);
    if (!page) return null;
    const s = selectedSummary;
    const heldBack = !!s.planFit?.heldBack;
    const anyway = !inGate && chosenAnyway.includes(page.id) && overfullPanels(s).length > 0 && quote.pageIds.includes(page.id);
    const out: PageFitCalc = { pageId: page.id, heldBack, anyway, layoutFix: heldBack ? layoutFitFix(doc, page, s.planFit?.layoutFix) : null };
    if (!inGate && heldBack) {
      // What the run costs more with this page in it (the same hold-back quote the primary action uses).
      const withIt = quoteRenderPages(doc, { pageIds: scope.ids, byok, tier, modelOverride: override, holdBack: { drawOverfull: [...drawAnyway, page.id], meter }, ...priced });
      out.anywayUsd = Math.max(0, Math.round((withIt.usd - quote.usd) * 10000) / 10000);
    }
    return out;
  }, [doc, quote, selectedPageId, selectedSummary, inGate, chosenAnyway, drawAnyway, scope.ids, byok, tier, override, meter]);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(pro && !compact);
  useEffect(() => {
    setDetailsOpen(pro && !compact);
  }, [pro, compact]);

  const stripRef = useRef<HTMLUListElement>(null);
  const { clip: stripClip, measure: measureStrip } = useEdgeClip(stripRef, [tiles.length, compact]);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusKey = useRef<string | null>(null);
  useEffect(() => {
    const key = focusKey.current;
    if (!key) return;
    focusKey.current = null;
    const el = tileRefs.current.get(key);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  const select = (key: string, focus = false) => {
    if (focus && key === selectedKey) {
      tileRefs.current.get(key)?.focus();
      return;
    }
    if (focus) focusKey.current = key;
    setSelectedKey(key);
  };

  const onStripKeyDown = (e: React.KeyboardEvent) => {
    if (!tiles.length) return;
    const i = Math.max(0, tiles.findIndex((t) => t.key === selected?.key));
    let next = i;
    if (e.key === 'ArrowRight') next = Math.min(tiles.length - 1, i + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(0, i - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tiles.length - 1;
    else return;
    e.preventDefault();
    select(tiles[next].key, true);
  };

  if (!doc || !book || !quote) return null;

  const title = 'Your book';
  const icon = <LayoutTemplate className="h-4 w-4" aria-hidden />;
  const tileW = compact ? TILE_W_COMPACT : TILE_W;

  // The Book card holds the one price and Approve of an unanswered offer, and the run it started draws the rest: no
  // second price here, on the card or in a page's details.
  const hold = inGate ? null : bookHold(doc, { planning: !!studio.writingPages });
  if (!doc.pages.length) {
    const writeUsd = planUsd(doc.format.pageCount || 1, byok, prices);
    return (
      <CardShell title={title} icon={icon} aria-label="Your pages" className="min-w-0 max-w-full">
        <p className="text-[13px] text-[var(--ds-muted)]">There are no pages yet. Tell me about the story and I’ll plan them. You’ll see every page here before anything is drawn.</p>
        {!inGate && !hold && (
          <div className="mt-3">
            {doc.handmade?.text?.confirmedAt ? (
              // A handmade book's storyboard is made on the Book bench (its own words, its own stated price).
              <GhostButton size="sm" className="tap-target" onClick={openHandmadeBench}>
                Open the storyboard
              </GhostButton>
            ) : (
              <GhostButton size="sm" className="tap-target" busy={isPending('plan')} onClick={() => void run('plan', { type: 'plan_pages', quotedUsd: writeUsd })}>
                {`Write the pages · ${cost.approx(writeUsd)}`}
              </GhostButton>
            )}
          </div>
        )}
      </CardShell>
    );
  }

  const panelTotal = book.pages.reduce((n, p) => n + p.panels.length, 0);
  const drawing = book.pages.filter((p) => isBusyStatus(p.status)).length;
  const allDrawn = book.pages.length > 0 && book.pages.every((p) => isDrawnStatus(p.status));
  const approved = doc.planStatus === 'approved';
  const subset = !!scope.ids;
  const coverNeeds = !subset && coverNeedsDraw(doc);
  const coverBusy = doc.cover.render.status === 'queued' || doc.cover.render.status === 'rendering';
  const starting = isPending('approve') || isPending('draw') || isPending('approve-only');
  // Held back from this card's run and quote (overfull, not drawn anyway), in page order.
  const heldBackPages = book.pages.filter((p) => p.planFit?.heldBack);
  // The run the primary action starts carries the pages drawn anyway (only "Render all" is gated on the server;
  // a subset sends the quote's own page list, which already includes them and leaves held-back pages out).
  // Only pages still too full need it (one fixed meanwhile is simply drawn).
  const anywayInRun = drawAnyway.filter((id) => {
    if (!quote.pageIds.includes(id)) return false;
    const s = book.pages.find((p) => p.id === id);
    return !s || overfullPanels(s).length > 0;
  });
  const renderAllAction = (): StudioAction => ({ type: 'render_pages', ...(anywayInRun.length ? { drawOverfull: anywayInRun } : {}), quotedUsd: quote.usd });

  // ── Header meta (wraps; never widens the chat) ──
  const metaQuote = quote.nothing ? (
    heldBackPages.length ? null : <span>{allDrawn ? 'all drawn' : drawing ? `${drawing} drawing` : 'nothing to draw'}</span>
  ) : pro || showCosts ? (
    <span>{amountInSentence(cost.badge(quote.usd))} to draw</span>
  ) : (
    // Its name is its visible words, then the hint.
    <button
      type="button"
      onClick={() => setView('cost')}
      title="See what each part costs"
      className={cx('inline-flex items-center rounded underline decoration-dotted underline-offset-2 hover:text-[var(--ds-ink)] coarse:min-h-11 coarse:px-1', FOCUS_RING)}
    >
      {amountInSentence(cost.badge(quote.usd))} to draw
      <span className="sr-only">. See what each part costs</span>
    </button>
  );
  const meta = (
    <div className="-mt-2 mb-3 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] tabular-nums text-[var(--ds-muted)]">
      <span>
        {plural(book.pages.length, 'page')}
        {subset ? ` of ${doc.pages.length}` : ''} · {plural(panelTotal, 'panel')}
      </span>
      {metaQuote && (
        <>
          <span aria-hidden>·</span>
          {metaQuote}
        </>
      )}
      {heldBackPages.length > 0 && (
        <>
          <span aria-hidden>·</span>
          <span className={cx('inline-flex items-center gap-1 font-medium', TONE_TEXT.danger)} data-testid="breakdown-held-back">
            <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
            {plural(heldBackPages.length, 'page')} held back
          </span>
        </>
      )}
      {approved && !subset && (
        <>
          <span aria-hidden>·</span>
          <span>approved</span>
        </>
      )}
    </div>
  );

  // ── View controls, in the card's header: Pages or Cost for Pro; Easy opens costs from the total and closes them here ──
  const controls = pro ? (
    <Segmented<'plan' | 'cost'>
      label="Pages or cost"
      value={showCosts ? 'cost' : 'plan'}
      onChange={setView}
      options={[
        { value: 'plan', label: <><PanelsTopLeft className="h-3.5 w-3.5" aria-hidden /> Pages</>, title: 'Every page as it stands' },
        { value: 'cost', label: <><Coins className="h-3.5 w-3.5" aria-hidden /> Cost</>, title: 'What was spent and what is left' }
      ]}
    />
  ) : showCosts ? (
    <button type="button" onClick={() => setView('plan')} className={TEXT_BTN}>
      Hide costs
    </button>
  ) : null;

  // ── Filmstrip ──
  const strip = (
    <div className="min-w-0">
      <ul
        role="list"
        aria-label="Pages in this book. Use the left and right arrow keys to move between them."
        onKeyDown={onStripKeyDown}
        onScroll={measureStrip}
        ref={stripRef}
        className={cx(
          '-mx-2.5 flex min-w-0 snap-x scroll-px-1 gap-1 overflow-x-auto overscroll-x-contain px-1 pb-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          edgeFadeMask(stripClip)
        )}
      >
        {tiles.map((t) => {
          const on = t.key === selected?.key;
          return (
            // `relative`: each tile is the containing block of its `sr-only` (position:absolute) name text.
            // Without it that text is placed against the page, not the scrolling strip, so the strip
            // does not clip it and the last tile's text widens the whole document (P2-GATE
            // breakdown-strip-sronly-overflow).
            <li key={t.key} className="relative shrink-0 snap-start" style={{ width: tileW }}>
              <button
                type="button"
                ref={(el) => {
                  if (el) tileRefs.current.set(t.key, el);
                  else tileRefs.current.delete(t.key);
                }}
                tabIndex={on ? 0 : -1}
                aria-current={on ? 'true' : undefined}
                // No aria-label: the name IS the visible label row ("Page 2", the cost, the status), with
                // spoken words added after it — it always starts with what is on screen (WCAG 2.5.3, P1-QA
                // breakdown-tile-names). The thumbnail's own text (wireframe numbers, overlays) is hidden.
                title={t.cost?.text && cost.governed ? `${t.label}: ${t.cost.spoken}` : undefined}
                onClick={() => select(t.key)}
                className={cx('block w-full p-1.5 text-left', RADIUS_CONTROL, TRANSITION, FOCUS_RING_FLUSH, on ? ACCENT_SOFT_BG : 'hover:bg-[var(--ds-hover)]')}
              >
                <PagePicture tile={t} doc={doc} book={book} studio={studio} />
                <span className="mt-1.5 flex min-w-0 items-baseline justify-between gap-1">
                  <span className={cx('min-w-0 truncate text-[12px]', on ? 'font-semibold text-[var(--ds-ink)]' : 'font-medium text-[var(--ds-muted)]')}>{t.label}</span>
                  {t.cost?.text && (
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--ds-muted)]" aria-hidden>
                      {t.cost.text}
                    </span>
                  )}
                  <span className="sr-only">{tileSpoken(t)}</span>
                </span>
                {/* Only what there is to know: a drawn page is its own picture. */}
                {(t.heldBack || !isDrawnStatus(t.status)) && (
                  <span className="mt-0.5 flex min-w-0" aria-hidden>
                    {t.heldBack ? <HeldPill /> : <StatusPill status={t.status} />}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  // ── Plan fit of one page: the free fixes and "Draw anyway" (the memoized fitCalc plus this render's handlers) ──
  const planFitFor = (page: Page): PageFitActions => {
    const f = fitCalc && fitCalc.pageId === page.id ? fitCalc : null;
    const heldBack = !!f?.heldBack;
    const anyway = !!f?.anyway;
    // Keep this page selected while it stops being held back (else the detail would jump to another page).
    const keep = () => setSelectedKey(page.id);
    const out: PageFitActions = { heldBack, anyway, layoutFix: f?.layoutFix ?? null, fixPending: isPending(`fit:${page.id}`) };
    const ops = f?.layoutFix;
    if (ops) {
      out.onLayoutFix = () => {
        keep();
        void run(`fit:${page.id}`, { type: 'patch', ops });
      };
    }
    if (!inGate && !hold && (heldBack || anyway)) {
      if (heldBack && f?.anywayUsd !== undefined) out.anywayUsd = f.anywayUsd;
      out.onAnyway = (on) => {
        keep();
        setAnyway(page.id, on);
      };
    }
    return out;
  };

  // ── Detail row for the selected tile ──
  const detail = selected ? (
    selected.kind === 'cover' ? (
      <CoverDetail
        doc={doc}
        book={book}
        picture={<PagePicture tile={selected} doc={doc} book={book} studio={studio} large />}
        byok={byok}
        inGate={inGate || !!hold}
        open={detailsOpen}
        pro={pro}
        onToggle={() => setDetailsOpen((v) => !v)}
        cost={cost}
        prices={prices}
        busy={coverBusy}
        pending={isPending('cover-one')}
        disabled={anyPending}
        onDraw={(usd) => void run('cover-one', { type: 'render_cover', quotedUsd: usd })}
      />
    ) : selected.summary && selected.page ? (
      <PageDetail
        doc={doc}
        page={selected.page}
        s={selected.summary}
        {...(selected.layout ? { layout: selected.layout } : {})}
        byok={byok}
        inGate={inGate || !!hold}
        open={detailsOpen}
        pro={pro}
        picture={(spot) => <PagePicture tile={selected} doc={doc} book={book} studio={studio} large spot={spot} />}
        cost={cost}
        prices={prices}
        unit={textUnitFor(doc.format.language)}
        fit={planFitFor(selected.page)}
        onToggle={() => setDetailsOpen((v) => !v)}
        pending={isPending(`page:${selected.page.id}`)}
        disabled={anyPending}
        onDraw={(force, usd) =>
          void run(`page:${selected.page!.id}`, { type: 'render_pages', pageIds: [selected.page!.id], ...(force ? { force: true } : {}), quotedUsd: usd })
        }
        onEdit={() => studio.openPage(selected.page!.id)}
        onBoard={() => studio.setTab('pages')}
      />
    ) : null
  ) : null;

  // ── Footer: one primary action ──
  let primary: React.ReactNode = null;
  if (!inGate && !(hold && (!quote.nothing || coverNeeds))) {
    if (!quote.nothing) {
      // Every page has a picture and some changed: the board's own step, by its name. Where a panel can be drawn on its own
      // the board sells that, for less, so the card opens it.
      const tray = approved && !subset && everyPageHasPicture(doc) ? boardTray(doc, { byok, ...(prices ? { prices } : {}) }) : null;
      const changed = tray && changedPagesOffer(doc, { byok, ...(prices ? { prices } : {}) }, tray);
      const only = quote.pageIds.length === 1 ? doc.pages.find((p) => p.id === quote.pageIds[0]) : undefined;
      const drawLabel = changed && changed.pageNs.length === quote.pageIds.length
        ? changedPagesLabel(changed)
        : tray ? `Redraw ${only ? `page ${only.n}` : plural(quote.pageIds.length, 'page')}` : `Draw ${drawWhat(quote.pageIds.length, quote.sheetIds.length)}`;
      primary =
        tray?.items.some((i) => i.kind === 'panel' && !i.pinsOnly) ? (
          <PrimaryButton size="sm" className="tap-target" onClick={() => studio.setTab('pages')}>
            {SEE_WHAT_CHANGED.label}
          </PrimaryButton>
        ) : !approved && !subset ? (
          <PrimaryButton
            size="sm"
            className="tap-target"
            busy={isPending('approve')}
            disabled={starting}
            onClick={() => void run('approve', { type: 'approve_plan' }, renderAllAction())}
          >
            Approve and draw all · {cost.badge(quote.usd)}
          </PrimaryButton>
        ) : (
          <PrimaryButton
            size="sm"
            className="tap-target"
            busy={isPending('draw')}
            disabled={starting}
            onClick={() => {
              // A subset draws exactly the quote's pages (held-back ones are not in it). Never an empty list:
              // the server reads `pageIds: []` as "all".
              if (!subset) void run('draw', renderAllAction());
              else if (quote.pageIds.length) void run('draw', { type: 'render_pages', pageIds: quote.pageIds, quotedUsd: quote.usd });
            }}
          >
            {drawLabel} · {cost.badge(quote.usd)}
          </PrimaryButton>
        );
    } else if (allDrawn && coverNeeds && !coverBusy && book.cover.quoteUsd) {
      const usd = book.cover.quoteUsd;
      primary = (
        <PrimaryButton size="sm" className="tap-target" busy={isPending('cover')} disabled={anyPending} onClick={() => void run('cover', { type: 'render_cover', quotedUsd: usd })}>
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> {book.cover.status === 'stale' ? 'Make another cover' : 'Make the cover'} · {cost.badge(usd)}
        </PrimaryButton>
      );
    } else if (allDrawn) {
      primary = (
        <PrimaryButton size="sm" className="tap-target" onClick={() => studio.runClientAction({ type: 'open_reader' })}>
          <BookOpen className="h-3.5 w-3.5" aria-hidden /> Read it
        </PrimaryButton>
      );
    }
  }

  const noPanels = book.pages.filter((p) => !p.panels.length).map((p) => p.n);
  const heldNs = heldBackPages.map((p) => p.n);
  const heldNote = !heldNs.length
    ? ''
    : heldNs.length === 1
      ? `Page ${heldNs[0]} is held back: a panel has more words than it can hold, so it isn’t in this price. Fix it free, or draw it anyway.`
      : `Pages ${listNumbers(heldNs)} are held back: their panels have more words than they can hold, so they aren’t in this price. Fix them free, or draw them anyway.`;
  const baseNote = inGate
    ? null
    : quote.nothing && !allDrawn && drawing === 0 && noPanels.length
      ? `${noPanels.length === 1 ? `Page ${noPanels[0]} has` : `Pages ${noPanels.join(', ')} have`} no panels yet. Add panels (free) before ${noPanels.length === 1 ? 'it' : 'they'} can be drawn.`
      : drawing > 0
      ? `Drawing ${plural(drawing, 'page')}. They appear here as they finish.`
      : allDrawn
        ? coverNeeds && !coverBusy
          ? hold
            ? hold.words
            : book.cover.status === 'stale'
              ? 'Every page is drawn. The title, look or characters changed since the cover was drawn.'
              : 'Every page is drawn. The cover is the last step.'
          : 'Every page is drawn. Ask for changes any time. Only what you change is redrawn.'
        : !quote.nothing
          ? hold
            ? hold.offered ? 'Your Book card has the price. Nothing is drawn until you approve it.' : hold.words
            : `${approved ? '' : 'Nothing is drawn until you approve. '}${plural(quote.imageCount, 'picture')}${byok ? ', on your own key' : ''}.`
          : null;
  const note = inGate ? null : [heldNote, baseNote].filter(Boolean).join(' ') || null;
  // "Read the plan" (dr-storyboard): every planned page in the real reader before it is drawn. Free, so it never sits
  // inside an approval (whose Approve is the one action there).
  const readPlan = !inGate && storyboardOffered(doc);
  // "Want more moments? Add a page" (plan §4.1): the page count stays the user's choice; the price is one more page.
  const moments = !inGate && !subset && !allDrawn && book.moments && book.moments.addPageUsd > 0 ? book.moments : null;
  const lastPageN = doc.pages.reduce((n, p) => Math.max(n, p.n), 0);

  return (
    <CardShell title={title} icon={icon} right={controls} aria-label="Your pages" className="min-w-0 max-w-full">
      {meta}
      {scope.gone && (
        <p className="mb-2 text-[12px] text-[var(--ds-muted)]">The pages this card showed are no longer in the book. Here is the whole book.</p>
      )}
      {strip}
      {doc.pages.length > 10 && !subset && <StoryMap doc={doc} onPage={id => select(id, true)} />}
      {view === 'cost' && (
        <CostInsights
          doc={doc}
          book={book}
          quote={quote}
          byok={byok}
          pro={pro}
          cost={cost}
          coverLine={
            isDrawnStatus(book.cover.status)
              ? book.cover.spentUsd
                ? cost.exact(book.cover.spentUsd)
                : 'Drawn'
              : book.cover.quoteUsd
                ? cost.badge(book.cover.quoteUsd)
                : STATUS_LABEL[book.cover.status]
          }
          runClientAction={studio.runClientAction}
        />
      )}
      {detail}
      {(primary || (!inGate && pro) || readPlan || note) && (
        <div className="mt-4 flex min-w-0 flex-wrap items-center gap-2">
          {primary}
          {readPlan && (
            <GhostButton
              size="sm"
              className="tap-target"
              title="Read every planned page in the reader before it is drawn. Free."
              data-action="read-plan"
              onClick={() => studio.runClientAction({ type: 'open_reader', storyboard: true })}
            >
              Read the plan
            </GhostButton>
          )}
          {!inGate && !hold && pro && !approved && !quote.nothing && !subset && (
            <GhostButton size="sm" className="tap-target" busy={isPending('approve-only')} disabled={starting} onClick={() => void run('approve-only', { type: 'approve_plan' })}>
              Approve only
            </GhostButton>
          )}
          {!inGate && pro && (
            <GhostButton size="sm" className="tap-target" onClick={() => studio.setTab('pages')}>
              Open in board
            </GhostButton>
          )}
          {/* Beside the buttons where there is room for a line of it, under them otherwise. */}
          {note && <p className={cx('min-w-0 flex-[1_1_16rem] text-[12px] leading-5', WRAP_TEXT, drawing > 0 || heldNs.length > 0 ? 'text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')}>{note}</p>}
        </div>
      )}
      {moments && (
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1 text-[11.5px] text-[var(--ds-muted)]" data-testid="breakdown-moments">
          <span>Want more moments?</span>{' '}
          <button
            type="button"
            title="Tell the director what happens on it — planning is free, nothing is drawn until you approve"
            onClick={() => composeInStudio({ text: `Add a page after page ${lastPageN}: `, focus: true })}
            className={cx('inline-flex items-center rounded font-medium text-[var(--ds-ink)] underline decoration-dotted underline-offset-2 hover:text-[var(--ds-accent)] coarse:min-h-11 coarse:px-1', FOCUS_RING)}
          >
            Add a page
          </button>{' '}
          <span className="min-w-0 [overflow-wrap:anywhere]">· {amountInSentence(cost.badge(moments.addPageUsd))} to draw it</span>
        </p>
      )}
      {scope.ids && !inGate && (
        <button
          type="button"
          onClick={() => setWholeBook(true)}
          className={cx('mt-1.5', TEXT_BTN)}
        >
          Show the whole book
        </button>
      )}
    </CardShell>
  );
};

// ── Detail rows ──────────────────────────────────────────────────────────────

/** "A", "A and B", "A, B and C". */
const listNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const Chip: React.FC<{ children: React.ReactNode; icon?: React.ReactNode }> = ({ children, icon }) => (
  <span className="inline-flex max-w-full items-start gap-1 rounded-lg bg-[var(--ds-accent-soft)] px-2 py-1 text-[11.5px] leading-snug text-[var(--ds-ink)]">
    {icon && <span className="mt-px shrink-0 text-[var(--ds-accent)]">{icon}</span>}
    <span className="min-w-0 break-words">{children}</span>
  </span>
);

const DetailToggle: React.FC<{ open: boolean; onToggle(): void; controls: string; subject?: 'page' | 'cover' }> = ({ open, onToggle, controls, subject = 'page' }) => (
  <button type="button" aria-expanded={open} aria-controls={controls} onClick={onToggle} className={TEXT_BTN}>
    {open ? 'Less' : `More for this ${subject}`}
    <ChevronDown className={cx('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
  </button>
);

/**
 * The chosen page or cover, large, with everything about it beside it (from 34rem of card; narrower, the picture comes
 * first). One grid for both, so moving along the strip never moves the words.
 */
const Spread: React.FC<{ label: string; picture: React.ReactNode; children: React.ReactNode }> = ({ label, picture, children }) => (
  <section aria-label={label} className="mt-3 min-w-0 [container-type:inline-size]">
    <div className="grid min-w-0 gap-4 [@container(min-width:34rem)]:grid-cols-[min(21rem,40%)_minmax(0,1fr)] [@container(min-width:34rem)]:gap-6">
      <div className="mx-auto w-full max-w-[21rem] [@container(min-width:34rem)]:max-w-none">{picture}</div>
      <div className="min-w-0">{children}</div>
    </div>
  </section>
);

/** A panel's one line of detail: how close we are, who is in it, what is said. "Close up · Mina and Bo · 2 balloons" */
const panelFacts = (p: PanelSummary, cast: string[]): string =>
  [
    SHOT_WORDS[p.shot] ?? '',
    listNames(cast),
    p.speech > 0 ? plural(p.speech, 'balloon') : '',
    p.captions > 0 ? plural(p.captions, 'caption') : '',
    p.sfx > 0 ? plural(p.sfx, 'sound') : ''
  ]
    .filter(Boolean)
    .join(' · ');

const PageDetail: React.FC<{
  doc: ComicDoc;
  page: Page;
  s: PageSummary;
  byok: boolean;
  inGate: boolean;
  open: boolean;
  pro: boolean;
  /** The page itself, large; `spot` outlines the panel being read about. */
  picture(spot: number | null): React.ReactNode;
  cost: CostFormat;
  /** What budgets count in this book: words, or characters for Japanese and Chinese. */
  unit: TextUnit;
  fit: PageFitActions;
  onToggle(): void;
  pending: boolean;
  disabled: boolean;
  onDraw(force: boolean, usd: number): void;
  onEdit(): void;
  onBoard(): void;
  prices?: PriceBook;
  /** The page's layout and why (composed books), shown under its summary. */
  layout?: string;
}> = ({ doc, page, s, byok, inGate, open, pro, picture, cost, unit, fit, onToggle, pending, disabled, onDraw, onEdit, onBoard, prices, layout }) => {
  const id = `bd-${useId().replace(/:/g, '')}`;
  const tier = doc.settings.quality;
  const override = doc.settings.imageModelOverride;
  const busy = isBusyStatus(s.status);
  // The gate's own quotes (shared/comic/plan.ts): "draw" only when the server would draw it, and a
  // forced new take only for a drawn, current page. Both include any missing lead/support sheet.
  // A held-back page offers its free fixes and "Draw anyway" instead (the held-back panel below).
  const drawQ = quoteRenderPages(doc, { pageIds: [page.id], byok, tier, modelOverride: override, ...(prices ? { prices } : {}) });
  const q = drawQ.nothing || fit.heldBack ? null : drawQ;
  const redo = !q && !fit.heldBack && !busy && page.render.status === 'ready' && page.panels.length > 0
    ? quoteRenderPages(doc, { pageIds: [page.id], force: true, byok, tier, modelOverride: override, ...(prices ? { prices } : {}) })
    : null;
  const redrawUsd = redo && !redo.nothing ? redo.usd : undefined;
  const sheetQ = q ?? redo;
  const mismatch = page.render.status === 'ready' ? aspectMismatch(doc, page.render.asset) : null;
  const lowQc = typeof s.qcScore === 'number' && s.qcScore < LOW_QC_SCORE;
  const neighbors = pro && page.render.status === 'ready' && continuityHint(doc, page);
  const missing = s.missingRefCastIds.map((cid) => findCharacter(doc, cid)).filter((c): c is Character => !!c);
  const spent = s.spentUsd ?? s.costUsd;
  // The panel under the pointer is outlined on the page. In a narrow column the panels wait for a tap.
  const [spot, setSpot] = useState<number | null>(null);
  const [panelsOpen, setPanelsOpen] = useState(false);
  return (
    <Spread
      label={`Page ${s.n} details`}
      picture={
        <button type="button" onClick={onEdit} title={`Open page ${s.n}`} className={cx('block w-full', RADIUS_CONTROL, PRESS, FOCUS_RING)}>
          {picture(spot)}
          <span className="sr-only">Open page {s.n}</span>
        </button>
      }
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h4 className="min-w-0 truncate text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">
          Page {s.n}
          {s.chapterTitle ? <span className="font-normal text-[var(--ds-muted)]"> · {s.chapterTitle}</span> : null}
        </h4>
        {fit.heldBack ? <HeldPill className="shrink-0" /> : s.status !== 'ready' ? <StatusPill status={s.status} className="shrink-0" /> : null}
      </div>
      <p className={cx('mt-1 line-clamp-4 text-[13.5px] leading-relaxed text-[var(--ds-ink)]', WRAP_TEXT)}>{s.summary || 'No summary yet.'}</p>
      {layout && (
        <p data-line="layout" className={cx('mt-1 text-[12px] leading-snug text-[var(--ds-muted)]', WRAP_TEXT)}>
          Layout: {layout}
        </p>
      )}
      {pro && s.turnHook && <p className={cx('mt-1 text-[12px] text-[var(--ds-muted)]', WRAP_TEXT)}>Page turn: {s.turnHook}</p>}

      {fit.heldBack && (
        <HeldBackFixes doc={doc} page={page} s={s} unit={unit} fit={fit} cost={cost} byok={byok} disabled={disabled} onEdit={onEdit} />
      )}
      {!fit.heldBack && fit.anyway && fit.onAnyway && (
        <div
          role="group"
          aria-label={`Page ${s.n} is drawn as is`}
          className={cx('mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-2 text-[12px] text-[var(--ds-ink)]', TONE_SURFACE.warning)}
        >
          <TriangleAlert className={cx('h-3.5 w-3.5 shrink-0', TONE_TEXT.warning)} aria-hidden />
          <span className="min-w-0 flex-1 basis-[12rem] [overflow-wrap:anywhere]">
            Page {s.n} will be drawn as is, although {overfullPanels(s).length === 1 ? 'panel' : 'panels'} {listNumbers(overfullPanels(s))}{' '}
            {overfullPanels(s).length === 1 ? 'is' : 'are'} too full.
          </span>
          <ChipButton className="min-w-0 shrink-0" onClick={() => fit.onAnyway!(false)} disabled={disabled}>
            Hold it back
          </ChipButton>
        </div>
      )}

      {(missing.length > 0 || mismatch || lowQc || neighbors || s.status === 'stale' || s.safety === 'blocked') && (
        <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
          {missing.length > 0 && (
            <>
              <Chip icon={<TriangleAlert className="h-3 w-3" aria-hidden />}>
                {listNames(missing.map((c) => c.name.toUpperCase()))} {missing.length === 1 ? 'has' : 'have'} no reference picture and may vary between pages
              </Chip>
              {/* Its own control beside the chip: a real 44 px target on touch (an inline 16 px link inside
                  the chip overlapped the rows around it — P1-QA breakdown-inline-links). */}
              <button
                type="button"
                onClick={() => composeInStudio({ text: `This is ${missing[0].name.toUpperCase()}: `, pickFiles: true, focus: true })}
                className={cx('inline-flex items-center rounded px-1.5 py-1 text-[12px] font-medium text-[var(--ds-accent)] underline decoration-dotted underline-offset-2 hover:text-[var(--ds-accent-hover)] coarse:min-h-11 coarse:px-2.5', FOCUS_RING)}
              >
                Add a photo (free)
              </button>
            </>
          )}
          {s.status === 'stale' && <Chip icon={<RotateCcw className="h-3 w-3" aria-hidden />}>The script changed since this was drawn</Chip>}
          {mismatch && (
            <Chip icon={<RectangleHorizontal className="h-3 w-3" aria-hidden />}>
              Came back {mismatch.got}, the book is {mismatch.want}. Fitting it is free in the board
            </Chip>
          )}
          {lowQc && (
            <Chip icon={<TriangleAlert className="h-3 w-3" aria-hidden />}>
              Quality check flagged it{pro && page.render.qc?.issues?.[0] ? `: ${page.render.qc.issues[0]}` : ''}
            </Chip>
          )}
          {neighbors && <Chip>The page before changed since this was drawn</Chip>}
          {s.safety === 'blocked' && <Chip icon={<ShieldAlert className="h-3 w-3" aria-hidden />}>Held for a safety review</Chip>}
        </div>
      )}

      {s.panels.length > 0 && (
        <button
          type="button"
          aria-expanded={panelsOpen}
          aria-controls={`${id}-panels`}
          onClick={() => setPanelsOpen((v) => !v)}
          className={cx('mt-2 [@container(min-width:34rem)]:hidden', TEXT_BTN)}
        >
          {panelsOpen ? 'Hide the panels' : `Read the ${plural(s.panels.length, 'panel')}`}
          <ChevronDown className={cx('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', panelsOpen && 'rotate-180')} aria-hidden />
        </button>
      )}
      <ol id={`${id}-panels`} aria-label={`Panels on page ${s.n}`} className={cx('-mx-2 mt-3', !panelsOpen && 'hidden [@container(min-width:34rem)]:block')} onMouseLeave={() => setSpot(null)}>
        {s.panels.map((p, i) => {
          const cast = p.castIds.map((cid) => findCharacter(doc, cid)?.name).filter((n): n is string => !!n);
          const dot = fitDotOf(p.fitState);
          const action = page.panels[i]?.action?.trim();
          // Words that fit are only worth saying to a professional, on a page that is still to be drawn.
          const sayFit = !!dot && typeof p.budget === 'number' && (dot !== 'fits' || (pro && open && !isDrawnStatus(s.status)));
          return (
            <li key={p.n} data-fit={dot} onMouseEnter={() => setSpot(p.n)} className={cx('flex min-w-0 gap-2.5 px-2 py-1.5', RADIUS_CONTROL, spot === p.n && 'bg-[var(--ds-hover)]')}>
              <span className="w-3.5 shrink-0 text-right text-[12px] font-semibold leading-5 tabular-nums text-[var(--ds-muted)]">{p.n}</span>
              <div className="min-w-0 flex-1">
                {action && <p className={cx('line-clamp-2 text-[13px] leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{action}</p>}
                <p className={cx('text-[12px] leading-5 text-[var(--ds-muted)]', WRAP_TEXT)}>{panelFacts(p, cast)}</p>
                {sayFit && dot && (
                  <p className={cx('flex min-w-0 items-center gap-1.5 text-[12px] leading-5', dot === 'fits' ? 'text-[var(--ds-muted)]' : TONE_TEXT[dot === 'tight' ? 'warning' : 'danger'])}>
                    <FitGlyph dot={dot} />
                    <span className={WRAP_TEXT}>{fitWords(dot, panelWords(page.panels[i] ?? { lines: [] }, unit), p.budget!, unit)}</span>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
        <GhostButton size="sm" className="tap-target" onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
        </GhostButton>
        <GhostButton size="sm" className="tap-target" onClick={() => composeInStudio({ text: `Change page ${s.n}: `, focus: true })}>
          Ask AI to change…
        </GhostButton>
        {(!pro || !open) && <DetailToggle open={open} onToggle={onToggle} controls={id} />}
      </div>
      {open && (
        <div id={id} className="mt-2 min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {!inGate && q && !q.nothing && (
              <GhostButton size="sm" className="tap-target" busy={pending} disabled={disabled} onClick={() => onDraw(false, q.usd)}>
                Draw this page · {cost.badge(q.usd)}
              </GhostButton>
            )}
            {!inGate && redrawUsd !== undefined && (
              <GhostButton size="sm" className="tap-target" busy={pending} disabled={disabled} onClick={() => onDraw(true, redrawUsd)}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> New take · {cost.badge(redrawUsd)}
              </GhostButton>
            )}
            {!inGate && busy && (
              <GhostButton size="sm" className="tap-target" disabled>
                Drawing…
              </GhostButton>
            )}
            <GhostButton size="sm" className="tap-target" onClick={onBoard}>
              Open in board
            </GhostButton>
          </div>
          {sheetQ && sheetQ.sheetIds.length > 0 && !inGate && (
            <p className={cx('mt-1.5 text-[12px] text-[var(--ds-muted)]', WRAP_TEXT)}>
              Includes {plural(sheetQ.sheetIds.length, 'picture')} of your characters ({sheetQ.sheetIds.map((cid) => findCharacter(doc, cid)?.name).filter(Boolean).join(', ')}) so the cast stays consistent.
            </p>
          )}
          {pro && (s.model || typeof s.qcScore === 'number' || (typeof spent === 'number' && spent > 0)) && (
            <p className={cx('mt-1.5 text-[12px] tabular-nums text-[var(--ds-muted)]', WRAP_TEXT)}>
              {[
                s.model ? `Drawn with ${s.model}` : '',
                typeof spent === 'number' && spent > 0 ? `${amountInSentence(cost.exact(spent))} spent on this page` : '',
                typeof s.qcScore === 'number' ? `Quality check ${Math.round(s.qcScore * 100)}/100` : ''
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
      )}
    </Spread>
  );
};

/** The fit dot as a small inline mark, the same shape as on the wireframe (a filled dot, a ring, a diamond). */
const FitGlyph: React.FC<{ dot: FitDot }> = ({ dot }) => (
  <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0" aria-hidden focusable="false" data-fit-dot={dot}>
    {dot === 'fits' ? (
      <circle cx={5} cy={5} r={4} style={{ fill: FIT_DOT_COLOR.fits }} />
    ) : dot === 'tight' ? (
      <circle cx={5} cy={5} r={3.2} style={{ fill: 'none', stroke: FIT_DOT_COLOR.tight, strokeWidth: 2 }} />
    ) : (
      <rect x={1.6} y={1.6} width={6.8} height={6.8} transform="rotate(45 5 5)" style={{ fill: FIT_DOT_COLOR.overfull }} />
    )}
  </svg>
);

/** "Free" beside a fix done by the editor in software (decision #6: no AI cost). */
const FreeBadge: React.FC = () => (
  <span className={cx('shrink-0 rounded-full px-1.5 py-px text-[10.5px] font-semibold', TONE_CHIP.success)} title="Free — done by the editor, no AI cost">
    Free
  </span>
);

/**
 * A paid amount beside a choice that spends ("≈$0.07", "≈1% of your usage", "adds ≈$0.07 on your key"): the
 * conversation's ChipBadge, so it never breaks inside an amount ("≈$0. / 90") at 320 px, exactly like the notices.
 */
const PriceBadge: React.FC<{ children: string }> = ({ children }) => <ChipBadge tone="paid">{children}</ChipBadge>;

/**
 * A held-back page (PD-1): what is wrong in one sentence, the worst panel's fit in words, then the fixes — free
 * first (the layout that fits, the page editor; split or shorten with the director, which only prefills the
 * composer), then "Draw anyway" where this card can start it (outside a gate: inside one, the gate owns approval and
 * the held-back notice beside it offers "Draw page N anyway (with the rest)"). The sentence offers "draw it anyway"
 * only when that control is there (inside a gate: "Fix it free.").
 * Never a refusal: every choice is the user's.
 */
const HeldBackFixes: React.FC<{
  doc: ComicDoc;
  page: Page;
  s: PageSummary;
  unit: TextUnit;
  fit: PageFitActions;
  cost: CostFormat;
  byok: boolean;
  disabled: boolean;
  onEdit(): void;
}> = ({ page, s, unit, fit, cost, byok, disabled, onEdit }) => {
  const over = overfullPanels(s);
  const worstN = s.planFit?.panel ?? over[0];
  const wi = s.panels.findIndex((p) => p.n === worstN);
  const worst: PanelSummary | undefined = s.panels[wi];
  const words = worst ? panelWords(page.panels[wi] ?? { lines: [] }, unit) : 0;
  const subject =
    over.length > 1 ? `panels ${listNumbers(over)} have more words than they can hold` : `panel ${worstN ?? over[0] ?? 1} has more words than it can hold`;
  const lead = s.status === 'stale' ? `Page ${s.n} isn’t redrawn yet` : `Page ${s.n} isn’t drawn yet`;
  const budget = worst?.budget;
  return (
    <div role="group" aria-label={`Page ${s.n} is held back`} className={cx('mt-2 min-w-0 rounded-xl border px-3 py-2.5', TONE_SURFACE.danger)}>
      <p className="flex min-w-0 items-start gap-2 text-[12.5px] leading-snug text-[var(--ds-ink)]">
        <TriangleAlert className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', TONE_TEXT.danger)} aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {lead}: {subject}. {fit.onAnyway ? 'Fix it free, or draw it anyway.' : 'Fix it free.'}
        </span>
      </p>
      {worst && typeof budget === 'number' && (
        <p className={cx('mt-1 flex min-w-0 items-center gap-1.5 pl-[1.375rem] text-[11.5px]', TONE_TEXT.danger)}>
          <FitGlyph dot="overfull" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Panel {worst.n}: {fitWords('overfull', words, budget, unit)}
          </span>
        </p>
      )}
      <div className="mt-2 flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Fixes">
        {fit.onLayoutFix && (
          <ChipButton
            className="min-w-0"
            disabled={disabled || fit.fixPending}
            aria-busy={fit.fixPending || undefined}
            title="Re-arranges this page's panels so every panel's words fit. Free — done by the editor, no AI cost."
            onClick={fit.onLayoutFix}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">Use the layout that fits</span>
            <FreeBadge />
          </ChipButton>
        )}
        <ChipButton className="min-w-0" title="Open the page editor: move a line to another panel, make it a caption, or cut words." onClick={onEdit}>
          <span className="min-w-0 [overflow-wrap:anywhere]">Move or cut a line</span>
          <FreeBadge />
        </ChipButton>
        <ChipButton
          className="min-w-0"
          title="Ask the director to split it — nothing is drawn until you approve."
          onClick={() => composeInStudio({ text: `Split page ${s.n} into two pages so panel ${worstN ?? 1} has room for its words.`, focus: true })}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">Split the page…</span>
        </ChipButton>
        <ChipButton
          className="min-w-0"
          title="Ask the director to shorten it — nothing is drawn until you approve."
          onClick={() =>
            composeInStudio({
              text: `Shorten the words in panel ${worstN ?? 1} on page ${s.n}${typeof budget === 'number' ? ` to about ${unitCount(budget, unit)}` : ''}.`,
              focus: true
            })
          }
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">Shorten it…</span>
        </ChipButton>
        {fit.onAnyway && (
          <ChipButton
            className="min-w-0"
            selected={false}
            disabled={disabled}
            title="Draws this page as it is, with the rest — the drawing’s price goes up by this much. Nothing is drawn until you approve."
            onClick={() => fit.onAnyway!(true)}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">Draw anyway</span>
            {typeof fit.anywayUsd === 'number' && fit.anywayUsd > 0 && <PriceBadge>{`adds ${amountInSentence(paidAmount(cost, fit.anywayUsd, byok))}`}</PriceBadge>}
          </ChipButton>
        )}
      </div>
    </div>
  );
};

const CoverDetail: React.FC<{
  doc: ComicDoc;
  book: BookSummary;
  picture: React.ReactNode;
  byok: boolean;
  inGate: boolean;
  open: boolean;
  pro: boolean;
  busy: boolean;
  pending: boolean;
  disabled: boolean;
  cost: CostFormat;
  onToggle(): void;
  onDraw(usd: number): void;
  prices?: PriceBook;
}> = ({ doc, book, picture, byok, inGate, open, pro, busy, pending, disabled, cost, onToggle, onDraw, prices }) => {
  const id = `bd-${useId().replace(/:/g, '')}`;
  const c = book.cover;
  const usd = c.quoteUsd ?? unitPrice(doc, 'cover', { byok, ...(prices ? { prices } : {}) }).usd;
  const drawn = isDrawnStatus(c.status);
  return (
    <Spread label="Cover details" picture={picture}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h4 className="min-w-0 truncate text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">Cover</h4>
        {c.status !== 'ready' && <StatusPill status={c.status} className="shrink-0" />}
      </div>
      <p className={cx('mt-1 line-clamp-4 text-[13.5px] leading-relaxed text-[var(--ds-ink)]', WRAP_TEXT)}>{c.title || 'Untitled'}</p>
      {c.status === 'stale' && (
        <p className={cx('mt-1 text-[12px] text-[var(--ds-ink)]', WRAP_TEXT)}>The title, style or cast changed since this cover was drawn.</p>
      )}
      <p className={cx('mt-1 text-[12px] text-[var(--ds-muted)]', WRAP_TEXT)}>
        {c.lettering === 'overlay' ? 'Title as editable text — changing it later is free.' : 'Title painted into the art.'}
        {pro && c.model ? ` Drawn with ${c.model}.` : ''}
        {pro && c.spentUsd ? ` ${amountInSentence(cost.exact(c.spentUsd))} spent.` : ''}
      </p>
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
        <GhostButton size="sm" className="tap-target" onClick={() => composeInStudio({ text: 'Change the cover: ', focus: true })}>
          Ask AI to change…
        </GhostButton>
        {!inGate && (!pro || !open) && <DetailToggle open={open} onToggle={onToggle} controls={id} subject="cover" />}
      </div>
      {open && !inGate && (
        <div id={id} className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          {busy ? (
            <GhostButton size="sm" className="tap-target" disabled>
              Drawing…
            </GhostButton>
          ) : (
            <GhostButton size="sm" className="tap-target" busy={pending} disabled={disabled} onClick={() => onDraw(usd)}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden /> {drawn || c.status === 'stale' ? 'Make another cover' : 'Make the cover'} · {cost.badge(usd)}
            </GhostButton>
          )}
        </div>
      )}
    </Spread>
  );
};

export default BreakdownCard;
