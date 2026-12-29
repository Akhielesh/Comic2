// Pages: the plan and the pages it becomes. Plan before pixels — while the plan is a
// draft the header asks for review and shows the honest price of drawing it; every page
// card shows exactly where it stands (planned script → queued → drawing with a clock →
// developed art with balloons → out of date / failed with a calm Retry). Multi-select
// redraws a chosen few; the cover leads the grid.
//
// Wave 2 (P2-BOARD):
//   • every card has the timeline's clip menu (⋯, long-press on touch, right-click, Shift+F10):
//     versions, compare, redraw, Fit (Free), duplicate, insert, move, delete — free edits with undo;
//   • "Include the cover" on the draw-all button, quoted exactly like the server's gate;
//   • the Book section: title page, "The End", back cover, spreads and trim — free software pages;
//   • density (large / compact cards, remembered per device in `cs.pages.cols`);
//   • thumbnails use the ≤ 480w variants; art sits behind the content-check veil;
//   • art drawn at the wrong shape says so ("1:1 · book is 4:5") with a free "Fit to 4:5";
//   • prices print through formatCostForUser: governed users see a share of their usage, never dollars;
//   • one price per spend: while a page-render approval is open, the header's draw-all and selection and every card
//     that approval draws show "Waiting for your OK above" instead of their own button and price.

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { trayMayShow } from '../../../shared/comic/direct/trayGate';
import { BookImage, BookOpen, ChevronDown, ChevronUp, CircleAlert, CircleCheck, Crop, Image as ImageIcon, LayoutGrid, LayoutTemplate, MoreHorizontal, PenLine, RotateCcw, ScrollText, Sparkles } from 'lucide-react';
import { artModeOf, bookOf, newId, totalPanels, type BookSettings, type ComicDoc, type Page, type RenderTarget } from '../../../shared/comic/doc';
import { composedLayoutsOn, isComposed } from '../../../shared/comic/composition/family';
import { cellsNoticeView, MAKE_EDITABLE, makeEditableView } from './cellsModel';
import { CellsSweep } from './CellsSweep';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { layoutCaptionOf } from '../../../shared/comic/composition/change';
import { aspectMismatch } from '../../../shared/comic/book';
import { planUsd } from '../../../shared/comic/priceBook';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { coverNeedsDraw, quoteRenderPages } from '../../../shared/comic/plan';
import { canServeToOwner, effectiveRating, type ContentRating } from '../../../shared/comic/safety';
import type { StudioController } from '../types';
import { openHandmadeBench } from '../handmade/openBench';
import { useLongPress, type LongPressHandlers } from '../mobile/touch/useLongPress';
import { useFormFactor } from '../mobile/useFormFactor';
import { SafetyVeil } from '../safety/SafetyVeil';
import { ClipMenu, clipMenuItems, type ClipAction, type ClipMenuItem } from '../timeline/ClipMenu';
import { PlateEditor, PlateView } from '../timeline/PlateView';
import { PLATE_LABEL, type PlateKind } from '../timeline/plates';
import { castPlateMembers } from '../../../shared/comic/finish';
import { UndoToast, useTimelineEdit, type TimelineEdit } from '../timeline/UndoToast';
import { VersionStack } from '../timeline/VersionStack';
import { TimelineDialog } from '../timeline/ui';
import { bookClips, canAddPage, deleteOps, duplicateOps, insertOps, moveOps, redrawPrice, sortedPages, type ClipVM } from '../timeline/bookModel';
import { ComicPageView } from './ComicPageView';
import { CoverTitleLayer } from '../lettering/CoverTitleLayer';
import { EmptyIllustration, FrameBadge, ImageFrame, THUMB_MAX_W, VersionsButton, frameSources, variantCssWidth } from './ImageFrame';
import { PageScript } from './PageScript';
import { ContinuityReview } from '../consistency/ContinuityReview';
import { aspectNumber, pageAspectOf } from './balloonGeometry';
import { storyboardOffered } from '../confidence/storyboardModel';
import { estimateDraw, estimateOne, hasImage, heldBackPages, isBusy, jobModel, openPageRenderGate, pageDrawUsd, pageVisualStatus, pagesForIds, plural, renderModelNickname, sheetVisualStatus, studioByok } from './boardModel';
import { HeldBackNote } from './HeldBackNote';
import { useCostFormat, type CostFormat } from './costFormat';
import { useStudioPrices } from '../usage/useStudioPrices';
import { OVERLINE, STATUS_INK, TONE_TEXT, TWO_LINE_TEXT } from '../../chat/studioDesign';
import { SWITCH_HIT_AREA } from '../../ds/Switch';
import { keepRefusedInComposer } from '../conversation/composerBus';
import { proEditorV2On, styleSamplesOn } from '../../../shared/comic/capabilities';
import { COVER_CARD_ID, pageCardId } from './cardIds';
import { DRAWINGS_COPY, pageDrawingsCount } from '../style/drawingsModel';
import { SAME_HAND_COPY, tileStyleView, type TileStyleView } from '../style/sameHandModel';
import { BookLayoutRow, BookRhythm } from './BookLayoutRow';
import { PageDesignRow } from './PageDesignEntry';
import { PlanProgress } from './PlanProgress';
import { EmptyHint, GhostButton, IconButton, InlineField, PrimaryButton, RenderOverlay, Segmented, SectionTitle, StatusChip, Surface, SwitchRow, cx, drawButtonFor, useClickGuard } from './ui';

// ── Density ──────────────────────────────────────────────────────────────────

/** Fix one panel (docs/features/pro-edit.md § Fix one panel): the pick layer and its quick fixes load on first use. */
const PanelPickLayer = React.lazy(() => import('../layout/PanelPickLayer'));
// VIS-2: the Redraw tray (lazy; it loads only once some page is drawn).
const RedrawTray = React.lazy(() => import('../layout/direct/RedrawTray'));
// The Layout sheet (LAY-1, page-compositions.md): every layout this page can take, free; loads on first open.
const LayoutSheet = React.lazy(() => import('../layout/LayoutSheet'));
// Drawn to the layout (LAY-2): the page's notice after a drawing into cells (loose / off); loads when a page has one.
const CellsNotice = React.lazy(() => import('../layout/CellsNotice'));

/** '1' = large cards, '2' = compact cards (two columns on a phone). mobile.md §3.1. */
export type PagesDensity = '1' | '2';
export const DENSITY_KEY = 'cs.pages.cols';

const GRID: Record<PagesDensity, string> = {
  '1': 'grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr))]',
  // 2 × 128 + gap fits a 320 px phone's content width (288 px); 360 px phones get two roomy columns.
  '2': 'grid items-start gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,128px),1fr))]'
};

export const readDensity = (fallback: PagesDensity): PagesDensity => {
  try {
    const v = globalThis.localStorage?.getItem(DENSITY_KEY);
    return v === '1' || v === '2' ? v : fallback;
  } catch {
    return fallback;
  }
};

const storeDensity = (v: PagesDensity) => {
  try {
    globalThis.localStorage?.setItem(DENSITY_KEY, v);
  } catch {
    /* private mode: the choice holds for this visit */
  }
};

// ── Shared bits ──────────────────────────────────────────────────────────────

/** The card a press or a menu button belongs to (the clip menu anchors to the whole card). */
const cardOf = (el: EventTarget | null): Element | null => {
  const node = el as Element | null;
  return (typeof node?.closest === 'function' ? node.closest('article') : null) ?? node ?? null;
};

/** A text field (typing, selecting, pasting): its own long-press / right-click menu must win. */
const TEXT_TARGET = 'textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';

/**
 * The card's long-press / right-click / Shift+F10 handlers, limited to the card's OWN DOM: React
 * bubbles events out of portals (the versions dialog opened from a card), and a press-and-hold or a
 * right-click in a text field (the cover title) must keep the platform's text menu.
 */
const cardPress = (press: LongPressHandlers): LongPressHandlers => {
  const ours = (e: React.SyntheticEvent) => {
    const t = e.target as Node | null;
    const host = e.currentTarget as Node | null;
    if (!t || !host || typeof host.contains !== 'function' || !host.contains(t)) return false;
    const el = t as Element;
    return !(typeof el.closest === 'function' && el.closest(TEXT_TARGET));
  };
  return {
    ...press,
    onPointerDown: (e) => {
      if (ours(e)) press.onPointerDown(e);
    },
    onContextMenu: (e) => {
      if (ours(e)) press.onContextMenu(e);
    },
    onKeyDown: (e) => {
      if (ours(e)) press.onKeyDown(e);
    }
  };
};

/** A price shown NEXT TO its button (so long usage wording never squeezes the label). */
const PriceNote: React.FC<{ id: string; children: React.ReactNode; className?: string }> = ({ id, children, className }) => (
  <span id={id} className={cx('min-w-0 text-[11px] leading-snug tabular-nums text-[var(--ds-muted)] [overflow-wrap:anywhere]', className)}>
    {children}
  </span>
);

/** In place of a draw button and its price while the approval above holds that spend (muted, no price, no colour). */
const WAITING_FOR_OK = 'Waiting for your OK above';
const WaitingNote: React.FC<{ header?: boolean }> = ({ header }) => (
  <span className={cx('min-w-0 leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]', header ? 'text-[12px]' : 'text-[11px]')}>{WAITING_FOR_OK}</span>
);

/**
 * What an open page-render approval would draw: the pages and the cover its own run picks (the quote's targets, the
 * rule the server's run uses), or null while none is open. Those cards print no price and no draw button of their own,
 * because the approval's banner already prices that spend: one price per spend.
 */
const pageGateTargets = (doc: ComicDoc): { pageIds: ReadonlySet<string>; cover: boolean } | null => {
  const gate = openPageRenderGate(doc);
  if (gate?.action.type !== 'render_pages') return null;
  const a = gate.action;
  // Who pays changes no target, so no payer is read here.
  // Targets only (which pages and the cover), never a price: the approval's own banner prices this spend.
  const q = quoteRenderPages(doc, { pageIds: a.pageIds, force: a.force, includeCover: a.includeCover, byok: false, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
  return { pageIds: new Set(q.pageIds), cover: q.cover };
};

/** A free re-shape of art drawn at the wrong aspect (software, never billed). */
const FitButton: React.FC<{ studio: StudioController; target: RenderTarget; want: string; disabled?: boolean; short?: boolean }> = ({ studio, target, want, disabled, short }) => {
  const { busyKey, fire } = useClickGuard(3000);
  return (
    <GhostButton
      size="xs"
      busy={busyKey === 'fit'}
      disabled={disabled}
      onClick={() => fire('fit', () => studio.act({ type: 'fit_render', target, mode: 'auto' }))}
      title={`Re-fit the art to ${want} by padding or cropping — free, done by the editor`}
      // Compact cards (two columns on a 320 px phone) get the short label; the name stays complete.
      aria-label={short ? `Fit to ${want} · Free` : undefined}
      className="max-w-full"
    >
      <Crop className="h-3 w-3 shrink-0" aria-hidden /> {short ? 'Fit' : `Fit to ${want}`} <span className="font-normal text-[var(--ds-muted)]">· Free</span>
    </GhostButton>
  );
};

// ── Same hand (style-from-drawings.md § Same hand) ───────────────────────────

/**
 * The tile's word for a page the style check read: "Same hand" or "Drifting", a word plus an icon, never colour alone.
 * It sits in the header, away from every price and draw button. Compact cards (a phone's two columns) show it too,
 * truncated before the page's title is; their drift note and Redraw closer open from "What drifted" below the art.
 */
const StyleWord: React.FC<{ view: TileStyleView; compact: boolean }> = ({ view, compact }) => {
  const same = view.state === 'same';
  const Icon = same ? CircleCheck : CircleAlert;
  return (
    <span
      data-slot="page-style-word"
      data-state={view.state}
      className={cx('inline-flex min-w-0 items-center gap-1 text-[11px] font-medium leading-4', compact ? 'max-w-[60%]' : 'shrink-0', STATUS_INK[same ? 'healthy' : 'attention'])}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">{view.word}</span>
    </span>
  );
};

// ── Page card ────────────────────────────────────────────────────────────────

export const PageCard: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  selected: boolean;
  onToggleSelect: () => void;
  byok: boolean;
  cost?: CostFormat;
  compact?: boolean;
  rating?: ContentRating;
  /** Open the clip menu anchored at this card. */
  onMenu?: (anchor: Element | null) => void;
  /** This page is in the open page-render approval (default: worked out from `doc.gate`). */
  waiting?: boolean;
}> = ({ studio, doc, page, selected, onToggleSelect, byok, cost: costProp, compact = false, rating: ratingProp, onMenu, waiting: waitingProp }) => {
  const waiting = waitingProp ?? !!pageGateTargets(doc)?.pageIds.has(page.id);
  const DrawButton = drawButtonFor(doc);
  const fallbackCost = useCostFormat(studio.caps);
  const cost = costProp ?? fallbackCost;
  // The person's PriceBook: this card's prices are the ones the approval and the run use.
  const prices = useStudioPrices(studio);
  const rating = ratingProp ?? effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const status = pageVisualStatus(doc, page);
  const [showScript, setShowScript] = useState(false);
  const [reviewContinuity, setReviewContinuity] = useState(false);
  const { busyKey, fire } = useClickGuard();
  const asset = page.render.asset;
  const blocked = !!asset && !canServeToOwner(asset);
  // Grids use the ≤ 480w variant (contract §13.4); a blocked image is never even signed.
  const thumbW = variantCssWidth(THUMB_MAX_W);
  const imageUrl = blocked ? undefined : studio.urlFor(asset, { width: thumbW });
  const drawn = hasImage(page.render);
  const busy = isBusy(page.render);
  // Your drawings (COMIC_STYLE_SAMPLES): how many of the person's drawings in Style this version carried (refPaths).
  const fromDrawings = pageDrawingsCount(doc, page, studio.caps);
  // Same hand (§ Same hand): the check's word for a drawn page, its drift note, and in Exactly an ink "Redraw closer"
  // (the page drawn again with what drifted named; never automatic). Inspired keeps the words only.
  const styleView = tileStyleView(doc, page, styleSamplesOn(studio.caps), { byok, ...(prices ? { prices } : {}) });
  // Compact cards: the drift note and Redraw closer open from a "What drifted" disclosure (never hidden for good).
  const [driftOpen, setDriftOpen] = useState(false);
  // The page's own id (one card per page): no generated id, so a board without the check renders exactly as before.
  const driftId = `style-drift-${page.id}`;
  const spec = jobModel(doc, 'page');
  // The page and any sheets it still needs (the server draws and bills those first): one price for every way in.
  const price = pageDrawUsd(doc, page.id, byok, prices);
  // "Redraw safer" is the same forced page render (the server prices it the same), worded for THIS user (governed users
  // read usage, never dollars).
  const saferPrice = cost.quote(price);
  const target: RenderTarget = { kind: 'page', id: page.id };
  // Each draw carries the price its button shows: a fresh price past it opens Approve instead of spending.
  const render = (safe = false) =>
    fire('render', () => studio.act({ type: 'render_pages', pageIds: [page.id], force: true, ...(safe ? { safe: true } : {}), quotedUsd: price }));
  const open = () => studio.openPage(page.id);
  // Pro editor flag on (PE-SHELL; master plan §2.2 Entry): "Edit lettering" opens the same editor on the lettering, with
  // the first balloon in reading order selected so its lettering panel is open (Select tool). Overlay lettering only.
  const firstLine = page.panels.flatMap((p) => p.lines).find((l) => l.text.trim());
  const letteringEntry = proEditorV2On(studio.caps) && !compact && drawn && !blocked && doc.format.lettering === 'overlay' && !!firstLine;
  const openLettering = () => {
    if (!firstLine) return;
    // The editor opens on the Select tool (its default) with this balloon selected ("Show me" path).
    studio.setSelection({ pageId: page.id, lineIds: [firstLine.id], surface: 'page_editor' });
    studio.openPage(page.id);
  };
  const scriptView = !compact && (status === 'planned' || status === 'empty' || (drawn && showScript));
  // "Change a panel" (VIS-1): a target over every panel of the art; one tap opens that panel's Panel sheet (camera, mood,
  // people and the quick fixes; any drawn, servable page card; on a phone's compact card it opens as a bottom sheet).
  const [picking, setPicking] = useState(false);
  const canPick = drawn && !blocked && !waiting && !scriptView && page.panels.length > 0;
  // Open pick mode stays through a fix's drawing (its sheet says "Fixing panel 2"); it never starts on a busy page.
  const pickOn = picking && canPick;
  // Its own prefix: an id that starts with the card's would read as another page card (`[id^="board-page-card-"]`).
  const pickToggleId = `change-a-panel-${page.id}`;
  // Escape on a target: focus goes back to the toggle (still there: open pick mode keeps it) before the layer unmounts.
  const closePick = () => {
    document.getElementById(pickToggleId)?.focus({ preventScroll: true });
    setPicking(false);
  };
  // "Layout" (composed books, where composed pages are on): the Layout sheet for this page. A drawn page previews and
  // redraws to a new layout; a drawn page made editable re-crops into another layout with its panel count, free (LAY-2);
  // a page whose frames were placed by hand on no drawing keeps them (no button).
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layoutAnchor = useRef<HTMLSpanElement>(null);
  const composedOn = composedLayoutsOn(studio.caps);
  const canLayout = isComposed(doc) && composedOn && page.panels.length > 0 && (artModeOf(page) !== 'panels' || drawn) && !waiting && !busy && !blocked;
  // "Make panels editable" (free, everyone): a drawn page shown as one picture becomes its panels, looking the same.
  const editable = !waiting && !blocked ? makeEditableView(doc, page) : null;
  // Drawn to the layout: the page's word after a drawing into cells (loose: a panel cropped tight; off: as drawn).
  const cellsNotice = !waiting && !blocked && !!cellsNoticeView(page, studio.caps);
  // The page's layout and why, in words anyone can read (not only on hover), before it is drawn and after.
  const layoutCaption = !compact && isComposed(doc) ? layoutCaptionOf(doc, page, layoutAudienceOf(doc, studio.caps)) : null;
  const mismatch = drawn && !blocked ? aspectMismatch(doc, asset) : null;
  const priceId = `price-${page.id}`;
  const press = cardPress(useLongPress({ onLongPress: (info) => onMenu?.(cardOf(info.target)), disabled: !onMenu }));
  const chapterTitle = page.chapterTitle ? `Page ${page.n} · ${page.chapterTitle}` : undefined;
  // Large cards: a 44 px tap zone around a small visual box in the header (mobile.md §3.1). Compact cards (two
  // columns on a 320 px phone): the box sits over the art's top corner, so the title is not squeezed to "Pa…";
  // its 44 px touch zone is an ::after that reaches past the art's edge, not a box over a third of the page.
  const select = (
    <label
      className={
        compact
          ? cx('absolute left-1 top-1 grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', SWITCH_HIT_AREA)
          : '-ml-1 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11'
      }
      data-testid={compact ? 'page-select' : undefined}
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={onToggleSelect}
        disabled={!page.panels.length}
        aria-label={`Select page ${page.n}`}
        className="h-3.5 w-3.5 accent-[var(--ds-accent)] coarse:h-5 coarse:w-5"
      />
    </label>
  );
  const withCompactSelect = (artBox: React.ReactElement) =>
    compact ? (
      <div className="relative">
        {artBox}
        {select}
      </div>
    ) : (
      artBox
    );

  const art = (
    <ComicPageView
      doc={doc}
      page={page}
      imageUrl={imageUrl}
      srcWidth={blocked ? undefined : () => imageUrl}
      urlForPath={(path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined)}
      alt={`Page ${page.n}`}
      className={pickOn ? 'isolate' : undefined}
      overlay={
        <RenderOverlay
          status={status}
          since={page.render.updatedAt}
          render={page.render}
          label={`Page ${page.n}`}
          model={renderModelNickname(doc, busy ? undefined : page.render, 'page')}
          typicalSec={spec.latencySec}
          error={page.render.error}
          overImage={drawn && !!imageUrl}
          staleLabel="Out of date — re-render"
          compact
        />
      }
    >
      <CellsSweep doc={doc} page={page} caps={studio.caps} />
      {pickOn && (
        <Suspense fallback={null}>
          <PanelPickLayer studio={studio} page={page} byok={byok} {...(prices ? { prices } : {})} compact={compact} onClose={closePick} />
        </Suspense>
      )}
    </ComicPageView>
  );

  return (
    <Surface
      as="article"
      id={pageCardId(page.id)}
      aria-label={`Page ${page.n}`}
      data-testid="page-card"
      data-status={status}
      data-density={compact ? 'compact' : 'large'}
      {...press}
      className={cx('no-callout flex min-w-0 flex-col', compact ? 'p-1.5' : 'p-2.5', selected && 'ring-2 ring-[var(--ds-accent)] ring-offset-1 ring-offset-[var(--ds-canvas)]')}
    >
      <header className={cx('mb-1.5 flex min-w-0 items-center gap-1 px-0.5', compact && '[container-type:inline-size]')}>
        {!compact && select}
        {compact ? (
          // "PAGE 12" as an overline where the card has room, "P12" where it has not; read as "Page 12" either way.
          <h4 className={cx('min-w-0 flex-1 truncate', OVERLINE)} title={chapterTitle ?? `Page ${page.n}`}>
            <span aria-hidden="true" className="[@container(min-width:6.5rem)]:hidden" data-testid="page-short-title">P{page.n}</span>
            <span className="sr-only [@container(min-width:6.5rem)]:not-sr-only">Page {page.n}</span>
          </h4>
        ) : (
          <h4 className="min-w-0 truncate text-[13px] font-semibold text-[var(--ds-ink)]" title={chapterTitle}>
            Page {page.n}
          </h4>
        )}
        {!compact && <StatusChip status={status} label={status === 'stale' ? 'Out of date' : undefined} className="shrink-0" />}
        {styleView && <StyleWord view={styleView} compact={compact} />}
        <span className="ml-auto flex shrink-0 items-center">
          {drawn && !compact && (
            <IconButton size="sm" label={showScript ? 'Show the art' : 'Show the script'} onClick={() => setShowScript((v) => !v)}>
              {showScript ? <ImageIcon className="h-3.5 w-3.5" /> : <ScrollText className="h-3.5 w-3.5" />}
            </IconButton>
          )}
          {onMenu && (
            // Compact: the ⋯ is the header's only button, so it keeps its small box and a 44 px ::after takes taps.
            <IconButton size="sm" hit={compact ? 'overlay' : 'box'} label={`Page ${page.n} actions`} aria-haspopup="menu" onClick={(e) => onMenu(cardOf(e.currentTarget))}>
              <MoreHorizontal className="h-3.5 w-3.5" />
            </IconButton>
          )}
        </span>
      </header>

      {scriptView ? (
        // Same footprint as the drawn page (rows stay aligned); long scripts scroll under a fade.
        <div
          className="max-h-[480px] overflow-y-auto overscroll-contain rounded-xl border border-dashed border-[var(--ds-hairline)] bg-[var(--ds-well)] p-3 pb-7 [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]"
          style={{ aspectRatio: String(pageAspectOf(doc, page)) }}
          tabIndex={0}
          aria-label={`Page ${page.n} script`}
        >
          <PageScript doc={doc} page={page} dense />
        </div>
      ) : (
        // A pointer shortcut into the editor; keyboard and screen-reader users have the Edit button
        // below (no nested interactive content, no name that hides the page's own text). Compact: the select box
        // follows the art (a sibling, so its taps never open the editor); `isolate` keeps the art's own layers under it.
        withCompactSelect(
          <div onClick={open} className={cx('relative block w-full cursor-pointer overflow-hidden rounded-xl border border-[var(--ds-hairline)]', compact && 'isolate')} data-testid="page-art">
            {blocked ? (
              <div className="relative w-full" style={{ aspectRatio: String(pageAspectOf(doc, page)) }}>
                <div className="absolute inset-0">
                  <SafetyVeil
                    asset={asset}
                    rating={rating}
                    onRedrawSafer={() => render(true)}
                    redrawPrice={saferPrice}
                    onCheckAgain={() => void studio.act({ type: 'safety_recheck', target })}
                  >
                    {null}
                  </SafetyVeil>
                </div>
              </div>
            ) : (
              <SafetyVeil
                asset={asset}
                rating={rating}
                onRedrawSafer={() => render(true)}
                redrawPrice={saferPrice}
                onCheckAgain={() => void studio.act({ type: 'safety_recheck', target })}
                onChangeRating={() => studio.setTab('story')}
              >
                {art}
              </SafetyVeil>
            )}
            {mismatch && (
              // Compact: the top-left corner holds the select box, so the shape note takes the other corner.
              <span className={cx('pointer-events-none absolute', compact ? 'right-1.5' : 'left-1.5', 'top-1.5 z-[4]', compact ? 'max-w-[calc(100%-2.75rem)]' : 'max-w-[calc(100%-0.75rem)]')}>
                <FrameBadge tone="warn" title={`This art came back ${mismatch.got}; the book's pages are ${mismatch.want}.`}>
                  {mismatch.got} · book is {mismatch.want}
                </FrameBadge>
              </span>
            )}
          </div>
        )
      )}

      {status === 'ready' && page.render.error && !compact && (
        <p className={cx('mt-1.5 px-0.5 text-[11px] [overflow-wrap:anywhere]', TONE_TEXT.warning)}>{page.render.error}</p>
      )}
      {cellsNotice && (
        <Suspense fallback={null}>
          <CellsNotice studio={studio} pageId={page.id} byok={byok} {...(prices ? { prices } : {})} compact={compact} className={compact ? 'mt-1.5' : 'mt-1.5 px-0.5'} />
        </Suspense>
      )}

      <footer className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 px-0.5">
        {!scriptView && !compact && page.summary && <p className="mb-1 line-clamp-2 w-full text-[12px] leading-snug text-[var(--ds-muted)]">{page.summary}</p>}
        {layoutCaption && (
          <p data-line="layout" title={layoutCaption} className={cx('mb-1 w-full text-[11.5px] leading-snug text-[var(--ds-muted)]', TWO_LINE_TEXT)}>
            {layoutCaption}
          </p>
        )}
        {!compact && fromDrawings > 0 && (
          <p data-line="drawings" className="mb-1 flex w-full items-center gap-1 text-[11.5px] leading-snug text-[var(--ds-muted)]">
            <PenLine className="h-3 w-3 shrink-0" aria-hidden />
            {DRAWINGS_COPY.pagesLine(fromDrawings)}
          </p>
        )}
        {compact && styleView?.note && (
          <GhostButton size="xs" aria-expanded={driftOpen} aria-controls={driftId} onClick={() => setDriftOpen((v) => !v)} data-testid="what-drifted">
            {SAME_HAND_COPY.whatDrifted}
            <ChevronDown className={cx('h-3 w-3 shrink-0', driftOpen && 'rotate-180')} aria-hidden />
          </GhostButton>
        )}
        {styleView?.note && (!compact || driftOpen) && (
          <div id={driftId} data-line="style" className="mb-1 flex w-full min-w-0 flex-col items-start gap-1">
            <p className="m-0 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{styleView.note}</p>
            {styleView.redraw && !waiting && (
              <GhostButton
                size="xs"
                busy={busyKey === 'closer'}
                onClick={() => fire('closer', () => studio.act(styleView.redraw!.action))}
                aria-label={`${SAME_HAND_COPY.redrawCloser} on page ${page.n}, ${cost.quote(styleView.redraw.usd)}`}
                className="max-w-full"
                data-testid="redraw-closer"
              >
                <RotateCcw className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{SAME_HAND_COPY.redrawCloser}</span>{' '}
                <span className="font-normal tabular-nums text-[var(--ds-muted)]">· {cost.quote(styleView.redraw.usd)}</span>
              </GhostButton>
            )}
          </div>
        )}
        {waiting ? (
          // The approval above draws this page and prices it once, there.
          <WaitingNote />
        ) : status === 'failed' ? (
          <DrawButton size="xs" busy={busyKey === 'render'} onClick={() => render()} aria-describedby={priceId}>
            <RotateCcw className="h-3 w-3" aria-hidden /> Retry
          </DrawButton>
        ) : status === 'stale' ? (
          <DrawButton size="xs" busy={busyKey === 'render'} onClick={() => render()} aria-describedby={priceId}>
            Re-render
          </DrawButton>
        ) : status === 'planned' ? (
          <GhostButton size="xs" busy={busyKey === 'render'} onClick={() => render()} aria-describedby={priceId}>
            Render
          </GhostButton>
        ) : status === 'ready' && !compact ? (
          <GhostButton size="xs" busy={busyKey === 'render'} onClick={() => render()} aria-describedby={priceId} title="Draw this page again from its script">
            Re-render
          </GhostButton>
        ) : null}
        {!waiting && (status === 'failed' || status === 'stale' || status === 'planned' || (status === 'ready' && !compact)) && <PriceNote id={priceId}>{cost.quote(price)}</PriceNote>}
        {mismatch && <FitButton studio={studio} target={target} want={mismatch.want} disabled={busy} short={compact} />}
        {!compact && <VersionsButton studio={studio} target={target} label={`Page ${page.n}`} />}
        {canPick && (pickOn || !busy) && (
          <GhostButton id={pickToggleId} size="xs" aria-pressed={pickOn} onClick={() => setPicking((v) => !v)} data-testid="change-a-panel" aria-label={pickOn ? `Done changing panels on page ${page.n}` : `Change a panel on page ${page.n}`}>
            {pickOn ? 'Done' : 'Change a panel'}
          </GhostButton>
        )}
        {editable && !compact && !scriptView && (
          <GhostButton
            size="xs"
            busy={busyKey === 'panels'}
            disabled={editable.disabled}
            title={editable.reason ?? editable.hint}
            aria-label={`${MAKE_EDITABLE} on page ${page.n}, free`}
            onClick={() => fire('panels', () => studio.act({ type: 'panelize_page', pageId: page.id }))}
            data-testid="make-editable"
          >
            <LayoutGrid className="h-3 w-3" aria-hidden /> {MAKE_EDITABLE}
          </GhostButton>
        )}
        {canLayout && (
          <span ref={layoutAnchor} className="inline-flex">
            <GhostButton size="xs" aria-haspopup="dialog" aria-expanded={layoutOpen} aria-label={`Layout for page ${page.n}`} onClick={() => setLayoutOpen(true)} data-testid="page-layout">
              Layout
            </GhostButton>
          </span>
        )}
        <GhostButton size="xs" aria-haspopup="dialog" aria-label={`Review continuity on page ${page.n}`} onClick={() => setReviewContinuity(true)}>Continuity</GhostButton>
        {letteringEntry && (
          <GhostButton size="xs" onClick={openLettering} aria-label={`Edit lettering on page ${page.n}`} className="ml-auto" data-testid="edit-lettering">
            Edit lettering
          </GhostButton>
        )}
        <GhostButton size="xs" onClick={open} aria-label={`${drawn ? 'Edit' : 'Open'} page ${page.n}`} className={compact || letteringEntry ? '' : 'ml-auto'}>
          {drawn ? 'Edit' : 'Open'}
        </GhostButton>
      </footer>
      {reviewContinuity && <ContinuityReview key={`${doc.id}/${page.id}`} studio={studio} doc={doc} page={page} onClose={() => setReviewContinuity(false)} />}
      {layoutOpen && canLayout && (
        <Suspense fallback={null}>
          <LayoutSheet open onClose={() => setLayoutOpen(false)} anchorRef={layoutAnchor} studio={studio} pageId={page.id} byok={byok} {...(prices ? { prices } : {})} />
        </Suspense>
      )}
    </Surface>
  );
};

// ── Cover ────────────────────────────────────────────────────────────────────

export const CoverCard: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  cost?: CostFormat;
  rating?: ContentRating;
  compact?: boolean;
  onMenu?: (anchor: Element | null) => void;
  /** Controlled "Cover text" disclosure (the clip menu's "Cover title & tagline" opens it). */
  textOpen?: boolean;
  onTextOpenChange?: (open: boolean) => void;
  /** The open page-render approval also draws the cover (default: worked out from `doc.gate`). */
  waiting?: boolean;
}> = ({ studio, doc, byok, cost: costProp, rating: ratingProp, compact = false, onMenu, textOpen, onTextOpenChange, waiting: waitingProp }) => {
  const waiting = waitingProp ?? !!pageGateTargets(doc)?.cover;
  const fallbackCost = useCostFormat(studio.caps);
  const cost = costProp ?? fallbackCost;
  const prices = useStudioPrices(studio);
  const rating = ratingProp ?? effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const render = doc.cover.render;
  const status = render.status === 'none' ? 'planned' : sheetVisualStatus(render);
  const { busyKey, fire } = useClickGuard();
  const [ownDetails, setOwnDetails] = useState(false);
  const details = textOpen ?? ownDetails;
  const setDetails = (v: boolean) => (onTextOpenChange ? onTextOpenChange(v) : setOwnDetails(v));
  const a = render.asset;
  const src = frameSources(studio.urlFor, a, { sizes: '(max-width: 640px) 50vw, 260px' });
  const aspect = a?.w && a?.h ? a.w / a.h : aspectNumber(doc.format.pageAspect);
  const price = estimateOne(doc, 'cover', byok, 1, prices).usd;
  const spec = jobModel(doc, 'cover');
  const saferUsd = redrawPrice(doc, 'cover', byok, prices);
  const design = (safe = false) => fire('cover', () => studio.act({ type: 'render_cover', ...(safe ? { safe: true } : {}), quotedUsd: safe ? saferUsd : price }));
  const drawn = hasImage(render);
  const title = doc.cover.title || doc.brief.title;
  const mismatch = drawn && a && canServeToOwner(a) ? aspectMismatch(doc, a) : null;
  const priceId = 'price-cover';
  const press = cardPress(useLongPress({ onLongPress: (info) => onMenu?.(cardOf(info.target)), disabled: !onMenu }));

  return (
    <Surface
      as="article"
      id={COVER_CARD_ID}
      aria-label="Cover"
      data-testid="cover-card"
      data-status={status}
      {...press}
      className={cx('no-callout flex min-w-0 flex-col', compact ? 'p-1.5' : 'p-2.5')}
    >
      <header className="mb-1.5 flex min-w-0 items-center gap-2 px-0.5">
        <BookImage className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
        <h4 className="min-w-0 truncate text-[13px] font-semibold text-[var(--ds-ink)]">Cover</h4>
        {status !== 'planned' && !compact && <StatusChip status={status} className="shrink-0" />}
        {onMenu && (
          <IconButton size="sm" className="ml-auto" label="Cover actions" aria-haspopup="menu" onClick={(e) => onMenu(cardOf(e.currentTarget))}>
            <MoreHorizontal className="h-3.5 w-3.5" />
          </IconButton>
        )}
      </header>
      <ImageFrame
        url={src.url}
        srcSet={src.srcSet}
        sizes={src.sizes}
        heavy={src.heavy}
        aspect={aspect}
        alt={`Cover of ${title}`}
        render={render}
        tone="paper"
        onArt={<CoverTitleLayer doc={doc} aspect={aspect} />}
        safety={{
          rating,
          onRedrawSafer: () => design(true),
          redrawPrice: cost.quote(saferUsd),
          onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'cover' } }),
          onChangeRating: () => studio.setTab('story')
        }}
        badges={
          mismatch ? (
            <FrameBadge tone="warn" title={`This art came back ${mismatch.got}; the book's pages are ${mismatch.want}.`}>
              {mismatch.got} · book is {mismatch.want}
            </FrameBadge>
          ) : undefined
        }
        placeholder={
          <div className="flex h-full flex-col items-center justify-center gap-2 border-2 border-dashed border-[var(--ds-hairline)] bg-[var(--ds-well)] p-4 text-center">
            <p className="line-clamp-3 text-[15px] font-semibold leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{title}</p>
            {doc.cover.tagline && !compact && <p className="line-clamp-2 text-[12px] text-[var(--ds-muted)]">{doc.cover.tagline}</p>}
            {!compact && (
              <p className="mt-1 text-[11px] text-[var(--ds-muted)]">
                {doc.cover.lettering === 'overlay' ? 'The title is typed over the art, so you can change it for free.' : 'The cover is drawn with the title lettered in.'}
              </p>
            )}
          </div>
        }
        overlay={
          <RenderOverlay
            status={status}
            since={render.updatedAt}
            render={render}
            label="Cover"
            model={renderModelNickname(doc, isBusy(render) ? undefined : render, 'cover')}
            typicalSec={spec.latencySec}
            error={render.error}
            onRetry={() => design()}
            overImage={drawn && !!src.url}
            compact
          />
        }
      />
      <footer className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 px-0.5">
        {waiting ? (
          // The approval above draws the cover too and prices it once, there.
          <WaitingNote />
        ) : (
          <>
            <GhostButton size="xs" busy={busyKey === 'cover'} disabled={isBusy(render)} onClick={() => design()} aria-describedby={priceId}>
              <Sparkles className={cx('h-3 w-3', !drawn && 'text-[var(--ds-accent)]')} aria-hidden /> {drawn ? 'Redesign' : 'Design cover'}
            </GhostButton>
            <PriceNote id={priceId}>{cost.quote(price)}</PriceNote>
          </>
        )}
        {mismatch && <FitButton studio={studio} target={{ kind: 'cover' }} want={mismatch.want} disabled={isBusy(render)} short={compact} />}
        {!compact && <VersionsButton studio={studio} target={{ kind: 'cover' }} label="Cover" />}
        {!compact && (
          <GhostButton size="xs" onClick={() => setDetails(!details)} aria-expanded={details}>
            Cover text {details ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
          </GhostButton>
        )}
      </footer>
      {details && (
        <div className="mt-2 space-y-1 rounded-xl bg-[var(--ds-well)] p-2">
          <InlineField
            label="Title on the cover"
            showLabel
            multiline
            rows={1}
            submitOnEnter
            value={doc.cover.title || ''}
            placeholder={doc.brief.title}
            maxLength={200}
            onCommit={(v) => void studio.patch([{ op: 'cover', patch: { title: v } }])}
          />
          <InlineField
            label="Tagline"
            showLabel
            multiline
            rows={1}
            submitOnEnter
            value={doc.cover.tagline || ''}
            placeholder="A short line under the title"
            maxLength={200}
            onCommit={(v) => void studio.patch([{ op: 'cover', patch: { tagline: v } }])}
          />
          <InlineField
            label="Cover direction"
            showLabel
            multiline
            value={doc.cover.direction || ''}
            placeholder="What the cover shows (default: the story’s key moment with the leads)"
            onCommit={(v) => void studio.patch([{ op: 'cover', patch: { direction: v } }])}
          />
        </div>
      )}
    </Surface>
  );
};

// ── Header ───────────────────────────────────────────────────────────────────

const PlanHeader: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  cost: CostFormat;
  selected: Set<string>;
  clearSelection: () => void;
  density: PagesDensity;
  onDensity: (d: PagesDensity) => void;
}> = ({ studio, doc, byok, cost, selected, clearSelection, density, onDensity }) => {
  const { busyKey, fire } = useClickGuard(3000);
  const [includeCover, setIncludeCover] = useState(false);
  // Quoted exactly as the server's gate quotes this "Render all": the same targets (overfull pages held back, as its
  // plan check holds them back), the same estimate, the same PriceBook.
  const prices = useStudioPrices(studio);
  const quote = quoteRenderPages(doc, { includeCover, byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {}, ...(prices ? { prices } : {}) });
  const chosen = estimateDraw(doc, pagesForIds(doc, selected), byok, prices);
  const drawing = doc.pages.filter((p) => isBusy(p.render)).length;
  const drawn = doc.pages.filter((p) => pageVisualStatus(doc, p) === 'ready').length;
  const panels = totalPanels(doc);
  const draft = doc.planStatus !== 'approved';
  // While an approval is open its Approve is the screen's one primary action, so drawing everything (or a selection)
  // steps back.
  const DrawButton = drawButtonFor(doc);
  // A page-render approval open in the banner above IS this spend: its price is shown once, there. The draw-all, its
  // price and its cover option wait (one muted line instead), and so does Render selected with its price; all of them
  // come back as soon as the approval closes.
  const waitingForOk = !!pageGateTargets(doc);
  const coverOffer = coverNeedsDraw(doc) && !isBusy(doc.cover.render);
  const toDraw = quote.pageIds.length;
  const what = [plural(toDraw, 'page'), quote.sheetIds.length ? plural(quote.sheetIds.length, 'character sheet') : '', quote.cover ? 'the cover' : ''].filter(Boolean).join(' + ');
  // Pages the plan check leaves out of this Render all: said in words beside the price (which leaves them out too),
  // and the label counts what it draws instead of "all" / "remaining".
  const held = heldBackPages(doc, quote.heldBackIds);
  const drawLabel = held.pages.length
    ? `${draft ? 'Approve & render' : 'Render'} ${plural(toDraw, 'page')}`
    : draft
      ? 'Approve & render all'
      : `Render ${toDraw === doc.pages.length ? 'all' : `remaining ${toDraw}`}`;

  return (
    <div className="space-y-2" data-pages-header>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">
            {draft ? 'Plan draft — review the scripts, then render' : `${drawn} of ${plural(doc.pages.length, 'page')} drawn`}
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">
            {plural(doc.pages.length, 'page')} · {plural(panels, 'panel')}
            {draft ? ' · nothing is drawn until you approve' : ''}
            {drawing ? ` · drawing ${drawing} now` : ''}
            {` · ${quote.model}${byok ? ' · your key' : ''}`}
          </p>
        </div>
        <Segmented<PagesDensity>
          label="Card size"
          size="xs"
          value={density}
          onChange={onDensity}
          options={[
            { value: '1', label: 'Large', title: 'Large cards with scripts and versions' },
            { value: '2', label: 'Compact', title: 'Small cards — see more pages at once' }
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {waitingForOk ? (
          <WaitingNote header />
        ) : toDraw > 0 ? (
          <>
            <DrawButton
              size="sm"
              busy={busyKey === 'all'}
              onClick={() => fire('all', () => studio.act({ type: 'render_pages', ...(quote.cover ? { includeCover: true } : {}), quotedUsd: quote.usd }))}
              title={what}
              aria-describedby="pages-draw-all-price"
            >
              {drawLabel}
            </DrawButton>
            <PriceNote id="pages-draw-all-price">
              {cost.quote(quote.usd)} · {what}
              {held.sentence ? ` · ${held.sentence.charAt(0).toLowerCase()}${held.sentence.slice(1)}` : ''}
            </PriceNote>
          </>
        ) : held.pages.length ? (
          <HeldBackNote
            doc={doc}
            ids={quote.heldBackIds}
            onOpenPage={(id) => studio.openPage(id)}
            onFix={(ops, label) => fire('fit', () => studio.patch(ops, { label }))}
          />
        ) : null}
        {draft && (
          <GhostButton size="sm" busy={busyKey === 'approve'} onClick={() => fire('approve', () => studio.act({ type: 'approve_plan' }))}>
            Approve plan only
          </GhostButton>
        )}
        {storyboardOffered(doc) && (
          // dr-storyboard: every planned page in the real reader before it is drawn (free).
          <GhostButton
            size="sm"
            title="Read every planned page in the reader before it is drawn. Free."
            data-action="read-plan"
            onClick={() => studio.runClientAction({ type: 'open_reader', storyboard: true })}
          >
            <LayoutTemplate className="h-3.5 w-3.5" aria-hidden /> Read the plan
          </GhostButton>
        )}
        {drawn > 0 && drawn === doc.pages.length && (
          <GhostButton size="sm" onClick={() => studio.setTab('read')}>
            <BookOpen className="h-3.5 w-3.5" aria-hidden /> Read the comic
          </GhostButton>
        )}
      </div>
      {!waitingForOk && toDraw > 0 && coverOffer && (
        <label className="flex min-h-[36px] w-fit max-w-full cursor-pointer items-center gap-2 rounded-xl px-1 text-[12.5px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] coarse:min-h-[44px]">
          <input type="checkbox" checked={includeCover} onChange={(e) => setIncludeCover(e.target.checked)} className="h-3.5 w-3.5 shrink-0 accent-[var(--ds-accent)] coarse:h-5 coarse:w-5" />
          <span className="min-w-0">
            Include the cover <span className="text-[var(--ds-muted)]">({cost.quote(estimateOne(doc, 'cover', byok, 1, prices).usd)})</span>
          </span>
        </label>
      )}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--ds-well)] px-3 py-2" role="region" aria-label="Selected pages">
          <span className="text-[12px] font-medium text-[var(--ds-ink)]">{plural(selected.size, 'page')} selected</span>
          {waitingForOk ? (
            // A second page render (and its price) waits while the approval above is open; Clear still works.
            <WaitingNote header />
          ) : (
            <>
              <DrawButton
                size="xs"
                busy={busyKey === 'selected'}
                disabled={!chosen.pages.length}
                aria-describedby="pages-selected-price"
                onClick={() => {
                  const ids = chosen.pages.map((p) => p.id);
                  fire('selected', () => studio.act({ type: 'render_pages', pageIds: ids, force: true, quotedUsd: chosen.estimate.usd }));
                  clearSelection();
                }}
              >
                Render selected
              </DrawButton>
              <PriceNote id="pages-selected-price">{cost.quote(chosen.estimate.usd)}</PriceNote>
            </>
          )}
          <GhostButton size="xs" onClick={clearSelection}>
            Clear
          </GhostButton>
        </div>
      )}
    </div>
  );
};

// ── Book (software pages, free) ──────────────────────────────────────────────

export const BookSection: React.FC<{ studio: StudioController; doc: ComicDoc; edit: TimelineEdit }> = ({ studio, doc, edit }) => {
  const book = bookOf(doc);
  const [plate, setPlate] = useState<PlateKind | null>(null);
  const castReady = castPlateMembers(doc).length > 0;
  const castShown = !!book.castPage && castReady;
  const set = (patch: Partial<BookSettings>, message: string) => edit.commit([{ op: 'book', patch }], message, { label: 'Change book pages' });
  const thumb = (kind: PlateKind) => (
    <span className="block w-9 shrink-0 overflow-hidden rounded-md border border-[var(--ds-hairline)]" aria-hidden>
      <PlateView doc={doc} kind={kind} urlFor={(p) => studio.urlFor(p, { width: 120 })} decorative />
    </span>
  );
  const editBtn = (kind: PlateKind, label: string) => (
    <GhostButton size="xs" onClick={() => setPlate(kind)} aria-label={`${label}: ${PLATE_LABEL[kind]}`}>
      {label}
    </GhostButton>
  );
  return (
    <Surface className="p-3 sm:p-4" aria-label="Book pages">
      <SectionTitle icon={<BookOpen className="h-3.5 w-3.5" />} right={<span className="text-[11px] font-medium normal-case tracking-normal text-[var(--ds-muted)]">Free — made by the editor, no AI cost</span>}>
        Book
      </SectionTitle>
      <div className="grid gap-1 md:grid-cols-2">
        <div className="flex min-w-0 items-center gap-2">
          {book.titlePage && thumb('title')}
          <SwitchRow
            className="min-w-0 flex-1"
            label="Title page"
            description="The cover title and tagline on a page of their own"
            checked={book.titlePage}
            onChange={(on) => set({ titlePage: on }, on ? 'Title page added — made by software' : 'Title page hidden')}
            after={book.titlePage ? editBtn('title', 'Preview') : undefined}
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          {castShown && thumb('cast')}
          <SwitchRow
            className="min-w-0 flex-1"
            label="Meet the cast page"
            description={castReady ? 'Your cast’s sheet pictures with their names, after the title page' : 'Shows once a cast member has a drawn sheet'}
            checked={!!book.castPage}
            disabled={!castReady && !book.castPage}
            onChange={(on) => set({ castPage: on }, on ? 'Meet the cast added — made by software' : 'Meet the cast hidden')}
            after={castShown ? editBtn('cast', 'Preview') : undefined}
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          {book.endPage && thumb('end')}
          <SwitchRow
            className="min-w-0 flex-1"
            label="“The End” page"
            description="A closing page with your credits"
            checked={book.endPage}
            onChange={(on) => set({ endPage: on }, on ? '“The End” added — made by software' : '“The End” hidden')}
            after={book.endPage ? editBtn('end', 'Credits') : undefined}
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          {book.backCover === 'auto' && thumb('back_cover')}
          <SwitchRow
            className="min-w-0 flex-1"
            label="Back cover"
            description="Your blurb on the back (defaults to the logline)"
            checked={book.backCover === 'auto'}
            onChange={(on) => set({ backCover: on ? 'auto' : 'none' }, on ? 'Back cover added — made by software' : 'Back cover hidden')}
            after={book.backCover === 'auto' ? editBtn('back_cover', 'Blurb') : undefined}
          />
        </div>
        <SwitchRow
          label="Page 1 on the right"
          description="How two-page spreads pair up, like a printed book"
          checked={book.firstPageRight}
          onChange={(on) => set({ firstPageRight: on }, on ? 'Page 1 now starts on the right' : 'Page 1 now starts on the left')}
        />
        <SwitchRow
          label="Same trim for every page"
          description="Exports letterbox odd-shaped art to the book’s page size"
          checked={book.uniformTrim}
          onChange={(on) => set({ uniformTrim: on }, on ? 'Exports use one trim size' : 'Exports keep each image’s own shape')}
        />
      </div>
      <TimelineDialog open={!!plate} onClose={() => setPlate(null)} title={plate ? PLATE_LABEL[plate] : ''}>
        {plate && (
          <PlateEditor
            doc={doc}
            kind={plate}
            urlFor={(p) => studio.urlFor(p, { width: 360 })}
            onSave={(patch) => edit.commit([{ op: 'book', patch }], `${PLATE_LABEL[plate]} updated`, { label: 'Change book pages' })}
            onEditCover={() => setPlate(null)}
            onClose={() => setPlate(null)}
          />
        )}
      </TimelineDialog>
    </Surface>
  );
};

// ── Tab ──────────────────────────────────────────────────────────────────────

type VersionsDialog = { target: RenderTarget; title: string; compare: boolean };

export const PagesTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  // The server's answer to who pays (caps.byok), never a guess from an older spend: every button binds its price.
  const byok = studioByok(studio, doc);
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const ff = useFormFactor();
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const pages = useMemo(() => sortedPages(doc), [doc]);
  // The open page-render approval's own targets, worked out once for every card.
  const gateTargets = useMemo(() => pageGateTargets(doc), [doc]);
  // VIS-2: the Redraw tray's chunk loads only once a drawing is out of date or a directed take landed while it was open.
  const takeLanded = studio.takeLanded;
  const trayWork = useMemo(() => doc.pages.some((p) => trayMayShow(doc, p, takeLanded)), [doc, takeLanded]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [density, setDensityState] = useState<PagesDensity>(() => readDensity(ff.widthClass === 'compact' ? '2' : '1'));
  const [menu, setMenu] = useState<{ key: string; rect: DOMRect | null } | null>(null);
  const [versions, setVersions] = useState<VersionsDialog | null>(null);
  const [coverText, setCoverText] = useState(false);
  const [notice, setNotice] = useState('');
  const edit = useTimelineEdit(studio);
  const { busyKey, fire } = useClickGuard(4000);
  const compact = density === '2';
  const setDensity = (d: PagesDensity) => {
    setDensityState(d);
    storeDensity(d);
  };

  // Drop selections for pages that left the plan.
  const ids = pages.map((p) => p.id).join('|');
  useEffect(() => {
    setSelected((prev) => {
      const live = new Set(ids.split('|'));
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [ids]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ── Clip menu (the timeline's actions, on the cards) ───────────────────────
  const clips = useMemo(() => bookClips(doc), [doc]);
  const menuClip = menu ? clips.find((c) => c.key === menu.key) ?? null : null;
  const maxPages = Math.min(DOC_LIMITS.pages, studio.caps?.maxPages ?? DOC_LIMITS.pages);
  const openMenu = (key: string, anchor: Element | null) => setMenu({ key, rect: anchor ? anchor.getBoundingClientRect() : null });
  const pageIndex = (key: string) => pages.findIndex((p) => p.id === key);
  const menuItems = (clip: ClipVM | null): ClipMenuItem[] => {
    if (!clip) return [];
    const idx = pageIndex(clip.key);
    // A page's Draw/Redraw row names the page card's price: the page plus the sheets it still needs.
    const redrawUsd = clip.page ? pageDrawUsd(doc, clip.page.id, byok, prices) : redrawPrice(doc, 'page', byok, prices);
    const coverUsd = redrawPrice(doc, 'cover', byok, prices);
    const writeUsd = planUsd(1, byok, prices);
    // The person's prices (their PriceBook), printed for THIS user (governed users never see dollars).
    const editable = clip.page ? makeEditableView(doc, clip.page) : null;
    return clipMenuItems(clip, { redrawUsd, coverUsd, canMoveLeft: idx > 0, canMoveRight: idx >= 0 && idx < pages.length - 1, canAddPage: canAddPage(doc, maxPages), pageCount: pages.length, editable }).map(
      (it) =>
        it.action === 'redraw'
          ? { ...it, meta: cost.quote(redrawUsd) }
          : it.action === 'cover_redesign'
            ? { ...it, meta: cost.quote(coverUsd) }
            : it.action === 'write'
              ? { ...it, meta: cost.quote(writeUsd) }
              : it
    );
  };
  const runAction = (clip: ClipVM, action: ClipAction) => {
    const page = clip.page;
    switch (action) {
      case 'open':
        if (clip.kind === 'page') studio.openPage(clip.key);
        return;
      case 'versions':
      case 'compare':
        if (!clip.target || clip.versions === 0) return setNotice(`${clip.label} isn't drawn yet — nothing to pick from.`);
        return setVersions({ target: clip.target, title: `${clip.label} · versions`, compare: action === 'compare' });
      case 'redraw':
        if (!page) return;
        // The price the menu row showed (menuItems' redrawUsd: the page and its missing sheets) is the quote: a stale
        // one opens Approve.
        return void studio.act({ type: 'render_pages', pageIds: [page.id], ...(clip.drawn ? { force: true } : {}), quotedUsd: pageDrawUsd(doc, page.id, byok, prices) });
      case 'fit':
        if (!clip.target) return;
        return void studio.act({ type: 'fit_render', target: clip.target, mode: 'auto' });
      case 'panels':
        // Free: the server says how it went in the chat (and refuses while the page draws).
        if (!page) return;
        return void studio.act({ type: 'panelize_page', pageId: page.id });
      case 'duplicate': {
        if (!page) return;
        if (clip.busy) return setNotice(`Page ${page.n} is still drawing — duplicate it when it's done.`);
        if (!canAddPage(doc, maxPages)) return setNotice(`This comic is at its ${maxPages}-page limit.`);
        edit.commit(duplicateOps(page.id, newId('pg')), `Copied page ${page.n}`, { label: 'Duplicate page' });
        return;
      }
      case 'insert': {
        if (!canAddPage(doc, maxPages)) return setNotice(`This comic is at its ${maxPages}-page limit.`);
        const after = clip.kind === 'page' ? page?.n ?? pages.length : 0;
        edit.commit(insertOps(after, newId('pg')), `Added a blank page ${after + 1}`, { label: 'Add a page' });
        return;
      }
      case 'write': {
        if (!page) return;
        const message = `Write page ${page.n} for me${page.summary ? `: ${page.summary}` : ''}`;
        return void keepRefusedInComposer(studio.send(message), message);
      }
      case 'move_left':
      case 'move_right': {
        if (!page) return;
        const from = pageIndex(page.id);
        const to = from + (action === 'move_left' ? -1 : 1);
        const ops = moveOps(doc, page.id, to);
        if (!ops.length) return;
        edit.commit(ops, `Moved page ${page.n} → ${to + 1}`, { label: 'Move page' });
        return;
      }
      case 'delete':
        if (!page) return;
        if (clip.busy) return setNotice(`Page ${page.n} is still drawing — delete it when it's done (its image is paid for).`);
        if (pages.length <= 1) return setNotice('A comic needs at least one page.');
        if (studio.focusedPageId === page.id) studio.openPage(null);
        edit.commit(deleteOps(page.id), `Page ${page.n} deleted`, { label: 'Delete page' });
        return;
      case 'cover_redesign':
        return void studio.act({ type: 'render_cover', quotedUsd: redrawPrice(doc, 'cover', byok, prices) });
      case 'cover_text':
        return setCoverText(true);
      default:
        return;
    }
  };

  if (!pages.length && doc.handmade?.text?.confirmedAt) {
    // A handmade book's pages are its own words arranged (the storyboard): made on the Book bench, which states its price.
    return (
      <div className="p-4 sm:p-5">
        <EmptyHint icon={<EmptyIllustration variant="pages" />} title="No pages planned yet" action={<PrimaryButton size="sm" onClick={openHandmadeBench}>Open the storyboard</PrimaryButton>}>
          The storyboard lays every one of the book's own words on comic pages, in order, each part on a new page. It never rewrites them. Nothing is
          drawn until you approve.
        </EmptyHint>
      </div>
    );
  }

  // Watch the plan: the pages as the Director writes them (previews from the stream, never the comic's pages).
  if (!pages.length && studio.planPreview) {
    return <PlanProgress preview={studio.planPreview} aspect={doc.format.pageAspect} className="p-4 sm:p-5" />;
  }

  if (!pages.length) {
    return (
      <div className="p-4 sm:p-5">
        <EmptyHint
          icon={<EmptyIllustration variant="pages" />}
          title="No pages planned yet"
          action={
            <PrimaryButton size="sm" busy={busyKey === 'plan'} onClick={() => fire('plan', () => studio.act({ type: 'plan_pages' }))}>
              Plan the pages
            </PrimaryButton>
          }
        >
          When the story is ready, the director writes a script for every page — panels, shots and dialogue — and they appear here for you to
          review. Planning costs a little writing ({cost.quote(planUsd(doc.format.pageCount || 1, byok, prices))}); nothing is
          drawn until you approve.
        </EmptyHint>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4 sm:p-5">
      {studio.planPreview && <PlanProgress preview={studio.planPreview} aspect={doc.format.pageAspect} replacing={pages.length} />}
      <PlanHeader
        studio={studio}
        doc={doc}
        byok={byok}
        cost={cost}
        selected={selected}
        clearSelection={() => setSelected(new Set())}
        density={density}
        onDensity={setDensity}
      />
      <BookLayoutRow studio={studio} doc={doc} />
      <BookRhythm studio={studio} doc={doc} byok={byok} prices={prices} waiting={gateTargets?.pageIds} />
      <PageDesignRow studio={studio} doc={doc} />
      {trayWork && (
        <React.Suspense fallback={null}>
          <RedrawTray studio={studio} doc={doc} byok={byok} {...(prices ? { prices } : {})} />
        </React.Suspense>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-[var(--ds-well)] px-3 py-2 text-[12px] text-[var(--ds-ink)]">
          {notice}
        </p>
      )}
      <div className={GRID[density]} data-pages-grid={density}>
        <CoverCard
          studio={studio}
          doc={doc}
          byok={byok}
          cost={cost}
          rating={rating}
          compact={compact}
          onMenu={(anchor) => openMenu('cover', anchor)}
          textOpen={coverText}
          onTextOpenChange={setCoverText}
          waiting={!!gateTargets?.cover}
        />
        {pages.map((page) => (
          <PageCard
            key={page.id}
            studio={studio}
            doc={doc}
            page={page}
            byok={byok}
            cost={cost}
            rating={rating}
            compact={compact}
            selected={selected.has(page.id)}
            onToggleSelect={() => toggle(page.id)}
            onMenu={(anchor) => openMenu(page.id, anchor)}
            waiting={!!gateTargets?.pageIds.has(page.id)}
          />
        ))}
      </div>
      <BookSection studio={studio} doc={doc} edit={edit} />
      <ClipMenu
        open={!!menuClip}
        onClose={() => setMenu(null)}
        clip={menuClip}
        anchor={menu?.rect ?? null}
        items={menuItems(menuClip)}
        onAction={(a) => menuClip && runAction(menuClip, a)}
      />
      <TimelineDialog open={!!versions} onClose={() => setVersions(null)} title={versions?.title ?? ''} wide>
        {versions && <VersionStack studio={studio} target={versions.target} initialCompare={versions.compare} />}
      </TimelineDialog>
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
    </div>
  );
};

