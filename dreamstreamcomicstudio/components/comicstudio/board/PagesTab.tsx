// Pages: the plan and the pages it becomes. Plan before pixels — while the plan is a
// draft the header asks for review and shows the honest price of drawing it; every page
// card shows exactly where it stands (planned script → queued → drawing with a clock →
// developed art with balloons → out of date / failed with a calm Retry). Multi-select
// redraws a chosen few; the cover leads the grid.
//
// Wave 2 (P2-BOARD):
//   • every card shows its art, its number, how it stands and the one thing it needs; the rest is in its menu;
//   • every card has the timeline's clip menu (⋯, long-press on touch, right-click, Shift+F10):
//     versions, compare, redraw, Fit (Free), duplicate, insert, move, delete — free edits with undo;
//   • the draw-all button only while a page has no picture yet, quoted exactly like the server's gate; pages that changed
//     since they were drawn are sold by the Redraw tray (one button, the chat's price);
//   • the Book section: title page, "The End", back cover, spreads and trim — free software pages;
//   • density: small cards until every page has a picture, then large (always small on a phone); a size the person chose
//     wins, remembered per device in `cs.pages.cols`;
//   • thumbnails use the ≤ 480w variants; art sits behind the content-check veil;
//   • art drawn at the wrong shape says so ("1:1 · book is 4:5") with a free "Fit to 4:5";
//   • prices print through formatCostForUser: governed users see a share of their usage, never dollars;
//   • one price per spend: while a page-render approval is open, the header's draw-all and selection and every card
//     that approval draws show "Waiting for your OK above" instead of their own button and price;
//   • one thing for sale at a time: while the Book card waits, or the book it started is being drawn (bookHold.ts), every
//     card is `held`: no draw button and no price, and nothing about it is locked.

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { everyPageHasPicture, pageChanged } from '../../../shared/comic/direct/pictured';
import { trayMayShow } from '../../../shared/comic/direct/trayGate';
import { createPortal } from 'react-dom';
import { BookOpen, CheckSquare, ChevronDown, CircleAlert, CircleCheck, Crop, Image as ImageIcon, LayoutGrid, LayoutTemplate, MoreHorizontal, PenLine, RotateCcw, ScanSearch, ScrollText, SquareMousePointer } from 'lucide-react';
import { artModeOf, bookOf, newId, type ComicDoc, type Page, type RenderTarget } from '../../../shared/comic/doc';
import { composedLayoutsOn, isComposed } from '../../../shared/comic/composition/family';
import { cellsNoticeView, MAKE_EDITABLE, makeEditableView } from './cellsModel';
import { CellsSweep } from './CellsSweep';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { layoutCaptionOf } from '../../../shared/comic/composition/change';
import { aspectMismatch, bookHasCover, closingWords } from '../../../shared/comic/book';
import type { BookPatch } from '../../../shared/comic/ops';
import { planUsd } from '../../../shared/comic/priceBook';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { coverNeedsDraw, quoteRenderPages } from '../../../shared/comic/plan';
import { comicStage } from '../../../shared/comic/stage';
import { isPlanLive } from '../../../shared/comic/workPlan';
import { canServeToOwner, effectiveRating, type ContentRating } from '../../../shared/comic/safety';
import type { StudioController } from '../types';
import { openHandmadeBench } from '../handmade/openBench';
import { useLongPress, type LongPressHandlers } from '../mobile/touch/useLongPress';
import { saveDataOn } from '../mobile/feedback';
import { useFormFactor } from '../mobile/useFormFactor';
import { ReportPicture } from '../safety/ReportPicture';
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
import { EmptyIllustration, FrameBadge, ImageFrame, THUMB_MAX_W, VIEW_MAX_W, frameSources, variantCssWidth } from './ImageFrame';
import { PageScript } from './PageScript';
import { ContinuityReview } from '../consistency/ContinuityReview';
import { aspectNumber, pageAspectOf } from './balloonGeometry';
import { storyboardOffered } from '../confidence/storyboardModel';
import { drawWhat, estimateDraw, estimateOne, hasImage, heldBackPages, isBusy, jobModel, openPageRenderGate, pageDrawUsd, pageVisualStatus, pagesForIds, plural, renderModelNickname, sheetVisualStatus, studioByok } from './boardModel';
import { HeldBackNote } from './HeldBackNote';
import { bookHold, coverHold, type BookHold } from './bookHold';
import { useCostFormat, type CostFormat } from './costFormat';
import { useStudioPrices } from '../usage/useStudioPrices';
import { OVERLINE, STATUS_INK, TONE_TEXT, TWO_LINE_TEXT } from '../../chat/studioDesign';
import { SWITCH_HIT_AREA } from '../../ds/Switch';
import { keepRefusedInComposer } from '../conversation/composerBus';
import { proEditorV2On, styleSamplesOn, youngCreatorOf } from '../../../shared/comic/capabilities';
import { youngPersonIn } from '../../../shared/comic/voiceDoc';
import { COVER_CARD_ID, pageCardId } from './cardIds';
import { DRAWINGS_COPY, pageDrawingsCount } from '../style/drawingsModel';
import { SAME_HAND_COPY, tileStyleView, type TileStyleView } from '../style/sameHandModel';
import { BookNameField, ClosingField, NoCoverRow, PageNumbersRow } from './BookFields';
import { BookLayoutRow, BookRhythm } from './BookLayoutRow';
import { PageDesignRow } from './PageDesignEntry';
import { PlanProgress } from './PlanProgress';
import { EmptyHint, GhostButton, IconButton, InlineField, PrimaryButton, RenderOverlay, Segmented, SectionTitle, StatusChip, Surface, SwitchRow, cx, drawButtonFor, useClickGuard } from './ui';
import './boardPages.css';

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
  // Big enough to read the art: two across beside the conversation on a laptop, three on a wide screen.
  '1': 'grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]',
  // 2 × 128 + gap fits a 320 px phone's content width (288 px); 360 px phones get two roomy columns.
  // On a touch screen the cards are a little wider (.board-small-cards, boardPages.css).
  '2': 'grid items-start gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,128px),1fr))] board-small-cards'
};

/** A large card on a high-density desktop screen: the 480 px picture would be drawn soft. Phones and Save-Data keep it. */
const sharpDesktop = (): boolean =>
  typeof window !== 'undefined' && window.devicePixelRatio > 1 && window.innerWidth >= 1024 && !saveDataOn();

/** The card size the person chose on this device, or null. */
const storedDensity = (): PagesDensity | null => {
  try {
    const v = globalThis.localStorage?.getItem(DENSITY_KEY);
    return v === '1' || v === '2' ? v : null;
  } catch {
    return null;
  }
};

/** Small cards show a whole plan at once; once every page has its picture, large ones show the art. Small on a phone. */
export const defaultDensity = (doc: Pick<ComicDoc, 'pages'>, phone: boolean): PagesDensity => (phone || !everyPageHasPicture(doc) ? '2' : '1');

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
const WaitingNote: React.FC<{ header?: boolean; children?: string }> = ({ header, children = WAITING_FOR_OK }) => (
  <span className={cx('min-w-0 leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]', header ? 'text-[12px]' : 'text-[11px]')}>{children}</span>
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
//
// Art first: the picture (or the script, or the layout being drawn), then one line with the page's number, how it
// stands and Open, and under it the one thing the page needs, with its price beside it. Everything else a page can do
// is in its menu (⋯, long-press, right-click, Shift+F10): the timeline's own rows and the card's (`CardMenuItem`).

/** A menu row that acts on this card: a target over its panels, its script, its layout. All free. */
export type CardMenuItem = ClipMenuItem & { run: () => void };

/** The card's checkbox: over the art's corner, shown on hover, on focus and while any page is selected. */
const CARD_SELECT =
  'absolute right-1.5 top-1.5 grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface)]';

export const PageCard: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  selected: boolean;
  onToggleSelect: () => void;
  /** Some page is selected: every card shows its checkbox. */
  selecting?: boolean;
  byok: boolean;
  cost?: CostFormat;
  compact?: boolean;
  rating?: ContentRating;
  /** Open the clip menu anchored at this card, with the card's own rows. */
  onMenu?: (anchor: Element | null, extra: CardMenuItem[]) => void;
  /** This page is in the open page-render approval (default: worked out from `doc.gate`). Locks the card and says so. */
  waiting?: boolean;
  /** Something else draws this page (the Book card, or the book it started): no draw button and no price here. Unlike
   *  `waiting` it locks nothing and says nothing: the page is as it is, planned or drawn. */
  held?: boolean;
  /** The Redraw tray above lists this page and its price, so the card names none for drawing it again. */
  inTray?: boolean;
}> = ({ studio, doc, page, selected, onToggleSelect, selecting = selected, byok, cost: costProp, compact = false, rating: ratingProp, onMenu, waiting: waitingProp, held = false, inTray = false }) => {
  const waiting = waitingProp ?? !!pageGateTargets(doc)?.pageIds.has(page.id);
  const DrawButton = drawButtonFor(doc);
  const fallbackCost = useCostFormat(studio.caps);
  const cost = costProp ?? fallbackCost;
  // The person's PriceBook: this card's prices are the ones the approval and the run use.
  const prices = useStudioPrices(studio);
  const rating = ratingProp ?? effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const status = pageVisualStatus(doc, page);
  // The script is asked for over the picture the card shows then (none yet: the plan). A new picture shows itself.
  const picture = page.render.asset?.path ?? '';
  const [scriptOver, setScriptOver] = useState<string | null>(null);
  const showScript = scriptOver === picture;
  // Asked for once: an earlier take put back later shows its picture too.
  useEffect(() => setScriptOver(null), [picture]);
  const [reviewContinuity, setReviewContinuity] = useState(false);
  const { busyKey, fire } = useClickGuard();
  const asset = page.render.asset;
  const blocked = !!asset && !canServeToOwner(asset);
  // Grids use the ≤ 480w variant (contract §13.4); a large card on a sharp desktop screen is drawn wider than that, so
  // it takes the next one up. A blocked image is never even signed.
  const thumbW = variantCssWidth(!compact && sharpDesktop() ? VIEW_MAX_W : THUMB_MAX_W);
  const imageUrl = blocked ? undefined : studio.urlFor(asset, { width: thumbW });
  const drawn = hasImage(page.render);
  const busy = isBusy(page.render);
  // Your drawings (COMIC_STYLE_SAMPLES): how many of the person's drawings in Style this version carried (refPaths).
  const fromDrawings = pageDrawingsCount(doc, page, studio.caps);
  // Same hand (§ Same hand): the check's word for a drawn page, its drift note, and in Exactly an ink "Redraw closer"
  // (the page drawn again with what drifted named; never automatic). Inspired keeps the words only.
  const styleView = tileStyleView(doc, page, styleSamplesOn(studio.caps), { byok, ...(prices ? { prices } : {}) });
  // The drift note and Redraw closer open from a "What drifted" disclosure (never hidden for good).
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
  const letteringEntry = proEditorV2On(studio.caps) && drawn && !blocked && doc.format.lettering === 'overlay' && !!firstLine;
  const openLettering = () => {
    if (!firstLine) return;
    // The editor opens on the Select tool (its default) with this balloon selected ("Show me" path).
    studio.setSelection({ pageId: page.id, lineIds: [firstLine.id], surface: 'page_editor' });
    studio.openPage(page.id);
  };
  // A planned page looks like the page it will be: its panels, what happens in each and who says what. The whole script
  // is in its menu, as on a drawn page.
  const sketched = status === 'planned' && page.panels.length > 0;
  const scriptView = !compact && ((sketched || drawn) ? showScript : status === 'planned' || status === 'empty');
  // "Change a panel" (VIS-1): a target over every panel of the art; one tap opens that panel's Panel sheet (camera, mood,
  // people and the quick fixes; any drawn, servable page card; on a phone's compact card it opens as a bottom sheet).
  const [picking, setPicking] = useState(false);
  const canPick = drawn && !blocked && !waiting && page.panels.length > 0;
  // Open pick mode stays through a fix's drawing (its sheet says "Fixing panel 2"); it never starts on a busy page.
  const pickOn = picking && canPick && !scriptView;
  // Its own prefix: an id that starts with the card's would read as another page card (`[id^="board-page-card-"]`).
  const menuButtonId = `page-actions-${page.id}`;
  // Leaving pick mode puts focus back on the menu it was chosen from, before the layer unmounts.
  const closePick = () => {
    document.getElementById(menuButtonId)?.focus({ preventScroll: true });
    setPicking(false);
  };
  // "Layout" (any page with panels, handmade books aside): the Layout sheet for this page. A drawn page previews and
  // redraws to a new layout; a drawn page made editable re-crops into another layout with its panel count, free (LAY-2);
  // a page whose frames were placed by hand on no drawing keeps them (no button).
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layoutAnchor = useRef<HTMLSpanElement>(null);
  const composedOn = composedLayoutsOn(studio.caps);
  const canLayout = !doc.handmade && composedOn && page.panels.length > 0 && (artModeOf(page) !== 'panels' || drawn) && !waiting && !busy && !blocked;
  // Drawn to the layout: the page's word after a drawing into cells (loose: a panel cropped tight; off: as drawn).
  // Off comes with a priced redraw, which waits while the page is for sale somewhere else; loose is free.
  const cells = !waiting && !blocked ? cellsNoticeView(page, studio.caps) : null;
  const cellsNotice = !!cells && !((held || inTray) && cells.kind === 'off');
  // The page's layout and why, in words anyone can read (not only on hover): with the script or the plan it belongs to.
  const layoutCaption = !compact && (scriptView || sketched) && isComposed(doc) ? layoutCaptionOf(doc, page, layoutAudienceOf(doc, studio.caps)) : null;
  const mismatch = drawn && !blocked ? aspectMismatch(doc, asset) : null;
  const priceId = `price-${page.id}`;

  // Free: the server cuts the drawn page into its frames and says how it went in the chat.
  const editable = drawn && !blocked && !waiting ? makeEditableView(doc, page) : null;

  const menuRows = (): CardMenuItem[] => {
    const rows: CardMenuItem[] = [];
    const row = (id: string, label: string, icon: React.ReactNode, run: () => void, more: Partial<ClipMenuItem> = {}) =>
      rows.push({ action: `card:${id}`, label, icon, run, ...more });
    if (canPick && !busy) {
      row('pick', 'Change a panel', <SquareMousePointer className="h-4 w-4" />, () => {
        setScriptOver(null);
        setPicking(true);
      });
    }
    if (canLayout) row('layout', 'Change the layout', <LayoutTemplate className="h-4 w-4" />, () => setLayoutOpen(true));
    if (editable) {
      const why = editable.disabled ? editable.reason : undefined;
      row('panels', MAKE_EDITABLE, <LayoutGrid className="h-4 w-4" />, () => fire('panels', () => studio.act({ type: 'panelize_page', pageId: page.id })), { meta: 'Free', disabled: editable.disabled, ...(why ? { reason: why } : {}) });
    }
    if (letteringEntry) row('lettering', 'Edit lettering', <PenLine className="h-4 w-4" />, openLettering, { meta: 'Free' });
    if ((drawn || sketched) && !compact) row('script', showScript ? (drawn ? 'Show the art' : 'Show the page') : 'Show the script', showScript ? <ImageIcon className="h-4 w-4" /> : <ScrollText className="h-4 w-4" />, () => setScriptOver(showScript ? null : picture));
    row('continuity', 'Check continuity', <ScanSearch className="h-4 w-4" />, () => setReviewContinuity(true));
    if (page.panels.length) row('select', selected ? 'Unselect this page' : 'Select this page', <CheckSquare className="h-4 w-4" />, onToggleSelect);
    return rows;
  };
  // Off the Pages tab nothing hosts the menu, so the card opens its own rows itself.
  const [ownMenu, setOwnMenu] = useState<{ rect: DOMRect | null; items: CardMenuItem[] } | null>(null);
  const openCardMenu = (from: Element | null) => {
    const anchor = cardOf(from);
    if (onMenu) onMenu(anchor, menuRows());
    else setOwnMenu({ rect: anchor?.getBoundingClientRect() ?? null, items: menuRows() });
  };
  const press = cardPress(useLongPress({ onLongPress: (info) => openCardMenu(info.target as Element | null) }));
  const chapterTitle = page.chapterTitle ? `Page ${page.n} · ${page.chapterTitle}` : undefined;
  const select = (
    <label
      className={cx(CARD_SELECT, SWITCH_HIT_AREA, 'transition-opacity motion-reduce:transition-none', !selecting && !selected && 'opacity-0 focus-within:opacity-100 group-hover/card:opacity-100 coarse:pointer-events-none')}
      data-testid="page-select"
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
          sketched={busy && page.panels.length > 0}
          staleLabel="Out of date"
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

  // The one thing this page needs, with its price: nothing while it draws, waits for an OK, or is done.
  const needsDraw = !waiting && !held && !blocked && (status === 'failed' || (status === 'stale' && !inTray) || (status === 'planned' && page.panels.length > 0));
  // A planned page is one of many waiting: the draw-all leads, and this one is quiet beside it.
  const CardDraw = status === 'planned' ? GhostButton : DrawButton;
  const drawWords = status === 'planned' ? 'Draw' : status === 'failed' ? 'Try again' : 'Draw again';

  return (
    <Surface
      as="article"
      id={pageCardId(page.id)}
      aria-label={`Page ${page.n}`}
      data-testid="page-card"
      data-status={status}
      data-density={compact ? 'compact' : 'large'}
      {...press}
      className={cx('group/card no-callout flex min-w-0 flex-col', compact ? 'p-1.5' : 'p-2', selected && 'ring-2 ring-[var(--ds-accent)] ring-offset-1 ring-offset-[var(--ds-canvas)]')}
    >
      {/* The checkbox follows the art as a sibling, so its taps never open the editor; `isolate` keeps the art's own
          layers under it. */}
      <div className="relative">
        {scriptView ? (
          // Same footprint as the drawn page (rows stay aligned); long scripts scroll under a fade.
          <div
            className="overflow-y-auto overscroll-contain rounded-xl border border-dashed border-[var(--ds-hairline)] bg-[var(--ds-well)] p-4 pb-7 [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]"
            style={{ aspectRatio: String(pageAspectOf(doc, page)) }}
            tabIndex={0}
            aria-label={`Page ${page.n} script`}
          >
            <PageScript doc={doc} page={page} dense />
            {layoutCaption && (
              <p data-line="layout" title={layoutCaption} className={cx('mt-2 text-[11.5px] leading-snug text-[var(--ds-muted)]', TWO_LINE_TEXT)}>
                {layoutCaption}
              </p>
            )}
          </div>
        ) : (
          // A pointer shortcut into the editor; keyboard and screen-reader users have the Open button below (no nested
          // interactive content, no name that hides the page's own text). No frame of its own: the card is the frame.
          <div onClick={open} className="relative isolate block w-full cursor-pointer overflow-hidden rounded-xl" data-testid="page-art">
            {blocked ? (
              <div className="relative w-full" style={{ aspectRatio: String(pageAspectOf(doc, page)) }}>
                <div className="absolute inset-0">
                  <SafetyVeil
                    asset={asset}
                    rating={rating}
                    onRedrawSafer={held ? undefined : () => render(true)}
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
                onRedrawSafer={held ? undefined : () => render(true)}
                redrawPrice={saferPrice}
                onCheckAgain={() => void studio.act({ type: 'safety_recheck', target })}
                onChangeRating={() => studio.setTab('story')}
              >
                {art}
              </SafetyVeil>
            )}
            {mismatch && (
              <span className="pointer-events-none absolute left-1.5 top-1.5 z-[4] max-w-[calc(100%-2.75rem)]">
                <FrameBadge tone="warn" title={`This art came back ${mismatch.got}; the book's pages are ${mismatch.want}.`}>
                  {mismatch.got} · book is {mismatch.want}
                </FrameBadge>
              </span>
            )}
          </div>
        )}
        {select}
      </div>

      <header className={cx('mt-1.5 flex min-w-0 items-center px-0.5', compact ? 'gap-1 [container-type:inline-size]' : 'gap-1.5')}>
        {compact ? (
          // "PAGE 12" as an overline where the card has room, "P12" where it has not; read as "Page 12" either way.
          <h4 className={cx('min-w-0 flex-1 truncate', OVERLINE)} title={chapterTitle ?? `Page ${page.n}`}>
            <span aria-hidden="true" className="[@container(min-width:9rem)]:hidden" data-testid="page-short-title">P{page.n}</span>
            <span className="sr-only [@container(min-width:9rem)]:not-sr-only">Page {page.n}</span>
          </h4>
        ) : (
          <h4 className="min-w-0 truncate text-[13px] font-semibold text-[var(--ds-ink)]" title={chapterTitle}>
            Page {page.n}
          </h4>
        )}
        {/* The picture says it is drawn; only a page that is not there yet, or not right, gets a word. */}
        {status === 'ready' ? <span className="sr-only">Drawn</span> : !compact && <StatusChip status={status} label={status === 'stale' ? 'Out of date' : undefined} className="shrink-0" />}
        {styleView && <StyleWord view={styleView} compact={compact} />}
        <span ref={layoutAnchor} className="ml-auto flex shrink-0 items-center gap-1">
          {pickOn ? (
            <GhostButton size="xs" onClick={closePick} data-testid="change-a-panel" aria-label={`Done changing panels on page ${page.n}`}>
              Done
            </GhostButton>
          ) : (
            <GhostButton size="xs" onClick={open} aria-label={`Open page ${page.n}`} className={compact ? 'px-2' : undefined}>
              Open
            </GhostButton>
          )}
          <IconButton id={menuButtonId} size="sm" label={`Page ${page.n} actions`} aria-haspopup="menu" onClick={(e) => openCardMenu(e.currentTarget)}>
            <MoreHorizontal className="h-3.5 w-3.5" />
          </IconButton>
        </span>
      </header>

      {/* What the page is about: small sketches look alike, so compact cards say it too. */}
      {sketched && !scriptView && (page.summary || layoutCaption) && (
        <div className={cx('mt-1 flex min-w-0 flex-col gap-0.5 px-0.5 leading-snug', compact ? 'text-[12px]' : 'text-[12.5px]')}>
          {page.summary && <p title={page.summary} className={cx('m-0 text-[var(--ds-ink)]', TWO_LINE_TEXT)}>{page.summary}</p>}
          {layoutCaption && <p data-line="layout" title={layoutCaption} className={cx('m-0 text-[11.5px] text-[var(--ds-muted)]', TWO_LINE_TEXT)}>{layoutCaption}</p>}
        </div>
      )}
      {status === 'ready' && page.render.error && !compact && (
        <p className={cx('mt-1.5 px-0.5 text-[11px] [overflow-wrap:anywhere]', TONE_TEXT.warning)}>{page.render.error}</p>
      )}
      {cellsNotice && (
        <Suspense fallback={null}>
          <CellsNotice studio={studio} pageId={page.id} byok={byok} {...(prices ? { prices } : {})} compact={compact} className={compact ? 'mt-1.5' : 'mt-1.5 px-0.5'} />
        </Suspense>
      )}

      <footer className="flex min-w-0 flex-wrap items-center gap-1.5 px-0.5 [&:not(:empty)]:mt-1.5">
        {/* The approval above draws this page and prices it once, there. */}
        {waiting && <WaitingNote />}
        {/* A small card has no room for the word beside its number; a large one says it there. */}
        {held && !waiting && compact && status === 'planned' && <span className="text-[11px] leading-snug text-[var(--ds-muted)]">Planned</span>}
        {needsDraw && (
          <>
            <CardDraw size="xs" busy={busyKey === 'render'} onClick={() => render()} aria-describedby={priceId} aria-label={`${drawWords} page ${page.n}`}>
              {status !== 'planned' && <RotateCcw className="h-3 w-3" aria-hidden />} {drawWords}
            </CardDraw>
            <PriceNote id={priceId}>{cost.quote(price)}</PriceNote>
          </>
        )}
        {mismatch && <FitButton studio={studio} target={target} want={mismatch.want} disabled={busy} short={compact} />}
        {scriptView && drawn && fromDrawings > 0 && (
          <p data-line="drawings" className="flex w-full items-center gap-1 text-[11.5px] leading-snug text-[var(--ds-muted)]">
            <PenLine className="h-3 w-3 shrink-0" aria-hidden />
            {DRAWINGS_COPY.pagesLine(fromDrawings)}
          </p>
        )}
        {styleView?.note && (
          <GhostButton size="xs" aria-expanded={driftOpen} aria-controls={driftId} onClick={() => setDriftOpen((v) => !v)} data-testid="what-drifted">
            {SAME_HAND_COPY.whatDrifted}
            <ChevronDown className={cx('h-3 w-3 shrink-0', driftOpen && 'rotate-180')} aria-hidden />
          </GhostButton>
        )}
        {styleView?.note && driftOpen && (
          <div id={driftId} data-line="style" className="flex w-full min-w-0 flex-col items-start gap-1">
            <p className="m-0 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{styleView.note}</p>
            {styleView.redraw && !waiting && !held && !inTray && (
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
      </footer>
      {ownMenu && (
        <ClipMenu
          open
          onClose={() => setOwnMenu(null)}
          clip={bookClips(doc).find((c) => c.page?.id === page.id) ?? null}
          anchor={ownMenu.rect}
          items={ownMenu.items}
          onAction={(a) => ownMenu.items.find((it) => it.action === a)?.run()}
        />
      )}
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
  /** The cover's turn has not come, or something else draws it: no draw button and no price, and nothing is locked. */
  held?: boolean;
}> = ({ studio, doc, byok, cost: costProp, rating: ratingProp, compact = false, onMenu, textOpen, onTextOpenChange, waiting: waitingProp, held = false }) => {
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
  const src = frameSources(studio.urlFor, a, { sizes: '(max-width: 640px) 50vw, 320px', ...(!compact && sharpDesktop() ? { maxW: VIEW_MAX_W } : {}) });
  const aspect = a?.w && a?.h ? a.w / a.h : aspectNumber(doc.format.pageAspect);
  const price = estimateOne(doc, 'cover', byok, 1, prices).usd;
  const spec = jobModel(doc, 'cover');
  const saferUsd = redrawPrice(doc, 'cover', byok, prices);
  const design = (safe = false) => fire('cover', () => studio.act({ type: 'render_cover', ...(safe ? { safe: true } : {}), quotedUsd: safe ? saferUsd : price }));
  const drawn = hasImage(render);
  // No cover yet, or one that shows an older title, look or character (never an earlier one the person went back to).
  // Any other drawn cover is drawn again from its menu, which names the price. One the safety check holds back has its
  // own "Redraw safer" with a price on it, as a page has.
  const needsDraw = !waiting && !held && (!a || canServeToOwner(a)) && !isBusy(render) && (!drawn || coverNeedsDraw(doc));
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
      className={cx('no-callout flex min-w-0 flex-col', compact ? 'p-1.5' : 'p-2')}
    >
      <ImageFrame
        url={src.url}
        srcSet={src.srcSet}
        sizes={src.sizes}
        heavy={src.heavy}
        aspect={aspect}
        alt={`Cover of ${title}`}
        render={render}
        tone="paper"
        className="border-0"
        onArt={<CoverTitleLayer doc={doc} aspect={aspect} />}
        safety={{
          rating,
          onRedrawSafer: held ? undefined : () => design(true),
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
            overImage={drawn && !!src.url}
            compact
          />
        }
      />
      <header className={cx('mt-1.5 flex min-w-0 items-center gap-1.5 px-0.5', compact && 'flex-wrap')}>
        <h4 className={compact ? cx('flex-auto whitespace-nowrap', OVERLINE) : 'min-w-0 truncate text-[13px] font-semibold text-[var(--ds-ink)]'}>Cover</h4>
        {status !== 'planned' && status !== 'ready' && !compact && <StatusChip status={status} className="shrink-0" />}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <GhostButton size="xs" onClick={() => setDetails(!details)} aria-expanded={details} aria-label={compact ? 'Cover title and words' : 'Edit the title and words of the cover'} className={compact ? 'px-2' : undefined}>
            {compact ? 'Title' : 'Edit the title'}
          </GhostButton>
          {onMenu && (
            <IconButton size="sm" label="Cover actions" aria-haspopup="menu" onClick={(e) => onMenu(cardOf(e.currentTarget))}>
              <MoreHorizontal className="h-3.5 w-3.5" />
            </IconButton>
          )}
        </span>
      </header>
      <footer className="flex min-w-0 flex-wrap items-center gap-1.5 px-0.5 [&:not(:empty)]:mt-1.5">
        {/* The approval above draws the cover too and prices it once, there. */}
        {waiting && <WaitingNote />}
        {needsDraw && (
          <>
            <GhostButton size="xs" busy={busyKey === 'cover'} onClick={() => design()} aria-describedby={priceId}>
              {drawn ? 'Make another cover' : 'Make the cover'}
            </GhostButton>
            <PriceNote id={priceId}>{cost.quote(price)}</PriceNote>
          </>
        )}
        {mismatch && <FitButton studio={studio} target={{ kind: 'cover' }} want={mismatch.want} disabled={isBusy(render)} short={compact} />}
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
  /** What draws the comic instead (the Book card, or its run): one line stands for the draw buttons. */
  hold: BookHold | null;
  /** The studio's status strip: the tools stand in its row. Without it, in one row above the pages. */
  toolsHost?: HTMLElement | null;
  /** The Book bar under the pages: the card size waits there when no row above the pages has another tool to hold. */
  dockHost?: HTMLElement | null;
}> = ({ studio, doc, byok, cost, selected, clearSelection, density, onDensity, hold, toolsHost, dockHost }) => {
  const { busyKey, fire } = useClickGuard(3000);
  // Quoted exactly as the server's gate quotes this "Render all": the same targets (overfull pages held back, as its
  // plan check holds them back), the same estimate, the same PriceBook.
  const prices = useStudioPrices(studio);
  const quote = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {}, ...(prices ? { prices } : {}) });
  const chosen = estimateDraw(doc, pagesForIds(doc, selected), byok, prices);
  const draft = doc.planStatus !== 'approved';
  const inStrip = !!toolsHost;
  // While an approval is open its Approve is the screen's one primary action, so drawing everything (or a selection)
  // steps back; in the strip it also does beside a next step that is somewhere else (a question, a top-up).
  const nextIsHere = useMemo(() => !inStrip || comicStage(doc).next.place === 'pages', [inStrip, doc]);
  const DrawButton = nextIsHere ? drawButtonFor(doc) : GhostButton;
  // A page-render approval open in the banner above IS this spend: its price is shown once, there. The draw-all and its
  // price wait (one muted line instead), and so does Render selected with its price; all of them come back as soon as
  // the approval closes. A plan of work that draws the pages is that spend too, on its own card (`hold`).
  const waitingForOk = !!pageGateTargets(doc);
  const planLive = isPlanLive(doc.workPlan);
  const toDraw = quote.pageIds.length;
  const what = drawWhat(toDraw, quote.sheetIds.length);
  // Every page has a picture: the ones that changed are the Redraw tray's to sell. Only when nothing changed and the last
  // drawing of several failed (each keeps its earlier picture) is there still one button for them here.
  const drawnThrough = everyPageHasPicture(doc);
  const triesAgain = drawnThrough && toDraw > 1 && !doc.pages.some((p) => pageChanged(doc, p));
  const again = quote.pageIds.some((id) => doc.pages.some((p) => p.id === id && hasImage(p.render)));
  // Pages the plan check leaves out of this Render all: said in words beside the price (which leaves them out too),
  // and the label counts what it draws instead of "all" / "remaining".
  const held = heldBackPages(doc, quote.heldBackIds);
  const drawLabel = triesAgain
    ? `Redraw ${plural(toDraw, 'page')}`
    : held.pages.length
      ? `${draft ? 'Approve and draw' : 'Draw'} ${plural(toDraw, 'page')}`
      : draft
        ? 'Approve and draw all'
        : toDraw === doc.pages.length
          ? 'Draw all pages'
          // "more" only for pages without a picture yet: a changed page among them is drawn again.
          : again ? `Draw ${plural(toDraw, 'page')}` : `Draw ${toDraw} more`;

  const sizes = (
    <Segmented<PagesDensity>
      label="Card size"
      size="xs"
      value={density}
      onChange={onDensity}
      options={[
        { value: '1', label: 'Large', title: 'Large pages' },
        { value: '2', label: 'Compact', title: 'Small cards, to see more pages at once' }
      ]}
    />
  );
  // Said beside the draw-all: its price, then whatever it draws beyond the pages its own name counts.
  const extras = drawWhat(0, quote.sheetIds.length);
  // In the strip an approval, a plan of work or the Director planning is the one next step: nothing else to draw or
  // approve is offered beside it.
  const stripTaken = inStrip && (doc.gate?.status === 'open' || planLive || doc.directorDraft?.status === 'planning');
  // While the plan is written again, the pages under it are the old story: nothing draws them.
  const offersDraw = !waitingForOk && !hold && toDraw > 0 && (!drawnThrough || triesAgain) && !stripTaken && !studio.writingPages;
  const drawAll = offersDraw && (
    <>
      <DrawButton
        size={inStrip ? 'xs' : 'sm'}
        busy={busyKey === 'all'}
        onClick={() => fire('all', () => studio.act({ type: 'render_pages', quotedUsd: quote.usd }))}
        title={`${what}${byok ? ', on your key' : ''}${draft ? '. Nothing is drawn until you approve.' : ''}`}
        aria-describedby="pages-draw-all-price"
        data-draws-next=""
      >
        {drawLabel}
      </DrawButton>
      <PriceNote id="pages-draw-all-price" className={inStrip ? 'shrink-0' : undefined}>
        {cost.quote(quote.usd)}
        {extras ? ` · with ${extras}` : ''}
        {!inStrip && held.sentence ? ` · ${held.sentence.charAt(0).toLowerCase()}${held.sentence.slice(1)}` : ''}
      </PriceNote>
    </>
  );
  const planActions = (
    <>
      {draft && !stripTaken && !(hold && doc.workPlan?.status === 'proposed') && (
        <GhostButton size={inStrip ? 'xs' : 'sm'} busy={busyKey === 'approve'} onClick={() => fire('approve', () => studio.act({ type: 'approve_plan' }))}>
          Approve plan only
        </GhostButton>
      )}
      {storyboardOffered(doc) && (
        // dr-storyboard: every planned page in the real reader before it is drawn (free).
        <GhostButton
          size={inStrip ? 'xs' : 'sm'}
          title="Read every planned page in the reader before it is drawn. Free."
          data-action="read-plan"
          onClick={() => studio.runClientAction({ type: 'open_reader', storyboard: true })}
        >
          <LayoutTemplate className="h-3.5 w-3.5" aria-hidden /> Read the plan
        </GhostButton>
      )}
    </>
  );
  // Nothing left to draw or approve: a row of its own for the card size alone would push the pages down.
  const sizesInDock = !inStrip && !!dockHost && !waitingForOk && !hold && !offersDraw && !draft && !storyboardOffered(doc);
  const heldNote = held.pages.length > 0 && !waitingForOk && (inStrip || !offersDraw) && (
    <HeldBackNote
      doc={doc}
      ids={quote.heldBackIds}
      onOpenPage={(id) => studio.openPage(id)}
      onFix={(ops, label) => fire('fit', () => studio.patch(ops, { label }))}
    />
  );

  return (
    <>
      <h3 className="sr-only">Pages</h3>
      {toolsHost &&
        createPortal(
          <div className="flex items-center gap-2" role="group" aria-label="Pages" data-pages-header="strip">
            {planActions}
            {drawAll}
            {sizes}
          </div>,
          toolsHost
        )}
      {sizesInDock && createPortal(sizes, dockHost!)}
      <div className="space-y-2 empty:hidden" data-pages-header={inStrip ? undefined : 'inline'}>
        {!inStrip && !sizesInDock && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {waitingForOk ? <WaitingNote header /> : hold ? <WaitingNote header>{hold.words}</WaitingNote> : drawAll}
            {!waitingForOk && hold?.offered && (
              <GhostButton size="sm" onClick={() => studio.runClientAction({ type: 'show_book' })}>
                See your book
              </GhostButton>
            )}
            {planActions}
            <span className="ml-auto">{sizes}</span>
          </div>
        )}
        {heldNote}
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--ds-well)] px-3 py-2" role="region" aria-label="Selected pages">
            <span className="text-[12px] font-medium text-[var(--ds-ink)]">{plural(selected.size, 'page')} selected</span>
            {waitingForOk || hold ? (
              // A second page render (and its price) waits while the approval above is open, or the book draws the pages;
              // Clear still works.
              <WaitingNote header>{waitingForOk ? undefined : hold?.words}</WaitingNote>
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
                  Draw selected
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
    </>
  );
};

// ── Book (software pages, free) ──────────────────────────────────────────────

export const BookSection: React.FC<{ studio: StudioController; doc: ComicDoc; edit: TimelineEdit }> = ({ studio, doc, edit }) => {
  const book = bookOf(doc);
  const [plate, setPlate] = useState<PlateKind | null>(null);
  const castReady = castPlateMembers(doc).length > 0;
  const castShown = !!book.castPage && castReady;
  const set = (patch: BookPatch, message: string) => edit.commit([{ op: 'book', patch }], message, { label: 'Change book pages' });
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
      <SectionTitle icon={<BookOpen className="h-3.5 w-3.5" />} right={<span className="text-[11px] font-medium normal-case tracking-normal text-[var(--ds-muted)]">Free, made by the editor</span>}>
        Book
      </SectionTitle>
      <div className="grid gap-1 md:grid-cols-2">
        <div className="flex min-w-0 items-center gap-2">
          {book.titlePage && thumb('title')}
          <SwitchRow
            className="min-w-0 flex-1"
            label="Title page"
            description="The title, the tagline and your name on a page of their own"
            checked={book.titlePage}
            onChange={(on) => set({ titlePage: on }, on ? 'Title page added' : 'Title page hidden')}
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
            onChange={(on) => set({ castPage: on }, on ? 'Meet the cast added' : 'Meet the cast hidden')}
            after={castShown ? editBtn('cast', 'Preview') : undefined}
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          {book.endPage && thumb('end')}
          <SwitchRow
            className="min-w-0 flex-1"
            label={`“${closingWords(doc)}” page`}
            description="A closing page with your credits"
            checked={book.endPage}
            onChange={(on) => set({ endPage: on }, `“${closingWords(doc)}” ${on ? 'added' : 'hidden'}`)}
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
            onChange={(on) => set({ backCover: on ? 'auto' : 'none' }, on ? 'Back cover added' : 'Back cover hidden')}
            after={book.backCover === 'auto' ? editBtn('back_cover', 'Blurb') : undefined}
          />
        </div>
        <PageNumbersRow doc={doc} commit={set} />
        <NoCoverRow doc={doc} commit={set} />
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
      <div className="mt-3 grid gap-3 px-2 md:grid-cols-2">
        <BookNameField doc={doc} commit={set} young={youngPersonIn(youngCreatorOf(studio.caps), doc)} />
        <ClosingField doc={doc} commit={set} />
      </div>
      <TimelineDialog open={!!plate} onClose={() => setPlate(null)} title={plate ? PLATE_LABEL[plate] : ''}>
        {plate && (
          <PlateEditor
            doc={doc}
            kind={plate}
            young={youngPersonIn(youngCreatorOf(studio.caps), doc)}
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

export const PagesTab: React.FC<{ studio: StudioController; doc: ComicDoc; /** See PlanHeader. */ toolsHost?: HTMLElement | null; dockHost?: HTMLElement | null }> = ({ studio, doc, toolsHost = null, dockHost = null }) => {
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
  const changed = useMemo(() => new Set(doc.pages.filter((p) => pageChanged(doc, p)).map((p) => p.id)), [doc]);
  const trayWork = useMemo(() => changed.size > 0 || doc.pages.some((p) => trayMayShow(doc, p, takeLanded)), [doc, takeLanded, changed]);
  // One thing for sale at a time: the Book card or its run, then an open approval, then the pages, then the cover.
  const planning = !!studio.writingPages;
  const hold = useMemo(() => bookHold(doc, { planning }), [doc, planning]);
  const coverLater = useMemo(() => !!coverHold(doc, { planning }) || (changed.size > 0 && everyPageHasPicture(doc)), [doc, changed, planning]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [chosenDensity, setChosenDensity] = useState<PagesDensity | null>(storedDensity);
  const density = chosenDensity ?? defaultDensity(doc, ff.widthClass === 'compact');
  const [menu, setMenu] = useState<{ key: string; rect: DOMRect | null; extra: CardMenuItem[] } | null>(null);
  const [versions, setVersions] = useState<VersionsDialog | null>(null);
  const [reporting, setReporting] = useState<RenderTarget | null>(null);
  const [coverText, setCoverText] = useState(false);
  const [notice, setNotice] = useState('');
  const edit = useTimelineEdit(studio);
  const { busyKey, fire } = useClickGuard(4000);
  const compact = density === '2';
  const setDensity = (d: PagesDensity) => {
    setChosenDensity(d);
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
  const openMenu = (key: string, anchor: Element | null, extra: CardMenuItem[] = []) => setMenu({ key, rect: anchor ? anchor.getBoundingClientRect() : null, extra });
  const pageIndex = (key: string) => pages.findIndex((p) => p.id === key);
  const menuItems = (clip: ClipVM | null): ClipMenuItem[] => {
    if (!clip) return [];
    const idx = pageIndex(clip.key);
    // A page's Draw/Redraw row names the page card's price: the page plus the sheets it still needs.
    const redrawUsd = clip.page ? pageDrawUsd(doc, clip.page.id, byok, prices) : redrawPrice(doc, 'page', byok, prices);
    const coverUsd = redrawPrice(doc, 'cover', byok, prices);
    const writeUsd = planUsd(1, byok, prices);
    // The person's prices (their PriceBook), printed for THIS user (governed users never see dollars).
    const rows = clipMenuItems(clip, { redrawUsd, coverUsd, canMoveLeft: idx > 0, canMoveRight: idx >= 0 && idx < pages.length - 1, canAddPage: canAddPage(doc, maxPages), pageCount: pages.length }).map(
      (it) =>
        it.action === 'redraw'
          ? { ...it, meta: cost.quote(redrawUsd) }
          : it.action === 'cover_redesign'
            ? { ...it, meta: cost.quote(coverUsd) }
            : it.action === 'write'
              ? { ...it, meta: cost.quote(writeUsd) }
              : it
    );
    // The card's own rows come after what opens the page and its versions, before the rows that change the book.
    const extra = menu?.extra ?? [];
    const at = rows.findIndex((it) => it.action === 'duplicate');
    return at < 0 ? [...rows, ...extra] : [...rows.slice(0, at), ...extra, ...rows.slice(at)];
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
      case 'report':
        return setReporting(clip.target ?? null);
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
    const writeUsd = planUsd(doc.format.pageCount || 1, byok, prices);
    return (
      <div className="p-4 sm:p-5">
        <EmptyHint
          icon={<EmptyIllustration variant="pages" />}
          title="No pages planned yet"
          action={
            hold && !hold.offered ? undefined : hold ? (
              <GhostButton size="sm" onClick={() => studio.runClientAction({ type: 'show_book' })}>
                See your book
              </GhostButton>
            ) : (
              <PrimaryButton size="sm" busy={busyKey === 'plan'} onClick={() => fire('plan', () => studio.act({ type: 'plan_pages', quotedUsd: writeUsd }))}>
                {`Write the pages · ${cost.quote(writeUsd)}`}
              </PrimaryButton>
            )
          }
        >
          {hold && !hold.offered
            ? hold.words
            : hold
              ? 'Your Book card in the chat has the price of the whole comic, with the writing in it. Approve it there and every page appears here.'
              : 'When the story is ready, I write every page: its panels, its pictures and its words. They appear here for you to read. Nothing is drawn until you approve.'}
        </EmptyHint>
      </div>
    );
  }

  return (
    <div className="space-y-3 px-4 pb-4 pt-2.5 sm:px-5 sm:pb-5">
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
        hold={hold}
        toolsHost={toolsHost}
        dockHost={dockHost}
      />
      {trayWork && (
        <React.Suspense fallback={null}>
          {/* While the plan is written again, the pages under it are the old story: nothing draws them. */}
          <RedrawTray studio={studio} doc={doc} byok={byok} {...(prices ? { prices } : {})} held={!!gateTargets || !!hold || !!studio.writingPages} />
        </React.Suspense>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-[var(--ds-well)] px-3 py-2 text-[12px] text-[var(--ds-ink)]">
          {notice}
        </p>
      )}
      <div className={GRID[density]} data-pages-grid={density}>
        {/* A book without a cover has no card for one: Book, below, brings it back. */}
        {bookHasCover(doc) && (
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
            held={coverLater}
          />
        )}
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
            selecting={selected.size > 0}
            onMenu={(anchor, extra) => openMenu(page.id, anchor, extra)}
            waiting={!!gateTargets?.pageIds.has(page.id)}
            held={!!hold}
            inTray={changed.has(page.id)}
          />
        ))}
      </div>
      {/* How the whole book is laid out and dressed: under the pages, with the rest of the book's settings. */}
      <BookLayoutRow studio={studio} doc={doc} />
      <BookRhythm studio={studio} doc={doc} byok={byok} prices={prices} waiting={gateTargets?.pageIds} />
      <PageDesignRow studio={studio} doc={doc} />
      <BookSection studio={studio} doc={doc} edit={edit} />
      <ClipMenu
        open={!!menuClip}
        onClose={() => setMenu(null)}
        clip={menuClip}
        anchor={menu?.rect ?? null}
        items={menuItems(menuClip)}
        onAction={(a) => {
          const own = menu?.extra.find((it) => it.action === a);
          if (own) own.run();
          else if (menuClip) runAction(menuClip, a);
        }}
      />
      <TimelineDialog open={!!versions} onClose={() => setVersions(null)} title={versions?.title ?? ''} wide>
        {versions && <VersionStack studio={studio} target={versions.target} initialCompare={versions.compare} />}
      </TimelineDialog>
      {reporting && <ReportPicture projectId={doc.id} target={reporting} onClose={() => setReporting(null)} />}
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
    </div>
  );
};

