// The inline reader for a v4 comic (reader.md §11.1, contract §13.3): cover, then every drawn page,
// lettered — the "preview" surface shared by the studio Read tab and the public reader.
//
// One layout decision for the inline and the immersive readers (immersive/readerLayout.ts): Scroll
// (vertical, webtoon-friendly), Page (one at a time) and Spread (facing pages when two pages fit —
// the cover alone on its side, page 1 facing the inside cover, exactly like print and the immersive
// book). An explicit choice wins and is remembered (`comicstudio.reader.mode`, shared with the
// immersive reader). Page modes turn with ←/→ (reading-direction aware), Space/PageUp/PageDown,
// Home/End, swipes and taps on the outer thirds; pinch / ctrl+wheel zoom the page (TouchCanvas) and
// turns pause while zoomed. Pages come through the shared page-image cache (decoded before they show,
// the right size variant for the box, the next view preloaded once the current one has landed), and a
// withheld (safety-blocked) page is a neutral tile that is never fetched. Deep links: `initialPage` in,
// `?p=` out (syncUrl).
// Chrome is docked (studio) or auto-hides (public reader). Everything is client-side and free.
//
// Phones (mobile-reading hotfix): the page on screen loads first — only then is the next view
// preloaded, and only that one. "Full screen" always does something: native where the browser has it
// (services/fullscreen.ts, the helper every reader shares), else this reader fills the viewport, with a
// Back-stack layer of its own so Back leaves that mode before it closes the comic; on iPhone it says
// once what does go edge-to-edge. Safe gestures: a pinch never turns a page (whichever finger lifts
// first), and while the page is zoomed in — the reader's own zoom or the browser's — drags pan and
// neither swipes nor taps turn it.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Columns2, Download, Expand, Flag, Maximize2, Minimize2, MoreHorizontal, NotebookPen, Rows3, Share2, Square, X } from 'lucide-react';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import { bookOf, readerOf } from '../../../shared/comic/doc';
import { closingWords } from '../../../shared/comic/book';
import { fallbackLineIds, localizeDoc } from '../../../shared/comic/i18n';
import { sameLanguage } from '../../../shared/comic/languages';
import { PLATFORM_CEILING, canServeToOwner, type ContentRating } from '../../../shared/comic/safety';
import { ComicPageView } from '../board/ComicPageView';
import { itemAspect } from '../board/PagePlate';
import { useFontGeneration } from '../lettering/useLetterPlans';
import { CoverTitleLayer } from '../lettering/CoverTitleLayer';
import { aspectNumber, pageAspectOf } from '../board/balloonGeometry';
import { EmptyHint, IconButton, Segmented, cx, edgeFadeMask, useEdgeClip, useElementSize } from '../board/ui';
import { ReaderLanguagePicker, type ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { appT, readerLangTag, withoutFullStop } from '../i18n/readerStrings';
import { EndCard } from '../immersive/EndCard';
import { ImmersiveReader, pdfDownloadFailedNote, pdfDownloadNote, readerExportOptions, trimAspect, type ImmersiveReaderEndCard } from '../immersive/ImmersiveReader';
import { availableCachedPath, connectionHints, pageImageCache } from '../immersive/pageImageCache';
import { SlotContentView, slotImageSource, useReaderFrameUrl, type SlotImage } from '../immersive/ReaderSlot';
import { bookGeometry, bookViews, decideLayout, letterbox, viewIndexOfItem, type BookGeometry, type BookView, type LayoutPref } from '../immersive/readerLayout';
import { effectiveReader, readLayoutPref, readPosition, readPrefs, shouldOfferResume, writeLayoutPref, writePosition, type ReaderPrefs } from '../immersive/readerPrefs';
import { playPageTurn } from '../immersive/paperSound';
import { createUrlSync } from '../immersive/readerUrl';
import { useBackLayer } from '../mobile/backStack';
import { useDismissable } from '../../ds/dismissStack';
import { useFormFactor } from '../mobile/useFormFactor';
import { TouchCanvas } from '../mobile/touch/TouchCanvas';
import { RatingBadge } from '../safety/RatingBadge';
import { SafetyVeil } from '../safety/SafetyVeil';
import { PlateView } from '../timeline/PlateView';
import { usePrefersReducedMotion } from '../../studio/kit/motion';
import {
  IOS_FULLSCREEN_NOTE,
  enterFullscreen,
  exitFullscreen,
  isFullscreenActive,
  markIosFullscreenNoteSeen,
  onFullscreenChange,
  shouldShowIosFullscreenNote
} from '../../../services/fullscreen';
import { PaperTurnSurface, type PaperTurnHandle, type PaperTurnDirection } from './PaperTurnSurface';
import { useReaderSurface } from './readerCommand';
import { bookPageTotal, chapterStarts, clampIndex, coverAltOf, fieldLanguage, keyDelta, readerItems, resolvePageN, swipeDelta, tapDelta, isWithheld, pageNAt, type ReaderItem, type ReaderMode } from './readerModel';
import { pageProgress, pageVisualStatus } from '../board/boardModel';

import { FOCUS_ITEM, FOCUS_RING, Z } from '../../chat/studioDesign';
import { theirPagesHere } from '../handmade/theirHere';
/**
 * The author's own count, the one the stage strip says (shared/comic/stage.ts, whose words these are; counted here from
 * the picture itself, so a shared reader does not load the studio's stages): `drawn` pages have a picture, whatever is
 * left to do to it. `ready` ones have nothing left; the rest changed since, are being drawn again, or could not be.
 */
export interface DrawnCount {
  ready: number;
  total: number;
  drawn: number;
  outOfDate: number;
  redrawing: number;
  redrawFailed: number;
}

export const drawnCount = (doc: ComicDoc): DrawnCount => {
  const { ready, total } = pageProgress(doc);
  const count = { outOfDate: 0, redrawing: 0, redrawFailed: 0 };
  for (const p of doc.pages) {
    if (!p.render.asset || !canServeToOwner(p.render.asset)) continue;
    const status = pageVisualStatus(doc, p);
    if (status === 'stale') count.outOfDate += 1;
    else if (status === 'queued' || status === 'rendering') count.redrawing += 1;
    else if (status === 'failed') count.redrawFailed += 1;
  }
  return { ready, total, drawn: ready + count.outOfDate + count.redrawing + count.redrawFailed, ...count };
};

/** "6 of 12 pages drawn", "12 pages drawn · 12 changed", "All 12 pages drawn". */
export const drawnLabel = (d: DrawnCount): string => {
  const pages = `${d.total} ${d.total === 1 ? 'page' : 'pages'} drawn`;
  return [
    d.drawn < d.total ? `${d.drawn} of ${pages}` : d.ready === d.total && d.total > 1 ? `All ${pages}` : pages,
    d.outOfDate ? `${d.outOfDate} changed` : '',
    d.redrawing ? `${d.redrawing} redrawing` : '',
    d.redrawFailed ? `${d.redrawFailed} ${d.redrawFailed === 1 ? 'redraw' : 'redraws'} failed` : ''
  ]
    .filter(Boolean)
    .join(' · ');
};

export type ReaderChrome = 'docked' | 'auto-hide';
export type InlineLayoutChoice = 'auto' | 'single' | 'spread';

export interface ComicReaderViewProps {
  doc: ComicDoc;
  /** Signed / public URL for an asset; `width` asks for the best stored variant (studio urlFor). */
  urlFor: (asset?: AssetRef | string | null, opts?: { width?: number }) => string | undefined;
  /** Start in this mode ('page' = one page at a time). Not remembered (the host chose it). */
  initialMode?: ReaderMode;
  /** Extra toolbar controls (e.g. export buttons). */
  toolbarExtra?: React.ReactNode;
  className?: string;
  /** A page image failed to load or its signed link expired (the host re-signs). */
  onImageError?: () => void;
  /** Focus the reader on mount so the keyboard works immediately (default true). */
  autoFocus?: boolean;
  // ── contract §13.3 ──
  /** Start position: 1-based page number (0 = cover) or the cover. An undrawn page shows the nearest drawn one, honestly. */
  initialPage?: number | 'cover';
  /** Settled on a page (1-based; 0 = cover). */
  onPageChange?(n: number): void;
  onCopyPageLink?(n: number): Promise<boolean>;
  onPublicShare?(channel: 'native' | 'copy'): void;
  /** Write ?p= (and keep ?lang=) with history.replaceState as the reader settles (public reader only). */
  syncUrl?: boolean;
  /** A shared reader can sync the page while keeping its language choice local to the visit. */
  syncLanguageInUrl?: boolean;
  /** Reader language slot: the picker in the toolbar; the pages show that edition. */
  language?: ReaderLanguageSlot;
  /** End card extras (public reader: author, "Make your own", share link). Without it the book ends on its last page. */
  endCard?: ImmersiveReaderEndCard;
  /** Host default layout (an explicit, remembered user choice wins). */
  layout?: InlineLayoutChoice;
  /** Pinch / ctrl+wheel zoom on the page (default true; never in Scroll). */
  zoomable?: boolean;
  /** 'docked' (default): the toolbar stays; 'auto-hide': it overlays the page and hides while reading. */
  chrome?: ReaderChrome;
  /** Show a Share button that calls this. */
  onShare?(): void;
  /** Offer a PDF download (client-side, from the images this reader already shows). */
  allowDownload?: boolean;
  // ── additive ──
  /** Show "Full screen" that opens the immersive reader (instead of browser fullscreen of this box). */
  immersiveEntry?: boolean;
  /** Open straight into the immersive reader (call from a user gesture). */
  immersiveOnMount?: boolean;
  /** The immersive reader opened / closed (hosts hide their own chrome). */
  onImmersiveChange?(on: boolean): void;
  /** Content rating badge (the rating the publish gate assigned). */
  rating?: ContentRating;
  ratingReason?: string;
  /** Show "Report" (never pass it for the owner). Called with the current page (1-based; 0 = cover). */
  onReport?(page: number): void;
  /**
   * Host-provided download (replaces the built-in PDF here AND in the immersive reader it opens — a share
   * link's gated public download). It may resolve to its done line: the immersive reader shows it over its
   * full-screen room; inline, the host's own notice is the one on screen.
   */
  onDownload?(): Promise<string | void> | string | void;
  /**
   * A download offered inside the book only — the full-screen reader's HUD and the End cards — never in
   * this toolbar's ⋯ menu: for a host whose own header already carries Download (the share link's page),
   * so the full-screen reader opened from here still offers it (publish-share-reader-05). `onDownload` wins.
   */
  readerDownload?(): Promise<string | void> | string | void;
  /**
   * Show the browser full-screen button (default true). A host whose own "Read full screen" sits in
   * `toolbarExtra` (the studio Read tab at a compact height) turns it off: one Expand icon, not two.
   */
  fullscreenControl?: boolean;
  /**
   * Remember where the reader was and the layout picked (default true): the saved place behind "Continue from page N"
   * and the layout choice every reader of this device opens with. A preview of the reader (Review my comic's device
   * frames) passes false, so paging through it never moves the owner's own place.
   */
  rememberReading?: boolean;
  /**
   * Host notices (an export status, a draft-edition line) laid over the bottom of the page area, below
   * the toolbar: for a host whose pane is too short to stack them above the reader (the studio Read tab
   * at a compact height), so they never push the toolbar out of the pane. The reader's own notices join
   * them there at a compact height.
   */
  overlay?: React.ReactNode;
  /**
   * The author's working status in the toolbar ("7 of 12 pages drawn · 1 changed"), for the comic's owner in the
   * studio's Read tab only. Off by default: a reader of a shared or public comic never sees how far its drawing got.
   */
  showDrawnStatus?: boolean;
  /**
   * Handmade Books, the owner's reader only: page id → the cleaned handwritten pages its words came from. A page with
   * any shows an ink "Their page" that flips to them. Never passed by a shared or public reader.
   */
  theirPages?: Record<string, string[]>;
  /**
   * The owner's studio Read tab only: an action under "Nothing to read yet" (its "Read the plan" while pages are planned
   * but none is drawn). Never passed by a shared or public reader.
   */
  emptyAction?: React.ReactNode;
}

/** Reader ink on paper (same in both themes, like the immersive reading room). */
const READER_INK: React.CSSProperties = {
  ['--ds-reader-ink' as string]: '#3b3026',
  ['--ds-reader-ink-soft' as string]: '#5b4a3a',
  ['--ds-reader-ink-faint' as string]: '#8a7865',
  ['--ds-reader-wash' as string]: 'rgba(59,48,38,0.10)',
  ['--ds-reader-wash-strong' as string]: 'rgba(59,48,38,0.16)'
};

const CHROME_IDLE_MS = 2500;
const PAGE_SHADOW = 'shadow-[0_6px_30px_rgba(0,0,0,0.22)]';

/** Pinch-zoomed in by the browser (its own page zoom): drags pan the page, swipes and taps never turn it. */
const isViewportZoomed = (): boolean => typeof window !== 'undefined' && (window.visualViewport?.scale ?? 1) > 1.01;

const useViewportZoomed = (): boolean => {
  const [zoomed, setZoomed] = useState(isViewportZoomed);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const on = () => setZoomed(isViewportZoomed());
    on();
    vv.addEventListener('resize', on);
    return () => vv.removeEventListener('resize', on);
  }, []);
  return zoomed;
};

type Pos = { key: string | null; end: boolean };

/** The settled page number of a view (End card / back endpaper / back cover: the last page). */
const pageNOfView = (views: BookView[], items: ReaderItem[], view: number): number => pageNAt(items, views[view]?.items);

/** Scroll mode: one page (or the cover) at full column width, natively lazy. */
const ScrollPage: React.FC<{
  doc: ComicDoc;
  item: ReaderItem;
  img: SlotImage;
  paper: boolean;
  eager: boolean;
  /** The cover's name in the reading language ("Cover of {title}") and its still-loading name. */
  coverAlt: string;
  loadingCoverLabel: string;
  onImageError?: () => void;
}> = ({ doc, item, img, paper, eager, coverAlt, loadingCoverLabel, onImageError }) => {
  const frameUrl = useReaderFrameUrl(img.urlFor);
  // A plate's figures (Meet the cast crops), at the width the page slots use for them.
  const plateUrl = useCallback((path: string) => frameUrl(path, 480), [frameUrl]);
  const aspect = item.asset?.w && item.asset.h ? item.asset.w / item.asset.h : item.page ? pageAspectOf(doc, item.page) : aspectNumber(doc.format.pageAspect);
  if (isWithheld(item)) {
    // Never fetched, never an <img>: a neutral tile in the page's place.
    return (
      <div data-testid="reader-page" data-key={item.key} className="relative w-full overflow-hidden rounded-sm" style={{ aspectRatio: String(aspect) }}>
        <div className="absolute inset-0">
          <SafetyVeil asset={item.asset} rating={PLATFORM_CEILING}>
            {null}
          </SafetyVeil>
        </div>
      </div>
    );
  }
  if (item.kind === 'plate') {
    // A page drawn by software (Meet the cast): PlateView at the book's trim, its figures through the host's own url
    // resolver (a public reader's resolves only published crops). Never a cover: no loading tile, no cover title.
    return (
      <div data-testid="reader-page" data-key={item.key} data-plate={item.plate} className={cx('relative w-full overflow-hidden', PAGE_SHADOW)} style={{ aspectRatio: String(aspect) }}>
        {item.plate && <PlateView doc={doc} kind={item.plate} part={item.part} urlFor={plateUrl} className="absolute inset-0 block h-full w-full" />}
      </div>
    );
  }
  if (item.page) {
    return (
      <div data-testid="reader-page" data-key={item.key} className={cx('w-full', PAGE_SHADOW)}>
        <ComicPageView
          doc={doc}
          page={item.page}
          imageUrl={item.asset ? img.urlFor(item.asset) : undefined}
          urlForPath={frameUrl}
          onSourceError={onImageError}
          srcWidth={(w) => slotImageSource(item, w, img)?.url}
          loading={eager ? 'eager' : 'lazy'}
          develop={false}
          stillLoading
          paper={paper}
          onImageError={onImageError}
        />
      </div>
    );
  }
  const url = slotImageSource(item, 800, img)?.url;
  const cover = coverAltOf(doc, coverAlt);
  return (
    <div data-testid="reader-page" data-key={item.key} className={cx('relative w-full overflow-hidden bg-white', PAGE_SHADOW)} style={{ aspectRatio: String(aspect) }}>
      {url ? (
        // The cover's own description is English (COVER_ALT_LANG) and says so, inside any edition.
        <img src={url} alt={cover.alt} lang={cover.lang} loading={eager ? 'eager' : 'lazy'} className="absolute inset-0 h-full w-full object-contain" onError={onImageError} />
      ) : (
        // Still paper, never a shimmer: the reader animates transform and opacity only.
        <div className="absolute inset-0" role="img" aria-label={loadingCoverLabel} style={{ background: 'var(--ds-reader-paper-back)' }} />
      )}
      {/* A textless cover's typed title (cover.lettering 'overlay'), as in page mode; nothing for a painted one. */}
      <CoverTitleLayer doc={doc} aspect={aspect} />
    </div>
  );
};

export interface ReaderMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect(): void;
  disabled?: boolean;
}

/** A small reader menu (⋯ / Download): a disclosure with real buttons; Esc and an outside tap close it. */
export const ReaderMenu: React.FC<{ label: string; items: ReaderMenuItem[]; icon?: React.ReactNode; className?: string }> = ({ label, items, icon, className }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  /** Esc's close: the menu goes and focus goes back to its button. */
  const dismiss = useCallback(() => {
    setOpen(false);
    ref.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus();
  }, []);
  // A Back (the iOS app's Studio Back) closes the menu before the reader under it, as Esc does.
  useDismissable(open, dismiss);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      dismiss();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, dismiss]);
  if (!items.length) return null;
  return (
    <div ref={ref} className={cx('relative', className)}>
      <IconButton label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon ?? <MoreHorizontal className="h-4 w-4" />}
      </IconButton>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="absolute right-0 top-full z-30 mt-1 min-w-[12rem] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] p-1 shadow-[0_8px_30px_rgba(0,0,0,0.18)] backdrop-blur-md"
        >
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_ITEM} disabled:opacity-50 [&>svg]:shrink-0`}
            >
              {it.icon}
              {/* Long labels wrap instead of hiding their end: at 320 px "Download page images (.zip) (Telugu)"
                  still names the edition it downloads. */}
              <span data-menu-label="" className="min-w-0 flex-1 whitespace-normal leading-snug [overflow-wrap:anywhere]">
                {it.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const ComicReaderView: React.FC<ComicReaderViewProps> = ({
  doc,
  urlFor,
  initialMode,
  toolbarExtra,
  emptyAction,
  className,
  onImageError,
  autoFocus = true,
  initialPage,
  onPageChange,
  onCopyPageLink,
  onPublicShare,
  syncUrl = false,
  syncLanguageInUrl = true,
  language,
  endCard,
  layout: hostLayout,
  zoomable = true,
  chrome = 'docked',
  onShare,
  allowDownload = false,
  immersiveEntry = false,
  immersiveOnMount = false,
  onImmersiveChange,
  rating,
  ratingReason,
  onReport,
  onDownload,
  readerDownload,
  fullscreenControl = true,
  rememberReading = true,
  overlay,
  showDrawnStatus = false,
  theirPages
}) => {
  // ── Document (keyed on the language CODE: a host's inline slot object must not re-localize) ──
  const lang = language?.current;
  const localized = useMemo(() => (lang ? localizeDoc(doc, lang) : doc), [doc, lang]);
  const items = useMemo(() => readerItems(localized), [localized]);
  // The reader's own words are the app's (English, owner decision 24), whatever edition is on screen: only the comic's
  // lettering, title and logline change language.
  const t = appT;
  const fallback = useMemo(() => (localized !== doc ? fallbackLineIds(localized) : []), [localized, doc]);
  const drawnPages = items.filter(item => item.kind === 'page').length;
  // "Page N of M" names the book's page count (drawn or not), never the number drawn so far.
  const totalPages = bookPageTotal(localized);
  // The cover's name when it has no description of its own, in the app's words like the rest of the reader.
  const coverAlt = t('coverOf', { title: localized.cover.title || localized.brief.title || 'Untitled comic' });
  const rtl = localized.format.readingDirection === 'rtl';
  const kind = localized.format.kind;
  const trim = useMemo(() => trimAspect(items, aspectNumber(localized.format.pageAspect)), [items, localized.format.pageAspect]);
  const firstPageRight = bookOf(localized).firstPageRight;
  const creator = readerOf(localized);
  // The comic's own words that are never translated (chapter names, the cast, credits, the dedication) say its source language.
  const sourceLang = readerLangTag(doc.format.language || 'en');
  // Stable per doc (never keyed on cache events: geometry and preloading must not churn as images land). A page with a
  // page design (LAY-4) reads on its plate, so its slot takes the plate's shape, as in the full-screen reader (the
  // plate's faces arriving re-measure it).
  const plateFonts = useFontGeneration();
  const aspectOf = useCallback(
    (i: number): number => {
      const it = items[i];
      if (!it) return trim;
      const a = it.asset;
      return itemAspect(localized, it, a?.w && a.h ? a.w / a.h : it.page ? pageAspectOf(localized, it.page) : trim);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, trim, localized, plateFonts]
  );

  // ── Device, prefs ─────────────────────────────────────────────────────────
  const ff = useFormFactor();
  // The reader's own settings (the full-screen reader's sheet writes them): turn style, sound, Reduce motion. Read again
  // when the full-screen reader closes, so a change made there applies here at once.
  const [prefs, setPrefs] = useState<ReaderPrefs>(readPrefs);
  // Reduce motion: the OS setting, the device's, or the reader's own; every turn then lands at once.
  const reduced = usePrefersReducedMotion() || ff.reducedMotion || prefs.reduceMotion;
  // Phone landscape: the host pane is ~100 px tall, so the toolbar is one dense row (icon-only
  // segments, no wrapping) — ui-findings 2026-10-29, board/read at 734×343.
  const compactH = ff.heightClass === 'compact';
  // The turn style: the reader's choice, else the creator's, else the page flip (readerPrefs turnStyleFor).
  const eff = useMemo(() => effectiveReader(creator, prefs, kind), [creator, prefs, kind]);
  const net = useMemo(() => connectionHints(), []);
  const img = useMemo<SlotImage>(
    () => ({ urlFor, dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, saveData: ff.saveData || net.saveData, original: false }),
    [urlFor, ff.saveData, net.saveData]
  );

  // ── Layout ────────────────────────────────────────────────────────────────
  const [pref, setPref] = useState<LayoutPref>(() => {
    if (initialMode) return initialMode === 'page' ? 'single' : initialMode;
    const stored = readLayoutPref();
    return stored !== 'auto' ? stored : hostLayout ?? 'auto';
  });
  const pagedPref = useRef<LayoutPref>(pref === 'scroll' ? hostLayout ?? 'auto' : pref);
  const rootRef = useRef<HTMLDivElement>(null);
  const [rootSizeRef, rootSize] = useElementSize<HTMLDivElement>();
  const [stageRef, stage] = useElementSize<HTMLDivElement>();
  // The stage box is a size ref AND, fit to width (a webtoon, a phone in landscape), the page's vertical scroller.
  const stageScroller = useRef<HTMLDivElement | null>(null);
  const setStageBox = useCallback(
    (el: HTMLDivElement | null) => {
      stageScroller.current = el;
      stageRef(el);
    },
    [stageRef]
  );
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 768;
  const boxW = rootSize.width || winW;
  const boxH = rootSize.height || winH;
  // One toolbar row whenever a second one would appear: a compact height (the pane is too short for it) or a narrow
  // box (a phone in portrait, 360 px), where the leading controls scroll sideways and the trailing group (the menus
  // and Full screen) keeps its place on the row instead of dropping under it.
  const oneRow = compactH || boxW < 560;
  // Phone-narrow (under 400 px), the one row also holds the pinned arrows: the counter shrinks to "3/12" (the whole
  // "Page 2 · 3/12" is still read out), Share moves into the More menu, and when four controls would still trail the
  // row (an embed's link, the language, More and Full screen), Full screen joins the menu too. At 320 px every
  // control then stays on the screen.
  const tight = oneRow && boxW < 400;
  // Where this box sits on the screen (ui-findings 2026-10-29): a dual-screen hinge matters only when
  // the box actually spans the fold (the studio's board pane sits on ONE segment; the public reader
  // spans both), and the home-indicator inset only when the box ends at the screen's bottom edge (a
  // split pane on a tablet / foldable — the public reader and the phone studio already pad for it).
  const [frame, setFrame] = useState({ left: 0, flushBottom: false });
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const measure = () => {
      const el = rootRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const next = { left: r.left, flushBottom: r.height > 0 && r.bottom >= window.innerHeight - 1 };
      setFrame((prev) => (prev.left === next.left && prev.flushBottom === next.flushBottom ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [rootSize.width, rootSize.height, ff.segments]);
  /** The fold in THIS box's coordinates, when the box spans it with room on both sides. */
  const hingeX = useMemo(() => {
    const s = ff.segments;
    if (s.count !== 2 || s.axis !== 'horizontal' || !s.hinge) return null;
    const start = s.hinge.start - frame.left;
    const end = s.hinge.end - frame.left;
    return start >= 80 && end <= boxW - 80 ? { start, end } : null;
  }, [ff.segments, frame.left, boxW]);
  const decision = useMemo(
    () => decideLayout({ vw: boxW, vh: boxH, kind, pref, storyPages: drawnPages, pageAspect: trim, widthClass: ff.widthClass, heightClass: ff.heightClass, segments: hingeX ? ff.segments : undefined }),
    [boxW, boxH, kind, pref, drawnPages, trim, ff.widthClass, ff.heightClass, hingeX, ff.segments]
  );
  const layout = decision.layout;
  const viewLayout = layout === 'spread' ? 'spread' : 'single';
  const views = useMemo(() => bookViews(items, viewLayout, { endCard: !!endCard, firstPageRight }), [items, viewLayout, endCard, firstPageRight]);

  // ── Position (anchored on the item key, so live doc updates never jump) ──
  const [note, setNote] = useState<string | null>(() => {
    // The honest fallback note for an undrawn deep-linked page.
    if (initialPage === undefined || initialPage === 'cover' || !items.length) return null;
    const r = resolvePageN(items, initialPage);
    return r.exact ? null : `Page ${initialPage} isn’t drawn yet — showing ${r.shownN ? `page ${r.shownN}` : 'the cover'}.`;
  });
  const [pos, setPos] = useState<Pos>(() => {
    if (initialPage === undefined || !items.length) return { key: items[0]?.key ?? null, end: false };
    const r = resolvePageN(items, initialPage === 'cover' ? 0 : initialPage);
    return { key: items[r.index]?.key ?? null, end: false };
  });
  const itemIdx = Math.max(0, pos.key ? items.findIndex((i) => i.key === pos.key) : 0);
  // Handmade Books (owner only): the handwritten page(s) of the page on screen, flipped to with "Their page". Opening
  // moves the focus to the sheet's close button (a screen reader lands on the handwritten page); Escape or the close
  // button shuts it and the focus goes back to the toggle.
  const [theirOpen, setTheirOpen] = useState(false);
  const theirSheet = useRef<HTMLDivElement>(null);
  const theirToggle = useRef<HTMLButtonElement>(null);
  const closeTheirPage = useCallback(() => {
    const inside = typeof document !== 'undefined' && !!theirSheet.current?.contains(document.activeElement);
    setTheirOpen(false);
    if (inside) (theirToggle.current ?? rootRef.current)?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (theirOpen) theirSheet.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [theirOpen]);
  const viewIdx = clampIndex(pos.end ? views.length - 1 : viewIndexOfItem(views, itemIdx), views.length);
  const currentView = views[viewIdx];
  const atEnd = !!currentView && !currentView.items.length;
  // The comic page(s) on screen: the one being read in scroll, both pages of a spread.
  const herePageKey = (layout === 'scroll' ? [items[itemIdx]?.page?.id] : (currentView?.items ?? []).map((i) => items[i]?.page?.id))
    .filter((id): id is string => !!id)
    .join(',');
  const theirHere = useMemo(() => theirPagesHere(theirPages, herePageKey ? herePageKey.split(',') : []), [theirPages, herePageKey]);
  // A Back (the iOS app's Studio Back) shuts the handwritten page before the reader, as Escape does.
  useDismissable(theirOpen && theirHere.length > 0, closeTheirPage);
  // A turn closes the handwritten page (it belonged to the page before).
  useEffect(() => closeTheirPage(), [herePageKey, closeTheirPage]);

  const turnRef = useRef<PaperTurnHandle>(null);
  /** The next view change is a jump (Home, End, Read again), never one step back: the scroll reset below reads it. */
  const jumped = useRef(false);
  const goToView = useCallback(
    (v: number) => {
      const target = views[clampIndex(v, views.length)];
      if (!target) return;
      const first = target.items[0];
      if (first === undefined) setPos({ key: items[items.length - 1]?.key ?? null, end: true });
      else setPos({ key: items[first]?.key ?? null, end: false });
    },
    [views, items]
  );

  // ── Chrome (auto-hide) ────────────────────────────────────────────────────
  const autoHide = chrome === 'auto-hide';
  const [chromeShown, setChromeShown] = useState(true);
  const chromeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarSizeRef, toolbarSize] = useElementSize<HTMLDivElement>();
  // Compact height: the toolbar's leading controls (mode, page arrows, counter, chips) scroll sideways
  // with a fade when the one row can't hold them — never squeezed to nothing, never clipped by the pane.
  // Only that part scrolls: the trailing group keeps its popovers (⋯, the language menu) unclipped.
  const leadRef = useRef<HTMLDivElement>(null);
  const { clip: leadClip, measure: measureLead } = useEdgeClip(leadRef, [oneRow, layout, rtl, fallback.length, rating, items.length]);
  const pokeChrome = useCallback(
    (show = true) => {
      if (!autoHide) return;
      if (chromeTimer.current) clearTimeout(chromeTimer.current);
      if (show) setChromeShown(true);
      const hide = () => {
        // The toolbar stays while one of its controls has keyboard focus.
        if (typeof document !== 'undefined' && toolbarRef.current?.contains(document.activeElement)) {
          chromeTimer.current = setTimeout(hide, CHROME_IDLE_MS);
          return;
        }
        setChromeShown(false);
      };
      chromeTimer.current = setTimeout(hide, CHROME_IDLE_MS);
    },
    [autoHide]
  );
  useEffect(() => {
    if (autoHide) pokeChrome(true);
    else setChromeShown(true);
    return () => {
      if (chromeTimer.current) clearTimeout(chromeTimer.current);
    };
  }, [autoHide, pokeChrome]);
  const hideChromeNow = useCallback(() => {
    if (!autoHide) return;
    if (typeof document !== 'undefined' && toolbarRef.current?.contains(document.activeElement)) return;
    if (chromeTimer.current) clearTimeout(chromeTimer.current);
    setChromeShown(false);
  }, [autoHide]);

  // ── Zoom ──────────────────────────────────────────────────────────────────
  const zoomRef = useRef(1);
  const canZoom = zoomable && layout !== 'scroll' && decision.fit !== 'width';
  // Dual-screen: one canvas per segment, so the effective zoom is the largest of them.
  const paneZoom = useRef<Record<string, number>>({});
  const setPaneZoom = (id: string, s: number) => {
    paneZoom.current[id] = s;
    zoomRef.current = Math.max(1, ...Object.values(paneZoom.current));
  };

  // ── Navigation ────────────────────────────────────────────────────────────
  const scrollRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; id: number; onPaper: boolean } | null>(null);
  // Safe gestures: every pointer on the stage is tracked; once a second one touches down (a pinch) the swipe
  // candidate is gone and nothing turns until every finger is up, whichever lifts first.
  const pointers = useRef(new Set<number>());
  const multiPointer = useRef(false);
  // The browser's own zoom (where the reader has none of its own, e.g. fit to width): touch-action can only change
  // between gestures, so it follows the zoom level — at 1x vertical pans and pinch-zoom go to the browser and
  // horizontal swipes to us; zoomed in, the browser pans in every direction.
  const viewportZoomed = useViewportZoomed();
  /** The page is zoomed in (the reader's canvas or the browser): a drag pans, swipes and taps never turn. */
  const zoomedIn = () => zoomRef.current > 1.05 || isViewportZoomed();
  // Swipes and taps pause while zoomed (a drag pans the page instead; the stage handlers check
  // zoomedIn()). An explicit control — a toolbar arrow, a key, a mouse side zone — always turns, and
  // TouchCanvas snaps back to fit on the new page (resetKey), so no button is ever dead. (The invisible
  // side zones pause only while the browser itself is pinch-zoomed: a click there is a pan.)
  const commitTurn = useCallback((direction: PaperTurnDirection) => {
    setNote(null);
    goToView(viewIdx + direction);
    hideChromeNow();
    // The reader's page-turn sound (off unless they turned it on), as the new page comes in.
    if (prefs.sound && !reduced && views[viewIdx + direction]) playPageTurn('turn');
  }, [goToView, viewIdx, hideChromeNow, prefs.sound, reduced, views]);
  const go = useCallback(
    (delta: number) => {
      if (!delta) return;
      if (layout === 'scroll') {
        const container = scrollRef.current;
        if (!container) return;
        const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-testid="reader-page"]'));
        const top = container.scrollTop;
        const idx = nodes.findIndex((n) => n.offsetTop >= top - 4);
        const target = nodes[clampIndex((idx < 0 ? 0 : idx) + delta, nodes.length)];
        target?.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        return;
      }
      const direction = delta > 0 ? 1 : -1;
      if (turnRef.current) turnRef.current.turn(direction);
      else commitTurn(direction);
    },
    [layout, reduced, commitTurn]
  );

  const setLayoutChoice = (p: LayoutPref) => {
    if (p !== 'scroll') pagedPref.current = p;
    if (p === pref) return;
    turnRef.current?.cancel();
    setPref(p);
    if (rememberReading) writeLayoutPref(p);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // The immersive reader portals out of this box, but React still bubbles its keys here: it owns them.
    if (immersive || e.defaultPrevented) return;
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    // "Their page" closes first: Escape goes back to the comic page, never out of full screen behind it.
    if (e.key === 'Escape' && theirOpen) {
      e.preventDefault();
      closeTheirPage();
      return;
    }
    if (e.key === 'Escape' && viewportFullscreen) {
      e.preventDefault();
      leaveViewportFullscreen();
      return;
    }
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).closest?.('button,a[href],[role="button"],[role="radio"]')) return;
    if ((e.target as HTMLElement).closest?.('[role="menu"],[role="listbox"]')) return;
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (layout === 'scroll') {
        const c = scrollRef.current;
        if (c) c.scrollTop = e.key === 'Home' ? 0 : c.scrollHeight;
      } else {
        // Home and End turn the page as every other turn does (the flip swings the first or last view in).
        const target = e.key === 'Home' ? 0 : views.length - 1;
        if (target === viewIdx) return;
        const move = () => {
          setNote(null);
          // A jump, never one step back: even from the second view, Home opens the first page at its top.
          jumped.current = true;
          goToView(target);
          hideChromeNow();
          // The page-turn sound, as on every other turn.
          if (prefs.sound && !reduced) playPageTurn('turn');
        };
        if (turnRef.current) turnRef.current.jump(target > viewIdx ? 1 : -1, move, viewPreview(target));
        else move();
      }
      return;
    }
    // In scroll mode Space/PageUp/PageDown keep their native scrolling.
    if (layout === 'scroll' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const delta = keyDelta(e.key, rtl);
    if (!delta) return;
    e.preventDefault();
    go(delta);
  };

  // Keyboard works right away.
  useEffect(() => {
    if (autoFocus) rootRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Full screen of this box (only without the immersive entry). Native state comes only from fullscreenchange; the
  // viewport mode is the fallback when the browser has no API (iPhone) or refuses. Either counts as full screen.
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  const [showIosNote, setShowIosNote] = useState(false);
  const fullscreen = nativeFullscreen || viewportFullscreen;
  useEffect(() => onFullscreenChange(() => setNativeFullscreen(isFullscreenActive(rootRef.current))), []);
  // The viewport mode is a layer on the Back stack: Back leaves it (the comic stays open); leaving it with a control
  // (Exit, Esc) or unmounting in it pops its entry, so Back is never dead and never lands on a stale entry.
  useBackLayer(viewportFullscreen, () => setViewportFullscreen(false), 'fullscreen', 'route');

  // The viewport mode locks the page behind the reader (no rubber-band scrolling of the site underneath).
  useEffect(() => {
    if (!viewportFullscreen) return;
    const html = document.documentElement;
    const body = document.body;
    const prev = [html.style.overflow, body.style.overflow];
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev[0];
      body.style.overflow = prev[1];
    };
  }, [viewportFullscreen]);

  const enterViewportFullscreen = useCallback(() => {
    setViewportFullscreen(true);
    if (shouldShowIosFullscreenNote()) {
      markIosFullscreenNoteSeen();
      setShowIosNote(true);
    }
  }, []);
  const leaveViewportFullscreen = useCallback(() => setViewportFullscreen(false), []);

  // Called synchronously from the tap (full screen is only granted inside the user gesture); never throws, and the
  // label never flips before the browser says so.
  const toggleFullscreen = () => {
    if (viewportFullscreen) {
      leaveViewportFullscreen();
      return;
    }
    if (isFullscreenActive(rootRef.current)) {
      exitFullscreen();
      return;
    }
    enterFullscreen(rootRef.current, { onFallback: enterViewportFullscreen });
  };

  // ── Immersive ─────────────────────────────────────────────────────────────
  const [immersive, setImmersive] = useState<{ page: number | 'cover'; intro: boolean } | null>(() =>
    immersiveOnMount ? { page: initialPage ?? 'cover', intro: initialPage === undefined } : null
  );
  const immersivePage = useRef<number | null>(null);
  const immersiveOn = !!immersive;
  useEffect(() => {
    onImmersiveChange?.(immersiveOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [immersiveOn]);
  const openImmersive = () => {
    turnRef.current?.cancel();
    immersivePage.current = null;
    const first = currentView?.items[0];
    const n = layout === 'scroll' ? pageNAt(items, [itemIdx]) : pageNOfView(views, items, viewIdx);
    const onCover = layout === 'scroll' ? items[itemIdx]?.kind === 'cover' : first !== undefined && items[first]?.kind === 'cover';
    setImmersive({ page: onCover || !n ? 'cover' : n, intro: false });
  };
  const closeImmersive = useCallback(() => {
    const n = immersivePage.current;
    setImmersive(null);
    setPrefs(readPrefs());
    if (n !== null && items.length) {
      const r = resolvePageN(items, n);
      setPos({ key: items[r.index]?.key ?? null, end: false });
    }
    rootRef.current?.focus({ preventScroll: true });
  }, [items]);

  // ── Settled page: host callback, ?p= sync, resume position ───────────────
  const urlSync = useMemo(() => (syncUrl ? createUrlSync() : null), [syncUrl]);
  useEffect(() => () => urlSync?.flush(), [urlSync]);
  const settled = useRef(false);
  const settledN = layout === 'scroll' ? null : pageNOfView(views, items, viewIdx);
  const settledKey = layout === 'scroll' ? null : `${currentView?.key ?? ''}|${pos.end ? 'end' : ''}`;
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;
  const reportPage = useCallback(
    (n: number, key: string | null) => {
      onPageChangeRef.current?.(n);
      if (!settled.current) {
        // Opening never rewrites the link or the saved position (the resume chip still offers it).
        settled.current = true;
        return;
      }
      if (key && rememberReading) writePosition(doc.id, { key, at: Date.now() });
      if (urlSync && !immersiveOn) urlSync.schedule({ p: n, ...(syncLanguageInUrl && lang && !sameLanguage(lang, doc.format.language) ? { lang } : {}) });
    },
    [doc.id, urlSync, immersiveOn, syncLanguageInUrl, lang, doc.format.language, rememberReading]
  );
  useEffect(() => {
    if (settledN === null) {
      settled.current = true; // Scroll reports from its scroll position; opening is not a move
      return;
    }
    if (!items.length) return;
    reportPage(settledN, pos.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledKey]);

  // The app's fold-to-turn (`window.dsReader.next()`, reader/readerCommand.ts): the same Next as a swipe or the arrow,
  // answered from the same settled locator `?p=` writes. The full-screen reader, once open, answers instead.
  const commandKey = layout === 'scroll' ? `s:${items[itemIdx]?.key ?? ''}` : settledKey;
  useReaderSurface(
    {
      spot: () => {
        if (!items.length || !commandKey) return null;
        const scroll = layout === 'scroll';
        return {
          key: commandKey,
          page: scroll ? pageNAt(items, [itemIdx]) : pageNOfView(views, items, viewIdx),
          pages: totalPages,
          lang: lang || localized.format.language || 'en',
          atEnd: scroll ? itemIdx >= items.length - 1 : viewIdx >= views.length - 1
        };
      },
      busy: () => immersiveOn || theirOpen || !!turnRef.current?.busy(),
      next: () => go(1),
      continuous: layout === 'scroll'
    },
    commandKey
  );

  // Resume: "Continue from page N" (offered, never jumped to on its own; never over a deep link).
  const [resume, setResume] = useState<{ key: string; n: number } | null>(() => {
    if (initialPage !== undefined || immersiveOnMount) return null;
    const p = readPosition(doc.id);
    if (!p) return null;
    const idx = items.findIndex((i) => i.key === p.key);
    if (idx < 0 || !shouldOfferResume(p, idx, Date.now())) return null;
    return { key: p.key, n: pageNAt(items, [idx]) };
  });
  useEffect(() => {
    if (resume && pos.key === resume.key) setResume(null);
  }, [pos.key, resume]);

  // ── Scroll mode: settle on the page in view ───────────────────────────────
  const scrollTick = useRef<number | null>(null);
  const lastScrollTop = useRef(0);
  const onScroll = () => {
    const c = scrollRef.current;
    if (!c) return;
    if (autoHide) {
      const dy = c.scrollTop - lastScrollTop.current;
      if (dy > 24) hideChromeNow();
      else if (dy < -24) pokeChrome(true);
      if (Math.abs(dy) > 24) lastScrollTop.current = c.scrollTop;
    }
    if (scrollTick.current !== null || typeof requestAnimationFrame === 'undefined') return;
    scrollTick.current = requestAnimationFrame(() => {
      scrollTick.current = null;
      const nodes = Array.from(c.querySelectorAll<HTMLElement>('[data-testid="reader-page"]'));
      const line = c.scrollTop + c.clientHeight / 3;
      let at = 0;
      nodes.forEach((n, i) => {
        if (n.offsetTop <= line) at = i;
      });
      const item = items[at];
      if (!item || item.key === pos.key) return;
      setPos({ key: item.key, end: false });
      reportPage(pageNAt(items, [at]), item.key);
    });
  };
  useEffect(
    () => () => {
      if (scrollTick.current !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(scrollTick.current);
    },
    []
  );
  // Entering Scroll keeps your place.
  useLayoutEffect(() => {
    if (layout !== 'scroll' || !pos.key) return;
    const node = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('[data-testid="reader-page"]') ?? []).find((n) => n.dataset.key === pos.key);
    if (node && scrollRef.current) scrollRef.current.scrollTop = node.offsetTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  // ── Geometry + polite preloading ──────────────────────────────────────────
  const stageW = stage.width || boxW;
  const stageH = stage.height || Math.max(1, boxH - (autoHide ? 0 : 48));
  // Dual-screen, one page at a time: the page lays on ONE segment (the recto: right for LTR, left for
  // RTL), never across the fold. Spreads put one page per segment through the geometry's hinge.
  const singleSeg = useMemo(
    () => (hingeX && layout !== 'scroll' && !decision.perSegment ? (rtl ? { x: 0, w: hingeX.start } : { x: hingeX.end, w: Math.max(1, stageW - hingeX.end) }) : null),
    [hingeX, layout, decision.perSegment, rtl, stageW]
  );
  const geometryFor = useCallback((view: BookView) => {
    if (singleSeg) {
      const g = bookGeometry({ view, stage: { w: singleSeg.w, h: stageH }, layout: viewLayout, rtl, aspectOf, pageAspect: trim, fit: decision.fit, widthClass: ff.widthClass });
      return { ...g, book: { ...g.book, x: g.book.x + singleSeg.x } };
    }
    return bookGeometry({ view, stage: { w: stageW, h: stageH }, layout: viewLayout, rtl, aspectOf, pageAspect: trim, fit: decision.fit, widthClass: ff.widthClass, hinge: decision.perSegment && hingeX ? hingeX : undefined });
  }, [stageW, stageH, viewLayout, rtl, aspectOf, trim, decision.fit, decision.perSegment, ff.widthClass, hingeX, singleSeg]);
  const geo = useMemo(() => currentView && layout !== 'scroll' ? geometryFor(currentView) : null, [currentView, layout, geometryFor]);
  // Fit to width, the page scrolls inside the stage box: a new page opens at its top, and the page before it (one step
  // back) at its foot, where you left it; never mid-page where the last one was scrolled to. Home and End (and Read
  // again) open at the top: they mark their turn a jump, so Home from the second view is not taken for one step back.
  // Read in the render that shows the new page: lastView is the page before it until the reset runs.
  const lastView = useRef(viewIdx);
  const stepBack = !jumped.current && viewIdx === lastView.current - 1;
  useLayoutEffect(() => {
    jumped.current = false;
    lastView.current = viewIdx;
    const box = stageScroller.current;
    if (!box || decision.fit !== 'width' || layout === 'scroll') return;
    box.scrollTop = stepBack ? box.scrollHeight : 0;
  }, [currentView?.key, decision.fit, layout]);
  // A page taller than its window (fit to width) swings about the middle of what shows of it, where the reset above
  // opens it (its top, or one step back its foot), never about the middle of the whole tall page: otherwise the visible
  // slice shears instead of swinging in from the spine.
  const flipOriginY = decision.fit === 'width' && geo && geo.book.h > stageH + 1
    ? Math.round(Math.max(0, Math.min(geo.book.h, stepBack ? geo.book.h + 12 - stageH / 2 : stageH / 2 - geo.book.y)))
    : undefined;
  /** The zoomable canvases: one over the stage, or one per segment on a dual-screen device. */
  const panes = useMemo(() => {
    if (!geo) return [];
    const all = geo.slots.map((_, i) => i);
    if (hingeX && decision.perSegment) {
      const side = (s: 'left' | 'right') => all.filter((i) => geo.slots[i].side === s);
      return [
        { id: 'left', label: 'Zoomable left page', x: 0, w: hingeX.start, slots: side('left') },
        { id: 'right', label: 'Zoomable right page', x: hingeX.end, w: Math.max(1, stageW - hingeX.end), slots: side('right') }
      ].filter((p) => p.slots.some((i) => geo.slots[i].content.kind !== 'blank'));
    }
    if (singleSeg) return [{ id: 'page', label: 'Zoomable page', x: singleSeg.x, w: singleSeg.w, slots: all }];
    return [{ id: 'page', label: 'Zoomable page', x: 0, w: stageW, slots: all }];
  }, [geo, hingeX, decision.perSegment, singleSeg, stageW]);
  const paneIds = panes.map((p) => p.id).join('|');
  useEffect(() => {
    // Canvases snap back to fit on a turn (resetKey); forget zooms of canvases that are gone.
    paneZoom.current = {};
    zoomRef.current = 1;
  }, [currentView?.key, paneIds]);
  useEffect(() => {
    if (layout === 'scroll' || !geo || immersiveOn || typeof window === 'undefined') return;
    const sourceOf = (i: number) => {
      const it = items[i];
      return it ? slotImageSource(it, letterbox(geo.page.w, geo.page.h, aspectOf(i)).w, img) : undefined;
    };
    const keep = views
      .slice(Math.max(0, viewIdx - 2), viewIdx + 3)
      .flatMap((v) => v.items)
      .flatMap((i) => [items[i]?.asset?.path, sourceOf(i)?.path])
      .map((path) => availableCachedPath(path, img.urlFor)).filter((path): path is string => !!path);
    pageImageCache.retain(keep);
    const controller = new AbortController();
    // The page on screen first: on a slow phone connection, parallel downloads made it arrive last. Only once the
    // current view has landed (loaded or failed — a failed page never blocks the next) is the NEXT view preloaded,
    // and only that one; the one after follows when you turn. The current view's own slots request the same
    // paths at 'now', so this joins their downloads rather than adding any.
    const sources = (v: number) =>
      (views[v]?.items ?? []).map(sourceOf).filter((src): src is { path: string; url: string } => !!src?.url);
    const preloadNext = () => {
      if (controller.signal.aborted) return;
      for (const src of sources(viewIdx + 1)) void pageImageCache.ensure(src.path, src.url, 'next', controller.signal);
    };
    void Promise.all(sources(viewIdx).map((src) => pageImageCache.ensure(src.path, src.url, 'now'))).then(preloadNext);
    return () => controller.abort();
  }, [layout, geo, immersiveOn, items, views, viewIdx, aspectOf, img]);

  // ── Download (client-side PDF from the images already served; withheld pages never included) ──
  const [downloading, setDownloading] = useState(false);
  const downloadingRef = useRef(false);
  // The host's download (its toolbar menu entry, or the book-only one) replaces the built-in PDF.
  const hostDownload = onDownload ?? readerDownload;
  const download = useCallback(async () => {
    // Synchronous guard: a double tap never starts two exports.
    if (downloadingRef.current) return;
    if (hostDownload) {
      // The host's download (a share link's gated one). Inline, the host's own notice is on screen, so its
      // returned line is not repeated here (the full-screen reader, which covers that notice, shows it).
      downloadingRef.current = true;
      setDownloading(true);
      try {
        await hostDownload();
      } catch (err) {
        setNote(pdfDownloadFailedNote(err));
      } finally {
        downloadingRef.current = false;
        setDownloading(false);
      }
      return;
    }
    downloadingRef.current = true;
    setDownloading(true);
    setNote('Preparing the PDF…');
    try {
      const { exportComicPdf } = await import('../export/pdfExport');
      const safeUrlFor = (a?: AssetRef | string | null) => (a && typeof a === 'object' && !canServeToOwner(a) ? undefined : urlFor(a));
      // The edition being read, by name: the export localizes it and names the file "-te" (fonts per language).
      const res = await exportComicPdf(doc, safeUrlFor, readerExportOptions(doc, lang));
      setNote(pdfDownloadNote(res));
    } catch (err) {
      setNote(pdfDownloadFailedNote(err));
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  }, [hostDownload, doc, lang, urlFor]);

  if (!items.length) {
    return (
      <div className={cx('relative flex h-full items-center justify-center p-6', className)} data-testid="comic-reader">
        <EmptyHint icon={<BookOpen className="h-8 w-8" />} title="Nothing to read yet" action={emptyAction}>
          {doc.pages.length
            ? emptyAction
              ? 'Pages appear here as soon as they are drawn. Until then, read the plan in the reader: free, nothing is drawn.'
              : 'Pages appear here as soon as they are drawn.'
            : 'Once pages are planned and drawn, read the finished comic here — page by page or as one long scroll.'}
        </EmptyHint>
        {overlay && (
          <div data-testid="reader-overlay" className="absolute inset-x-0 bottom-0 z-20 flex max-h-full flex-col gap-1.5 overflow-y-auto p-2">
            {overlay}
          </div>
        )}
      </div>
    );
  }

  // ── Labels ────────────────────────────────────────────────────────────────
  // Pages in the reading order (anything with art, an out-of-date page included): page numbering.
  // "Drawn" means one thing everywhere (the strip, both badges, here): the page has a picture (shared/comic/stage.ts).
  // One that changed since still reads, and is named beside the count: "7 of 12 pages drawn · 1 changed".
  const drawn = drawnCount(doc);
  const shown = (currentView?.items ?? []).map((i) => items[i]).filter(Boolean);
  const endWords = t(closingWords(doc) === 'The End' ? 'theEnd' : 'toBeContinued');
  const shownLabel = atEnd
    ? withoutFullStop(endWords)
    : shown.length > 1 && shown.every((s) => s.page)
      ? `Pages ${shown[0].page!.n}–${shown[shown.length - 1].page!.n}`
      : shown.map((s) => (s.kind === 'cover' ? t('cover') : s.kind === 'plate' || !s.page ? s.label : `${t('page')} ${s.page.n}`)).join(' + ');
  const counter = layout === 'scroll' ? `${drawnPages} ${drawnPages === 1 ? 'page' : 'pages'}` : `${shownLabel} · ${viewIdx + 1}/${views.length}`;
  // The phone's counter: the number printed on the page and the book's page count, or the name of a page without one.
  const shownNs = shown.flatMap((s) => (s.page ? [s.page.n] : []));
  const shortCounter = atEnd || !shownNs.length ? shownLabel : `${shownNs[0]}${shownNs.length > 1 ? `–${shownNs[shownNs.length - 1]}` : ''}/${totalPages}`;
  const prevLabel = rtl ? t('nextPage') : t('previousPage');
  const nextLabel = rtl ? t('previousPage') : t('nextPage');
  const layoutValue = layout === 'scroll' ? 'scroll' : 'page';
  const continuous = kind === 'webtoon' && drawnPages <= 1;
  const layoutOptions = [
    { value: 'page' as const, label: <><BookOpen className="h-3 w-3" aria-hidden /><span className={cx(oneRow && 'sr-only')}>{t('pageTurn')}</span></>, title: t('pageTurnHelp') },
    { value: 'scroll' as const, label: <><Rows3 className="h-3 w-3" aria-hidden /><span className={cx(oneRow && 'sr-only')}>{t('scroll')}</span></>, title: t('scrollHelp') }
  ];
  const narrow = boxW < 560 || compactH;
  const fullEntry = immersiveEntry || fullscreenControl;
  const foldShare = tight && !!onShare;
  const foldFull = tight && fullEntry && (toolbarExtra ? 1 : 0) + (language ? 1 : 0) + 2 >= 4;
  const currentPageN = layout === 'scroll' ? pageNAt(items, [itemIdx]) : pageNOfView(views, items, viewIdx);
  const menuItems = [
    ...(foldFull
      ? [immersiveEntry
          ? { id: 'full-screen', label: t('fullScreen'), icon: <Expand className="h-4 w-4" aria-hidden />, onSelect: openImmersive }
          : {
              id: 'full-screen',
              label: fullscreen ? t('exitFullScreen') : t('fullScreen'),
              icon: fullscreen ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />,
              onSelect: toggleFullscreen
            }]
      : []),
    ...(foldShare && onShare ? [{ id: 'share', label: t('share'), icon: <Share2 className="h-4 w-4" aria-hidden />, onSelect: onShare }] : []),
    ...(layout !== 'scroll' && decision.allowSpread && kind !== 'strip' && kind !== 'webtoon' ? [{
      id: 'page-layout',
      label: t(layout === 'spread' ? 'singlePage' : 'facingPages'),
      icon: layout === 'spread' ? <Square className="h-4 w-4" aria-hidden /> : <Columns2 className="h-4 w-4" aria-hidden />,
      onSelect: () => setLayoutChoice(layout === 'spread' ? 'single' : 'spread')
    }] : []),
    ...(allowDownload || onDownload
      ? [{ id: 'download', label: downloading ? 'Preparing…' : `${t('download')} (PDF)`, icon: <Download className="h-4 w-4" aria-hidden />, onSelect: () => void download(), disabled: downloading }]
      : []),
    ...(onReport ? [{ id: 'report', label: 'Report this comic', icon: <Flag className="h-4 w-4" aria-hidden />, onSelect: () => onReport(currentPageN) }] : [])
  ];
  const endNode = endCard ? (
    <div className="absolute inset-0" style={READER_INK}>
      <EndCard
        doc={localized}
        titleLang={readerLangTag(fieldLanguage(doc, localized, (d) => d.cover.title || d.brief.title))}
        endCard={endCard}
        active={atEnd}
        chapters={chapterStarts(items).map((c) => ({ n: c.n, title: c.title }))}
        chapterLang={sourceLang}
        language={language}
        onReadAgain={() => {
          // Read again opens the first page at its top, however short the book.
          if (viewIdx !== 0) jumped.current = true;
          goToView(0);
        }}
        onShare={onShare}
        onDownload={allowDownload || hostDownload ? () => void download() : undefined}
        downloadBusy={downloading}
        dense={(geo?.page.w ?? stageW) < 360}
      />
    </div>
  ) : null;

  const pageNav = layout !== 'scroll' ? (
    <div className={cx('flex items-center gap-0.5', oneRow && 'shrink-0')} data-testid="reader-page-nav">
      <IconButton label={prevLabel} onClick={() => go(rtl ? 1 : -1)} disabled={rtl ? viewIdx >= views.length - 1 : viewIdx <= 0}>
        <ChevronLeft className="h-4 w-4" />
      </IconButton>
      <span className={cx('text-center text-[12px] tabular-nums text-[var(--ds-muted)]', tight ? 'px-1' : oneRow ? 'min-w-[4.5rem]' : 'min-w-[5.5rem] sm:min-w-[7rem]')} aria-live="polite" data-testid="reader-counter">
        {tight ? (
          <>
            <span className="sr-only">{counter}</span>
            <span aria-hidden className="block truncate" style={{ maxWidth: '6rem' }}>{shortCounter}</span>
          </>
        ) : (
          counter
        )}
      </span>
      <IconButton label={nextLabel} onClick={() => go(rtl ? -1 : 1)} disabled={rtl ? viewIdx <= 0 : viewIdx >= views.length - 1}>
        <ChevronRight className="h-4 w-4" />
      </IconButton>
    </div>
  ) : null;

  const toolbar = (
    <div
      ref={(el) => {
        toolbarRef.current = el;
        toolbarSizeRef(el);
      }}
      data-testid="reader-toolbar"
      data-shown={chromeShown ? 'true' : 'false'}
      onFocus={() => pokeChrome(true)}
      className={cx(
        'flex shrink-0 items-center gap-2 border-b border-[var(--ds-hairline)] px-3',
        // Compact height: ONE row — the host pane may be ~100 px tall, and a wrapped second row would
        // run under it (ui-findings 2026-10-29, iPhone 15 landscape).
        compactH ? 'flex-nowrap py-1' : oneRow ? 'flex-nowrap py-2' : 'flex-wrap py-2',
        autoHide && 'absolute inset-x-0 top-0 z-20 bg-[var(--ds-surface-strong)] backdrop-blur-md',
        autoHide && !reduced && 'transition-[opacity,transform] duration-200 ease-out',
        autoHide && !chromeShown && 'pointer-events-none -translate-y-full opacity-0'
      )}
    >
      <div
        ref={leadRef}
        onScroll={oneRow ? measureLead : undefined}
        data-testid="reader-toolbar-lead"
        className={
          oneRow
            ? cx('flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0', edgeFadeMask(leadClip))
            : 'contents'
        }
      >
        {!continuous && items.length > 1 && <Segmented label="Reading mode" size="xs" value={layoutValue} onChange={value => setLayoutChoice(value === 'scroll' ? 'scroll' : pagedPref.current)} options={layoutOptions} />}
        {!oneRow && pageNav}
        {layout === 'scroll' && <span className="text-[12px] text-[var(--ds-muted)]">{counter}</span>}
        {rating && <RatingBadge rating={rating} reason={ratingReason} />}
        {/* At a compact height the two information chips are read out, not drawn: the one row needs the room
            (the arrows and swipes already follow the reading direction; the edition is in the picker). */}
        {rtl && (
          <span className={cx(compactH ? 'sr-only' : 'rounded-full bg-[var(--ds-well-strong)] px-2 py-0.5 text-[11px] text-[var(--ds-muted)]')} data-testid="reader-rtl-chip">
            {t('readsRightToLeft')}
          </span>
        )}
        {showDrawnStatus && drawn.ready < drawn.total && (
          <span className={cx('text-[11px] text-[var(--ds-muted)]', narrow && 'sr-only')} data-testid="reader-drawn">
            {drawnLabel(drawn)}
          </span>
        )}
        {fallback.length > 0 && (
          <span className={cx(compactH ? 'sr-only' : 'rounded-full bg-[var(--ds-well-strong)] px-2 py-0.5 text-[11px] text-[var(--ds-muted)]')} data-testid="reader-fallback-chip">
            {t('untranslatedLines', { n: fallback.length })}
          </span>
        )}
      </div>
      {/* One row (a phone, a short pane): the arrows and the counter stay pinned beside the scrolling lead, never under
          its fade, so Next reads as enabled at 320 px. */}
      {oneRow && pageNav}
      <div className={cx('ml-auto flex items-center gap-1', oneRow ? 'shrink-0' : 'min-w-0')} data-testid="reader-toolbar-actions">
        {toolbarExtra}
        {language && <ReaderLanguagePicker {...language} source={doc.format.language} compact={narrow} />}
        {onShare && !foldShare && (
          <IconButton label={t('share')} onClick={onShare}>
            <Share2 className="h-4 w-4" />
          </IconButton>
        )}
        {theirHere.length > 0 && (
          <button
            ref={theirToggle}
            type="button"
            onClick={() => (theirOpen ? closeTheirPage() : setTheirOpen(true))}
            aria-pressed={theirOpen}
            aria-controls={theirOpen ? 'reader-their-page-sheet' : undefined}
            data-testid="reader-their-page"
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:h-11 coarse:min-w-[44px]`}
          >
            <NotebookPen className="h-4 w-4" aria-hidden />
            <span className={cx(narrow && 'sr-only')}>{t('theirPage')}</span>
          </button>
        )}
        <ReaderMenu label="More" items={menuItems} />
        {/* data-action="read": the one full-screen reading entry in this view (declutter C2; DC-1 wave note 4). */}
        {foldFull ? null : immersiveEntry ? (
          <button
            type="button"
            onClick={openImmersive}
            data-action="read"
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:h-11 coarse:min-w-[44px]`}
          >
            <Expand className="h-4 w-4" aria-hidden />
            <span className={cx(narrow && 'sr-only')}>{t('fullScreen')}</span>
          </button>
        ) : fullscreenControl ? (
          <IconButton label={fullscreen ? t('exitFullScreen') : t('fullScreen')} aria-pressed={fullscreen} onClick={toggleFullscreen} data-action="read">
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </IconButton>
        ) : null}
      </div>
    </div>
  );

  const notices = (note || resume) && (
    // Overlaid (auto-hide): the strip itself lets taps through to the page; only its chips catch them.
    <div className={cx('flex shrink-0 flex-wrap items-center gap-2 px-3 py-1.5', autoHide && 'pointer-events-none absolute inset-x-0 bottom-3 z-20 justify-center [&>*]:pointer-events-auto')}>
      {note && (
        <p role="status" className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-1 pl-3 pr-1 text-[12px] text-[var(--ds-ink)] backdrop-blur-md">
          <span className="min-w-0 [overflow-wrap:anywhere]">{note}</span>
          <IconButton size="sm" label="Dismiss" onClick={() => setNote(null)}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </p>
      )}
      {resume && (
        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-0.5 pl-1 pr-1 text-[12px] backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setPos({ key: resume.key, end: false });
              setResume(null);
            }}
            className={`min-h-8 rounded-full px-2.5 font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:min-h-11`}
          >
            {resume.n ? `Continue from page ${resume.n}` : 'Continue reading'}
          </button>
          <IconButton size="sm" label="Dismiss" onClick={() => setResume(null)}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </span>
      )}
    </div>
  );

  // Over the page area, below the toolbar (it stays the first row): the host's notices, and the reader's
  // own at a compact height, where stacking them above the page would push the toolbar out of the pane.
  const ownFloating = !autoHide && compactH && !!notices;
  const floating =
    overlay || ownFloating ? (
      <div
        data-testid="reader-overlay"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-y-auto overscroll-contain p-2"
        style={{ top: autoHide ? 0 : toolbarSize.height, paddingBottom: frame.flushBottom ? 'calc(0.5rem + var(--sa-bottom-eff, 0px))' : undefined }}
      >
        <div className="pointer-events-auto mt-auto flex min-w-0 flex-col gap-1.5">
          {ownFloating && notices}
          {overlay}
        </div>
      </div>
    ) : null;

  const bookLabel = localized.cover.title || localized.brief.title || 'Comic';
  const bookRegion = { 'data-testid': 'reader-book', role: 'region', 'aria-roledescription': 'book', 'aria-label': bookLabel } as const;
  const renderSlots = (geometry: BookGeometry, slots: number[], preview = false) =>
    slots.map(index => {
      const slot = geometry.slots[index];
      const c = slot.content;
      if (c.kind === 'blank') return null;
      const item = c.kind === 'item' ? items[c.index] : undefined;
      const label = item ? (item.kind === 'cover' ? t('cover') : item.kind === 'plate' || !item.page ? item.label : t('pageOf', { n: item.page.n, total: totalPages })) : undefined;
      return (
        <div
          key={c.kind === 'item' ? `i${c.index}` : c.kind === 'endpaper' ? `ep-${c.side}` : c.kind}
          className={cx('absolute overflow-hidden', PAGE_SHADOW)}
          style={{ left: slot.x, top: slot.y, width: slot.w, height: slot.h, background: 'var(--ds-reader-paper-back)', contain: 'layout paint', ...READER_INK }}
          data-side={slot.side}
          {...(item && !preview ? { 'data-testid': 'reader-page', 'data-key': item.key, role: 'group', 'aria-roledescription': 'page', 'aria-label': label } : {})}
        >
          <SlotContentView
            doc={localized}
            content={c}
            items={items}
            width={slot.w}
            height={slot.h}
            contentAspect={slot.contentAspect}
            img={img}
            prio={preview ? 'next' : 'now'}
            reduced={reduced}
            paper={eff.paper}
            letteringAriaHidden={preview}
            onImageError={onImageError}
            onExpired={onImageError}
            coverAlt={coverAlt}
            loadingCoverLabel={t('loadingCover')}
            dedication={creator.dedication}
            dedicationLang={sourceLang}
            endCard={preview ? <p className="m-auto text-center text-[var(--ds-muted)]">{endWords}</p> : endNode}
          />
        </div>
      );
    });

  /** Another view, scaled into this book box: the page a turn brings in (and the page Home or End jumps to). */
  function viewPreview(v: number): React.ReactNode {
    const next = views[v];
    if (!next || !geo) return null;
    const target = geometryFor(next);
    const scale = Math.min(geo.book.w / target.book.w, geo.book.h / target.book.h);
    return (
      <div className="absolute" style={{ width: target.book.w, height: target.book.h,
        left: (geo.book.w - target.book.w * scale) / 2, top: (geo.book.h - target.book.h * scale) / 2,
        transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {renderSlots(target, target.slots.map((_, index) => index), true)}
      </div>
    );
  }

  // Apply the fold to the paper itself. Separate physical screen segments retain independent zoom/pan.
  const bookAt = (indices: number[], dx: number, region: boolean) => {
    if (!geo || !currentView) return null;
    const face = renderSlots(geo, indices);
    const tactile = !hingeX && !immersiveOn && views.length > 1;
    return (
      <div className="absolute" style={{ left: geo.book.x - dx, top: geo.book.y, width: geo.book.w, height: geo.book.h }} data-layout={viewLayout} {...(region ? bookRegion : {})}>
        {tactile ? (
          <PaperTurnSurface
            ref={turnRef}
            pageKey={JSON.stringify([doc.id, doc.rev, lang, currentView.key, viewLayout, rtl, geo.book.w, geo.book.h])}
            rtl={rtl}
            spread={viewLayout === 'spread'}
            isZoomed={zoomedIn}
            turnStyle={eff.turn}
            reducedMotion={reduced}
            // A spread swings as a pair around its spine; a single page from its own spine edge (the class's).
            flipOrigin={viewLayout === 'spread' ? `${geo.spineX}px ${flipOriginY === undefined ? '50%' : `${flipOriginY}px`}` : undefined}
            flipOriginY={flipOriginY}
            canTurn={direction => !!views[viewIdx + direction]}
            onTurn={commitTurn}
            className="relative h-full w-full"
            renderAdjacent={direction => viewPreview(viewIdx + direction)}
          >{face}</PaperTurnSurface>
        ) : face}
      </div>
    );
  };
  /** A zoomable canvas (or the fit-to-width scroller / plain box) around a pane's book. */
  const zoomWrap = (id: string, label: string, child: React.ReactNode) =>
    canZoom ? (
      <TouchCanvas
        label={label}
        resetKey={currentView?.key}
        oneFingerPan="whenZoomed"
        onZoomChange={(s) => setPaneZoom(id, s)}
        onEdgeOverscroll={(dir) => {
          zoomRef.current = 1;
          go(rtl ? -dir : dir);
        }}
      >
        <div className="relative h-full w-full">{child}</div>
      </TouchCanvas>
    ) : decision.fit === 'width' && geo ? (
      // Fit to width (phone landscape) scrolls the page vertically inside the stage box. The PAGE is
      // the focusable content of that scroller (arrow keys scroll it from here) — axe
      // `scrollable-region-focusable`, ui-findings 2026-10-29 public/axe-public. The page, not the
      // box: in a ~100 px tall pane the box itself would be a sub-44 px "control".
      <div
        className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ds-ring)]"
        style={{ height: geo.book.y + geo.book.h + 12 }}
        tabIndex={0}
        role="region"
        aria-label={shownLabel}
        data-testid="reader-page-scroller"
      >
        {child}
      </div>
    ) : (
      child
    );
  // Dual-screen (ui-findings 2026-10-29, fold5-dual): one canvas per segment — a spread's left page in
  // the left one, its right page in the right one (an empty side gets no canvas); a single page on the
  // recto segment. Nothing interactive ever spans the fold. Elsewhere one canvas covers the stage.
  const stageContent = !geo ? null : hingeX && decision.perSegment ? (
    <div className="absolute inset-0" data-layout={viewLayout} {...bookRegion}>
      {panes.map((p) => (
        <div key={p.id} data-pane={p.id} className="absolute inset-y-0" style={{ left: p.x, width: p.w }}>
          {zoomWrap(p.id, p.label, bookAt(p.slots, p.x, false))}
        </div>
      ))}
    </div>
  ) : hingeX ? (
    panes.map((p) => (
      <div key={p.id} data-pane={p.id} className="absolute inset-y-0" style={{ left: p.x, width: p.w }}>
        {zoomWrap(p.id, p.label, bookAt(p.slots, p.x, true))}
      </div>
    ))
  ) : (
    zoomWrap('page', 'Zoomable page', bookAt(panes[0]?.slots ?? [], 0, true))
  );

  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        rootSizeRef(el);
      }}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') pokeChrome(true);
      }}
      data-testid="comic-reader"
      data-layout={layout}
      data-fullscreen={viewportFullscreen ? 'viewport' : nativeFullscreen ? 'native' : 'off'}
      aria-label={`Read ${localized.cover.title || localized.brief.title}`}
      role="region"
      className={cx('relative flex h-full min-h-0 flex-col bg-[var(--ds-canvas)] focus:outline-none', className)}
      style={
        viewportFullscreen
          ? {
              // The fallback "full screen": the whole viewport, clear of notches and the home indicator.
              position: 'fixed',
              inset: 0,
              zIndex: 70,
              width: '100%',
              height: '100dvh',
              paddingTop: 'var(--sa-top, 0px)',
              paddingBottom: 'var(--sa-bottom, 0px)',
              paddingLeft: 'var(--sa-left, 0px)',
              paddingRight: 'var(--sa-right, 0px)'
            }
          : undefined
      }
    >
      {toolbar}
      {!autoHide && !compactH && notices}

      {showIosNote && (
        // iPhone browsers have no element full screen: say once, honestly, what does work.
        <div
          role="status"
          aria-label="Full screen on iPhone"
          className="fixed inset-x-3 z-[71] mx-auto max-w-sm rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] p-3 text-[13px] leading-snug text-[var(--ds-ink)] shadow-[0_12px_40px_rgba(0,0,0,0.18)] backdrop-blur-md"
          style={{ bottom: 'calc(var(--sa-bottom, 0px) + 16px)' }}
        >
          <p>{IOS_FULLSCREEN_NOTE}</p>
          <div className="mt-1 flex justify-end">
            <button
              type="button"
              onClick={() => setShowIosNote(false)}
              className={`min-h-[44px] rounded-full px-4 text-[13px] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {layout === 'scroll' ? (
        // The scroller is itself keyboard-reachable — a named region (axe `scrollable-region-focusable`):
        // in the studio Read tab it holds nothing focusable (no End card), so without this a keyboard
        // user could not scroll a webtoon. Space / PageUp / PageDown / ↑↓ scroll it natively; ←/→ and
        // Home/End go through onKeyDown. Flush with the screen's bottom edge it keeps the home-indicator
        // inset clear, like the page stage.
        <div
          ref={scrollRef}
          onScroll={onScroll}
          tabIndex={0}
          role="region"
          aria-label={`${bookLabel} — ${t('scroll')}`}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ds-ring)]"
          style={frame.flushBottom ? { marginBottom: 'var(--sa-bottom-eff, 0px)' } : undefined}
          data-testid="reader-scroll"
        >
          <div
            className={cx('mx-auto flex max-w-[860px] flex-col items-stretch px-3 py-4', kind === 'webtoon' ? 'gap-0' : 'gap-5')}
            // Auto-hide chrome overlays the top: the first page starts below the toolbar's measured height.
            style={autoHide && toolbarSize.height ? { paddingTop: toolbarSize.height + 16 } : undefined}
          >
            {items.map((item, i) => (
              <ScrollPage key={item.key} doc={localized} item={item} img={img} paper={eff.paper} eager={i < 2} coverAlt={coverAlt} loadingCoverLabel={t('loadingCover')} onImageError={onImageError} />
            ))}
            {endNode ? (
              <div className="relative mx-auto mt-4 w-full max-w-[560px] overflow-hidden rounded-sm bg-[var(--ds-reader-paper-back)]" style={{ aspectRatio: String(trim) }}>
                {endNode}
              </div>
            ) : (
              <p className="py-6 text-center text-[12px] text-[var(--ds-muted)]">{endWords}</p>
            )}
          </div>
        </div>
      ) : (
        <div
          data-testid="reader-stage"
          className="relative min-h-0 flex-1 select-none"
          // Flush with the screen's bottom edge: the home-indicator inset is kept clear (--sa-bottom-eff
          // collapses while a keyboard is up). The inner box is what the geometry measures.
          // Auto-hide chrome overlays the stage: the page is laid out below the toolbar's measured height, never under it.
          style={{ ...(frame.flushBottom ? { paddingBottom: 'var(--sa-bottom-eff, 0px)' } : null), ...(autoHide && toolbarSize.height ? { paddingTop: toolbarSize.height } : null), touchAction: viewportZoomed ? 'manipulation' : 'pan-y pinch-zoom' }}
          data-zoomed={viewportZoomed ? 'true' : undefined}
          onPointerDown={(e) => {
            if (e.isPrimary || pointers.current.size === 0) {
              pointers.current.clear();
              multiPointer.current = false;
            }
            pointers.current.add(e.pointerId);
            if (pointers.current.size > 1) {
              multiPointer.current = true;
              swipe.current = null;
              return;
            }
            swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId, onPaper: !!(e.target as Element).closest?.('[data-paper-turn-surface]') };
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId);
            const start = swipe.current;
            swipe.current = null;
            if (multiPointer.current) {
              if (pointers.current.size === 0) multiPointer.current = false;
              return;
            }
            if (!start || zoomedIn()) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            const s = start.onPaper ? 0 : swipeDelta(dx, dy, rtl);
            if (s) {
              go(s);
              return;
            }
            const target = e.target as HTMLElement;
            if (target.dataset?.zone || target.closest?.('button,a,input,[role="menu"]')) return;
            if (Math.hypot(dx, dy) < 8 && e.pointerType !== 'mouse') {
              const rect = e.currentTarget.getBoundingClientRect();
              const tap = tapDelta(rect.width ? (e.clientX - rect.left) / rect.width : 0.5, rtl);
              if (tap) go(tap);
              else if (autoHide && chromeShown) hideChromeNow();
              else if (autoHide) pokeChrome(true);
            }
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size === 0) multiPointer.current = false;
            swipe.current = null;
          }}
        >
          <div
            ref={setStageBox}
            data-testid="reader-stage-box"
            className={cx('relative h-full w-full', decision.fit === 'width' ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden')}
            // Without the reader's own zoom (fit to width, zoomable off) the browser may pinch-zoom the page; with it,
            // the zoomable canvas owns two-finger gestures (touch-action: none) and this is the page around it.
            style={canZoom ? undefined : { touchAction: viewportZoomed ? 'manipulation' : 'pan-y pinch-zoom' }}
          >
            {stageContent}
            {/* Mouse-only click zones on the page edges (the resize cursor is their affordance). Touch
                devices never get invisible buttons: there the outer thirds turn through the stage's
                own tap handler, and the toolbar arrows are always visible. */}
            {!ff.coarse && (
              <>
                <button
                  type="button"
                  aria-label={prevLabel}
                  data-zone="prev"
                  tabIndex={-1}
                  onClick={() => !isViewportZoomed() && go(rtl ? 1 : -1)}
                  className="absolute inset-y-0 left-0 z-[6] hidden w-[12%] cursor-w-resize opacity-0 md:block coarse:hidden"
                />
                <button
                  type="button"
                  aria-label={nextLabel}
                  data-zone="next"
                  tabIndex={-1}
                  onClick={() => !isViewportZoomed() && go(rtl ? -1 : 1)}
                  className="absolute inset-y-0 right-0 z-[6] hidden w-[12%] cursor-e-resize opacity-0 md:block coarse:hidden"
                />
              </>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[7] h-0.5 bg-[var(--ds-well-strong)]" aria-hidden>
              {/* Full width, scaled from the reading edge: transform only, never an animated width (reader.md §5.3). */}
              <div
                data-testid="reader-progress"
                className={cx('h-full w-full bg-[var(--ds-accent)]', !reduced && 'transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)]')}
                style={{ transform: `scaleX(${views.length > 1 ? Math.round((viewIdx / (views.length - 1)) * 10000) / 10000 : 1})`, transformOrigin: rtl ? 'right' : 'left' }}
              />
            </div>
          </div>
        </div>
      )}
      {autoHide && notices}
      {floating}
      {theirOpen && theirHere.length ? (
        <div
          ref={theirSheet}
          id="reader-their-page-sheet"
          role="dialog"
          aria-label={t('theirPageSheet')}
          data-testid="reader-their-page-sheet"
          className={`ds-rise-in absolute inset-x-0 bottom-0 ${Z.chrome} flex flex-col gap-2 overflow-y-auto overscroll-contain bg-[var(--ds-surface-strong)] p-3`}
          style={{ top: autoHide ? 0 : toolbarSize.height }}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="m-0 text-[13px] font-medium text-[var(--ds-ink)]">{t('theirPage')}</p>
            <IconButton label={t('backToComicPage')} onClick={closeTheirPage}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
          {/* The handwriting sits as the spread does: the book's direction, never the chrome's (an Arabic edition of a
              left-to-right book still puts page 1's handwriting on the left). The images stay in reading order. */}
          <div dir={rtl ? 'rtl' : 'ltr'} data-testid="reader-their-page-images" className={cx('grid min-h-0 flex-1 gap-3', theirHere.length > 1 && 'sm:grid-cols-2')}>
            {theirHere.map((path, i) => (
              <img key={path} src={urlFor(path, { width: 1080 })} alt={theirHere.length > 1 ? t('handwrittenPageOf', { n: i + 1, total: theirHere.length }) : t('handwrittenPage')} className="mx-auto max-h-full w-auto max-w-full overflow-hidden object-contain" />
            ))}
          </div>
        </div>
      ) : null}

      {immersive && (
        <ImmersiveReader
          doc={doc}
          urlFor={urlFor}
          language={language}
          endCard={endCard}
          {...(theirPages ? { theirPages } : {})}
          intro={immersive.intro}
          initialPage={immersive.page}
          allowDownload={allowDownload}
          onDownload={hostDownload}
          syncUrl={syncUrl}
          syncLanguageInUrl={syncLanguageInUrl}
          onImageError={onImageError}
          onCopyPageLink={onCopyPageLink}
          onPublicShare={onPublicShare}
          onPageChange={(n) => {
            immersivePage.current = n;
            onPageChangeRef.current?.(n);
          }}
          onExit={closeImmersive}
        />
      )}
    </div>
  );
};

export default ComicReaderView;
