// Immersive full-screen reader, "Leaf" (contract §13.3, reader.md §2–§12; owner P1-READER).
//
// A dark reading room in a portal above everything: the book on the desk with a custom page-turn
// engine (paper fold, hardcover cover, riffles; slide/fade on low-end devices; crossfades under
// reduced motion), the cover intro (immersive only,
// once per session per comic), the End card, an auto-hiding glass HUD, ambient colour from the page,
// a screen-reader transcript, wake lock, and Back closes it. Deep links: ?p= ?lang=.
// Everything is client-side and free: no AI call, no server request beyond the page images.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { bookOf, creatorTurnOf, readAloudOf, readerOf, type AssetRef, type ComicDoc } from '../../../shared/comic/doc';
import { closingWords } from '../../../shared/comic/book';
import { issueHudLine, readPublicPointer } from '../../../shared/comic/release/set';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { unlockSpeech, useSpeechVoices, voiceFor } from '../../../services/speech';
import { SpokenLineContext } from '../board/BalloonLayer';
import { StoryboardContext, type StoryboardPageProps, type StoryboardSlot } from '../confidence/storyboardContext';
import { STORYBOARD_NOT_DRAWN, storyboardItems, storyboardViewNote, type StoryboardPanelRef } from '../confidence/storyboardModel';
import { i18nOf, localizeDoc } from '../../../shared/comic/i18n';
import { dirOf, sameLanguage } from '../../../shared/comic/languages';
import { canServeToOwner } from '../../../shared/comic/safety';
import { COMIC_STUDIO_SKIN } from '../../../services/productHost';
import { useComicTheme } from '../useComicTheme';
import { Z } from '../../chat/studioDesign';
import { ExportError } from '../export/errors';
import type { PdfExportResult } from '../export/pdfExport';
import type { StudioController } from '../types';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { ensureFontsFor } from '../i18n/scriptFonts';
import { appT, readerLangTag, withoutFullStop } from '../i18n/readerStrings';
import { appDir, appLanguage } from '../../../shared/appLanguage';
import { aspectNumber } from '../board/balloonGeometry';
import { itemAspect } from '../board/PagePlate';
import { useFontGeneration } from '../lettering/useLetterPlans';
import { cx, useElementSize } from '../board/ui';
import { useFormFactor } from '../mobile/useFormFactor';
import { usePrefersReducedMotion } from '../../studio/kit/motion';
import { bookPageTotal, chapterOf, chapterStarts, fieldLanguage, pageNAt, readerItems, resolvePageN, type ReaderItem } from '../reader/readerModel';
import { useReaderSurface } from '../reader/readerCommand';
import { averagePalette, roomBackground, themeColorFor, type Palette } from './ambient';
import { BookStage } from './BookStage';
import { CoverIntro } from './CoverIntro';
import { EndCard, type EndCardActions } from './EndCard';
import { availableCachedPath, cacheLimitsFor, connectionHints, deviceMemoryGb, pageImageCache, useCacheVersion, type CachePriority } from './pageImageCache';
import { pageTranscriptRuns, type TranscriptRun } from './pageTranscript';
import { closePaperSound, primePaperSound } from './paperSound';
import { keyCommand, type ReaderCommand } from './readerInput';
import { bookGeometry, bookViews, decideLayout, firstItemOfView, letterbox, viewIndexOfItem, type BookView, type LayoutPref, type ReaderLayout } from './readerLayout';
import { paperTone, slotImageSource, slotStandIn } from './ReaderSlot';
import './readerDesigns.css';
import { initialReaderState, readerReducer, escapeTarget, type MachineCtx, type ReaderEvent, type ReaderState } from './readerMachine';
import {
  effectiveReader,
  introPlayed,
  markIntroPlayed,
  readLayoutPref,
  readPosition,
  readPrefs,
  readRateOf,
  shouldOfferResume,
  writeLayoutPref,
  writePosition,
  writePrefs,
  type ReaderPrefs
} from './readerPrefs';
import { createUrlSync } from './readerUrl';
import { PageScrubber } from './PageScrubber';
import { ReaderHud } from './ReaderHud';
import { readerNotesOf } from '../../../shared/comic/release/extras';
import { CreatorNote, noteStripHeight, notesForItems } from './CreatorNote';
import { ReaderSettingsSheet } from './ReaderSettingsSheet';
import { ReaderShortcuts } from './ReaderShortcuts';
import { readerEntryOnTop, useImmersive } from './useImmersive';
import { useDismissable } from '../../ds/dismissStack';
import { IOS_FULLSCREEN_NOTE, markIosFullscreenNoteSeen, shouldShowIosFullscreenNote } from '../../../services/fullscreen';
import { useLowPower } from './useLowPower';
import { theirPagesHere } from '../handmade/theirHere';
import { WebtoonStage, type WebtoonStageHandle } from './WebtoonStage';
import { lineAnnouncement, narrationScript, type ClipSource, type NarrationLine } from './narration';
import { NarrationBar, NarrationReady } from './NarrationBar';
import { useNarration } from './useNarration';

export type ImmersiveReaderEndCard = EndCardActions;

export interface ImmersiveReaderProps {
  doc: ComicDoc;
  urlFor: StudioController['urlFor'];
  /** 1-based page number, or the cover. */
  initialPage?: number | 'cover';
  language?: ReaderLanguageSlot;
  endCard?: ImmersiveReaderEndCard;
  /** PUB-3: the collection this story is read in: "Story 2 of 4 · Contents" and a segmented strip in the HUD. */
  storyPlace?: { n: number; count: number; title: string; contentsHref: string };
  /** Play the cover intro (immersive surfaces only, once per session per comic). */
  intro: boolean;
  onExit(): void;
  allowDownload?: boolean;
  /**
   * The host's own download — on a share link, the gated public one (export/publicDownload
   * downloadPublicComic: `pub/` images only, published languages only, the author's switch). It REPLACES the
   * built-in PDF, which draws from `urlFor` and so belongs to the owner's surfaces. It may resolve to the
   * line the reader shows when it is done (the host's own notice sits behind this full-screen reader).
   */
  onDownload?(): Promise<string | void> | string | void;
  /** Write ?p= / ?lang= with replaceState as the public reader settles. */
  syncUrl?: boolean;
  /** Keep a local reader's language in the address when writing their position. */
  syncLanguageInUrl?: boolean;
  /** A page image failed to load or its signed link expired (the host re-signs). */
  onImageError?(): void;
  /** Settled on a page (1-based; 0 = cover). */
  onPageChange?(n: number): void;
  onCopyPageLink?(n: number): Promise<boolean>;
  onPublicShare?(channel: 'native' | 'copy'): void;
  /**
   * Handmade Books, the owner's reader only: page id → the cleaned handwritten pages its words came from. A page with
   * any shows "Their page" in the HUD. Never passed by a shared or public reader.
   */
  theirPages?: Record<string, string[]>;
  /**
   * Read to me (fn-readaloud): open with the narration bar showing and start reading (the "Read to me" done chip, Table
   * read). The click that opened the reader unlocked speech (services/speech unlockSpeech).
   */
  readAloudOnOpen?: boolean;
  /**
   * Table read (the owner's studio Read view only): the narration bar gains "Flag this line" (and headphone next flags
   * it). `flagged` holds the flagged lines' ids. Never passed by a shared or public reader: those only read.
   */
  tableRead?: {
    flagged: ReadonlySet<string>;
    onFlag(line: NarrationLine): void;
    /**
     * The cast Table read (TR-1): the owner's recordings of this edition (tableReadModel clipLookup, signed a line at a
     * time just ahead of it). Read to me plays them instead of the device's voice; with recordings it is offered even
     * on a device with no voice for the edition.
     */
    clips?: ClipSource;
  };
  /**
   * "Readers hear the cast" (TR-1 item 7): a published comic's cast recordings, for shared and public readers (read
   * only; no flags). Read to me plays them as it plays the owner's.
   */
  castAudio?: ClipSource;
  /**
   * Storyboard mode (dr-storyboard): the owner's "Read the plan", passed ONLY by confidence/StoryboardReader in the
   * owner's studio (never by a shared, public or embedded reader; storyboardOwnerOnly.test pins it). Every page in page
   * order: a drawn page as its art, a planned page not drawn yet as its plan (pencil wireframe, beats, lettered lines).
   * The HUD says "Storyboard: not drawn yet" while a plan is on screen, `end` draws the last page instead of the End
   * card, a tapped panel caption calls `onPanel`, and `overlay` (the panel's sheet) is drawn inside the reader, so its
   * focus trap and its modal reach it. Read to me reads the planned lines too. No cover intro.
   */
  storyboard?: StoryboardMode;
  /**
   * The premiere (fn-premiere): passed ONLY by the owner's studio Read tab, right after "Your comic is ready" (never by a
   * shared, public or embedded reader). The cover intro plays even when this session already saw it, and the End card
   * shows the owner's next steps (immersive/PremiereNextSteps) in place of its usual actions.
   */
  premiere?: { steps(ctx: { readAgain(): void }): React.ReactNode };
}

/** The reader's Storyboard mode (see ImmersiveReaderProps.storyboard). */
export interface StoryboardMode {
  /** Draws a planned page (confidence/StoryboardPage, handed in so no other reader loads it). */
  Page: React.ComponentType<StoryboardPageProps>;
  /** The last page: `active` once the reader has settled on it (move focus then), `dense` on a phone. */
  end(ctx: { active: boolean; dense: boolean; readAgain(): void }): React.ReactNode;
  onPanel(ref: StoryboardPanelRef, opener: HTMLElement): void;
  overlay?: React.ReactNode;
}

// Reader tokens (ink on paper, the room's accent and focus, motion) live in readerDesigns.css on
// `[data-reader-root]` (reader.md §5.1): one token set, read by CSS and, once per mount, by the engine.

/** One preload the reader asks for: which file, at what priority, and why (reader.md §8.3). */
export interface PreloadAsk {
  item: number;
  kind: 'target' | 'standIn';
  prio: CachePriority;
}

/**
 * Direction-aware preloading (reader.md §8.3): the view ahead (+1, in the direction you are reading) gets its
 * pages AND their stand-ins at `next`; the view behind (−1) its pages at `next`; +2…+3 their pages at `idle`;
 * +4…+5 only their stand-ins at `idle`. Save-Data or a 2G link: stand-ins for +1…+2 only, nothing else.
 * Spreads count both pages of a view. The mounted views (current ±1) also ask for themselves; asking twice
 * is free (the cache is keyed by path), and the higher priority wins. `standIns: false` (the scrolling
 * column, which loads its own pages ahead and shows no stand-ins) asks for pages only. `fast` (a measured
 * fast link, connectionHints): no stand-ins at all — the pages themselves arrive in time, and a page that has
 * not by the time it is on screen fetches its own stand-in then (PROGRAM3: stand-ins on slow links only).
 */
export const preloadPlan = (views: BookView[], view: number, dir: 1 | -1, polite: boolean, opts: { standIns?: boolean; fast?: boolean } = {}): PreloadAsk[] => {
  const out: PreloadAsk[] = [];
  const standIns = opts.standIns !== false && !(opts.fast && !polite);
  const add = (offset: number, kind: PreloadAsk['kind'], prio: CachePriority) => {
    if (kind === 'standIn' && !standIns) return;
    for (const item of views[view + offset * dir]?.items ?? []) out.push({ item, kind, prio });
  };
  if (polite) {
    add(1, 'standIn', 'next');
    add(2, 'standIn', 'idle');
    return out;
  }
  add(1, 'target', 'next');
  add(1, 'standIn', 'next');
  add(-1, 'target', 'next');
  add(2, 'target', 'idle');
  add(3, 'target', 'idle');
  add(4, 'standIn', 'idle');
  add(5, 'standIn', 'idle');
  return out;
};

/**
 * The paths the cache must keep (never evicted): the current view ±2 (±1 on coarse pointers, reader.md V1
 * C8), each page's shown source and its stand-in — the original only when it IS the shown source.
 */
export const retainedPaths = (views: BookView[], view: number, coarse: boolean, sourceOf: (i: number) => { path: string } | undefined, standInOf: (i: number) => { path: string } | undefined): string[] => {
  const reach = coarse ? 1 : 2;
  return views
    .slice(Math.max(0, view - reach), view + reach + 1)
    .flatMap((v) => v.items)
    .flatMap((i) => [sourceOf(i)?.path, standInOf(i)?.path])
    .filter((p): p is string => !!p);
};

/** A cached palette for an asset (its original or any variant the cache holds). */
const paletteOfAsset = (a: AssetRef | undefined, urlFor: StudioController['urlFor']): Palette | null => {
  if (!a) return null;
  for (const p of [a.path, ...(a.variants || []).map((v) => v.path)]) {
    const key = availableCachedPath(p, urlFor);
    const e = key ? pageImageCache.get(key) : undefined;
    if (e?.palette) return e.palette;
  }
  return null;
};

/**
 * The palette nearest the current view (reader.md §8.1, the toned paper): the view itself, then −1, +1, −2, +2
 * (both pages of a spread averaged), or null when none of them has been decoded yet.
 */
export const nearestPalette = (views: BookView[], view: number, paletteOf: (item: number) => Palette | null | undefined): Palette | null => {
  for (const off of [0, -1, 1, -2, 2]) {
    const p = averagePalette((views[view + off]?.items ?? []).map(paletteOf));
    if (p) return p;
  }
  return null;
};

const HUD_IDLE_MS = 2500;

/** What a finished PDF says: what came out, what was left out, and the export's own notice (fonts…). */
export const pdfDownloadNote = (res: Pick<PdfExportResult, 'pages' | 'failed' | 'skipped' | 'notice'>): string => {
  const left = res.skipped.length + res.failed.length;
  const text = left
    ? `Downloaded ${res.pages} page${res.pages === 1 ? '' : 's'} — ${left} couldn’t be included (not drawn, withheld or didn’t load).`
    : 'Downloaded the PDF.';
  return res.notice?.trim() ? `${text} ${res.notice.trim()}` : text;
};

/** A calm failure line: an export's own message is written for the reader; anything else never shows raw. */
export const pdfDownloadFailedNote = (err: unknown): string =>
  err instanceof ExportError && err.message.trim() ? `Couldn’t make the PDF. ${err.message.trim()}` : 'Couldn’t make the PDF. Please try again.';

/**
 * Export options for a reader's built-in PDF: the edition on screen BY NAME (the export localizes it, names the
 * file "-te" and loads that script's fonts), or the doc as it is when the language has no edition (the reader
 * then shows the source text too). Never asks the export for an edition that doesn't exist.
 */
export const readerExportOptions = (doc: ComicDoc, lang?: string): { lang?: string } =>
  lang && Object.keys(i18nOf(doc).editions || {}).some((l) => sameLanguage(l, lang)) ? { lang } : {};

/** Long notes stay up long enough to read (≈ 15 characters a second), short ones the usual 3.6 s. */
const toastMs = (text: string) => Math.min(9000, Math.max(3600, Math.round(text.length * 65)));

/** The book's trim: the most common page shape among drawn pages, else the format's aspect. */
export const trimAspect = (items: ReaderItem[], fallback: number): number => {
  const counts = new Map<number, number>();
  for (const it of items) {
    if (it.kind !== 'page' || !it.asset?.w || !it.asset.h) continue;
    const a = Math.round((it.asset.w / it.asset.h) * 100) / 100;
    counts.set(a, (counts.get(a) || 0) + 1);
  }
  let best = 0;
  let bestN = 0;
  for (const [a, n] of counts) if (n > bestN) [best, bestN] = [a, n];
  return best > 0 ? best : fallback;
};

const pageNOfView = (views: BookView[], items: ReaderItem[], view: number): number => pageNAt(items, views[view]?.items);

export const ImmersiveReader: React.FC<ImmersiveReaderProps> = (props) => {
  const { doc, urlFor, language, endCard, onExit, allowDownload = true, onDownload } = props;
  const { theme } = useComicTheme();
  // ── Document ──────────────────────────────────────────────────────────────
  // Keyed on the language CODE: hosts pass the slot as an inline object, and a new object on every host
  // render must not re-localize the book (new items → new views → every page re-rendered mid-turn).
  const lang = language?.current;
  const localized = useMemo(() => (lang ? localizeDoc(doc, lang) : doc), [doc, lang]);
  // Storyboard mode reads every page (plans included); every other reader shows only what is drawn.
  const storyboard = props.storyboard;
  const storyboardOn = !!storyboard;
  const items = useMemo(() => (storyboardOn ? storyboardItems(localized) : readerItems(localized)), [localized, storyboardOn]);
  const creatorNotes = useMemo(() => readerNotesOf(doc), [doc]);
  // The reading language: the edition on screen, else the comic's own. Only the comic's own words speak it (the
  // transcript and Read to me; the title and logline say theirs, fieldLanguage); every control, label, toast and
  // announcement is in the app's language (appT: English, owner decision 24), and the root says so.
  const readLang = localized.format.language || 'en';
  const t = appT;
  const langTag = readerLangTag(readLang);
  const langDir = dirOf(readLang);
  // Chapter names are the comic's own words and are never translated: they are in the comic's own language.
  const chapterLang = readerLangTag(doc.format.language || 'en');
  // "Page N of M": M is the book's page count (drawn or not), never the number drawn so far.
  const totalPages = bookPageTotal(localized);
  const rtl = localized.format.readingDirection === 'rtl';
  const kind = localized.format.kind;
  const trim = useMemo(() => trimAspect(items, aspectNumber(localized.format.pageAspect)), [items, localized.format.pageAspect]);
  // A page with a page design (LAY-4) reads on its plate: the box it gets is the plate's shape (fonts re-measure it).
  const plateFonts = useFontGeneration();
  const aspectOf = useCallback((i: number) => {
    const it = items[i];
    const a = it?.asset;
    return itemAspect(localized, it, a?.w && a?.h ? a.w / a.h : trim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, trim, localized, plateFonts]);
  const creator = readerOf(localized);
  const firstPageRight = bookOf(localized).firstPageRight;

  // ── Device, prefs, motion ─────────────────────────────────────────────────
  const ff = useFormFactor();
  const storyPages = useMemo(() => items.filter(item => item.kind === 'page').length, [items]);
  const osReduced = usePrefersReducedMotion() || ff.reducedMotion;
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => readPrefs());
  const onPrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    // Still inside the toggle's click: unlock audio now (iOS plays nothing started outside a gesture).
    if (patch.sound) primePaperSound();
    setPrefs((p) => {
      const next = { ...p, ...patch };
      writePrefs(next);
      return next;
    });
  }, []);
  const eff = effectiveReader(creator, prefs, kind);
  const reduced = osReduced || prefs.reduceMotion;
  const low = useLowPower(prefs.fancyTurns);
  const [layoutPref, setLayoutPrefState] = useState<LayoutPref>(() => readLayoutPref());
  const net = useMemo(() => connectionHints(), []);

  // ── Room size ─────────────────────────────────────────────────────────────
  const [roomRef, roomSize] = useElementSize<HTMLDivElement>();
  const size = useMemo(
    () => ({ w: roomSize.width || (typeof window !== 'undefined' ? window.innerWidth : 1024), h: roomSize.height || (typeof window !== 'undefined' ? window.innerHeight : 768) }),
    [roomSize.width, roomSize.height]
  );
  const decision = useMemo(
    () => decideLayout({ vw: size.w, vh: size.h, kind, storyPages, pref: layoutPref, pageAspect: trim, widthClass: ff.widthClass, heightClass: ff.heightClass, segments: ff.segments }),
    [size.w, size.h, kind, storyPages, layoutPref, trim, ff.widthClass, ff.heightClass, ff.segments]
  );
  const hinge = useMemo(() => {
    const r = ff.segments.rects;
    if (!decision.perSegment || r.length < 2) return undefined;
    return { start: r[0].right, end: r[1].left };
  }, [decision.perSegment, ff.segments]);

  // Views are memoized per layout so the stage can preserve the current page on resize.
  const viewsCache = useMemo(() => new Map<string, BookView[]>(), [items, firstPageRight]);
  const viewsFor = useCallback(
    (layout: ReaderLayout): BookView[] => {
      const key = layout === 'spread' ? 'spread' : 'single';
      let v = viewsCache.get(key);
      if (!v) {
        v = bookViews(items, layout === 'spread' ? 'spread' : 'single', { endCard: true, firstPageRight });
        viewsCache.set(key, v);
      }
      return v;
    },
    [viewsCache, items, firstPageRight]
  );
  const ctxFor = useCallback(
    (layout: ReaderLayout): MachineCtx => ({ views: viewsFor(layout).length }),
    [viewsFor]
  );
  const ctxRef = useRef(ctxFor);
  ctxRef.current = ctxFor;

  // ── Machine ───────────────────────────────────────────────────────────────
  const initial = useMemo(() => {
    const layout0 = decision.layout;
    const vs = bookViews(items, layout0 === 'spread' ? 'spread' : 'single', { endCard: true, firstPageRight });
    let view = 0;
    let note: string | undefined;
    if (props.initialPage !== undefined) {
      const r = resolvePageN(items, props.initialPage === 'cover' ? 0 : props.initialPage);
      view = viewIndexOfItem(vs, r.index);
      if (!r.exact && props.initialPage !== 'cover' && items.length) {
        note = r.shownN ? t('notDrawnYet', { n: props.initialPage, shown: r.shownN }) : t('notDrawnYetCover', { n: props.initialPage });
      }
    }
    // The premiere plays its cover intro once more, even in a session that already saw it.
    const playIntro = props.intro && !props.storyboard && props.initialPage === undefined && (!introPlayed(doc.id) || !!props.premiere) && items[0]?.kind === 'cover';
    return { layout0, view, note, playIntro };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const reducer = useCallback((s: ReaderState, e: ReaderEvent) => readerReducer(s, e, ctxRef.current(e.type === 'LAYOUT' ? e.layout : s.layout)), []);
  const [state, dispatchRaw] = useReducer(reducer, undefined, () =>
    initialReaderState({ layout: initial.layout0, view: initial.view, phase: initial.playIntro && !reduced ? 'intro' : 'reading', reduced, lowPower: low.lowPower })
  );
  const views = viewsFor(state.layout);
  const view = Math.min(state.view, Math.max(0, views.length - 1));

  // ── HUD visibility ────────────────────────────────────────────────────────
  const rootRef = useRef<HTMLDivElement>(null);
  const hudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Handmade Books (owner only): "Their page" is open over the page on screen. Opening moves the focus onto it (a screen
  // reader lands on the handwritten page); Escape closes it before anything else, and the focus goes back to the HUD's
  // toggle (or the reader) so the keys keep working.
  const [theirOpen, setTheirOpen] = useState(false);
  const theirRef = useRef<HTMLDivElement>(null);
  const closeTheirPage = useCallback(() => {
    const inside = typeof document !== 'undefined' && !!theirRef.current?.contains(document.activeElement);
    setTheirOpen(false);
    if (!inside) return;
    const toggle = rootRef.current?.querySelector<HTMLElement>('[data-testid="reader-hud-their-page"]');
    (toggle ?? rootRef.current)?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (theirOpen) theirRef.current?.focus({ preventScroll: true });
  }, [theirOpen]);
  const pokeHud = useCallback(
    (show = true) => {
      if (hudTimer.current) clearTimeout(hudTimer.current);
      if (show) dispatchRaw({ type: 'HUD', show: true });
      const hide = () => {
        // The HUD stays while one of its controls has keyboard focus.
        const hud = rootRef.current?.querySelector('[data-testid="reader-hud"]');
        if (hud && typeof document !== 'undefined' && hud.contains(document.activeElement)) {
          hudTimer.current = setTimeout(hide, HUD_IDLE_MS);
          return;
        }
        dispatchRaw({ type: 'HUD', show: false });
      };
      hudTimer.current = setTimeout(hide, HUD_IDLE_MS);
    },
    []
  );
  useEffect(() => {
    if (settingsOpen || shortcutsOpen) {
      if (hudTimer.current) clearTimeout(hudTimer.current);
      dispatchRaw({ type: 'HUD', show: true });
    } else pokeHud(state.hud);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen, shortcutsOpen]);
  useEffect(() => () => {
    if (hudTimer.current) clearTimeout(hudTimer.current);
    closePaperSound();
  }, []);

  const dispatch = useCallback(
    (e: ReaderEvent) => {
      // Any turn tucks the HUD away on touch screens (it comes back with a centre tap).
      if ((e.type === 'STEP' || e.type === 'DRAG_START' || e.type === 'GOTO') && ff.coarse) dispatchRaw({ type: 'HUD', show: false });
      dispatchRaw(e);
    },
    [ff.coarse]
  );

  // ── Sync flags into the machine ───────────────────────────────────────────
  useEffect(() => dispatchRaw({ type: 'REDUCED', on: reduced }), [reduced]);
  useEffect(() => dispatchRaw({ type: 'LOW_POWER', on: low.lowPower }), [low.lowPower]);

  const effectiveLayout = decision.layout;
  const prevLayout = useRef<{ layout: ReaderLayout; views: BookView[] }>({ layout: state.layout, views });
  useLayoutEffect(() => {
    const prev = prevLayout.current;
    if (effectiveLayout !== state.layout) {
      const first = firstItemOfView(viewsFor(state.layout), view);
      const nextViews = viewsFor(effectiveLayout);
      const atEnd = views[view]?.slots.some((s) => s.kind === 'end') && !views[view]?.items.length;
      dispatchRaw({ type: 'LAYOUT', layout: effectiveLayout, view: atEnd ? nextViews.length - 1 : viewIndexOfItem(nextViews, first) });
    } else if (prev.views !== views && prev.layout === state.layout) {
      // Items changed (a page was drawn, language changed): stay on the same page.
      const first = firstItemOfView(prev.views, view);
      const nv = viewIndexOfItem(views, first);
      if (nv !== view) dispatchRaw({ type: 'LAYOUT', layout: state.layout, view: nv });
    }
    prevLayout.current = { layout: effectiveLayout, views: viewsFor(effectiveLayout) };
  });

  // ── Platform: fullscreen, back, wake lock, theme colour ───────────────────
  const exit = useCallback(() => onExit(), [onExit]);
  useCacheVersion();
  const palette: Palette | null = useMemo(() => {
    if (!eff.ambient || low.lowPower) return null;
    return averagePalette((views[view]?.items ?? []).map((i) => paletteOfAsset(items[i]?.asset, urlFor)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eff.ambient, low.lowPower, views, view, items, urlFor, pageImageCache.snapshot()]);
  // A page with no picture yet (an old page: no stand-in variant) stands on the paper toned by the nearest
  // page whose palette is cached (reader.md §8.1) — never white. Follows the ambient switch, not low power
  // (a flat colour costs nothing to paint).
  const standInPaper = useMemo(
    () => (eff.ambient ? paperTone(nearestPalette(views, view, (i) => paletteOfAsset(items[i]?.asset, urlFor))) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eff.ambient, views, view, items, urlFor, pageImageCache.snapshot()]
  );
  // iPhone browsers have no element full screen: the reading room fills the viewport, and says once, honestly, what
  // does go edge-to-edge (the mobile-reading hotfix's note, shown as this reader's own toast).
  const onFullscreenFallback = useCallback(() => {
    if (!shouldShowIosFullscreenNote()) return;
    markIosFullscreenNoteSeen();
    setToast((prev) => (prev ? `${prev} ${IOS_FULLSCREEN_NOTE}` : IOS_FULLSCREEN_NOTE));
  }, []);
  const immersive = useImmersive(rootRef, { active: true, onExit: exit, themeColor: themeColorFor(palette, prefs.room), onFullscreenFallback });

  // Focus: the dialog takes focus and gives it back on close; Tab stays inside.
  useEffect(() => {
    const prev = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    rootRef.current?.focus({ preventScroll: true });
    if (initial.playIntro) markIntroPlayed(doc.id);
    return () => {
      try {
        prev?.focus?.({ preventScroll: true });
      } catch {
        /* gone */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Tab cycles inside the reader (pages off screen are inert, so they never take focus).
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = Array.from(el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(
        (n) => !n.closest('[inert]') && n.getAttribute('aria-hidden') !== 'true'
      );
      if (!items.length) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || active === el || !el.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !el.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);

  const [bookEl, setBookEl] = useState<HTMLElement | null>(null);

  // ── Toasts ────────────────────────────────────────────────────────────────
  const [toast, setToast] = useState<string | null>(initial.note ?? null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toastMs(toast));
    return () => clearTimeout(t);
  }, [toast]);

  // ── Read to me (fn-readaloud) ─────────────────────────────────────────────
  // The device reads the edition on screen aloud (narration.ts, services/speech): local voices only, nothing sent. The
  // HUD offers it only when the device has a voice for the reading language and the book has words.
  const webtoonRef = useRef<WebtoonStageHandle>(null);
  const voices = useSpeechVoices();
  const hasVoice = useMemo(() => voiceFor(voices, readLang) !== null, [voices, readLang]);
  const script = useMemo(() => narrationScript(localized, items, { skipSfx: !!prefs.skipSfx, source: doc }), [localized, items, prefs.skipSfx, doc]);
  // The cast's recordings (the owner's Table read, or "Readers hear the cast"): they read the book even where this
  // device has no voice for it. Finding them only looks; a line's link is asked for as it comes up.
  const clips = props.tableRead?.clips ?? props.castAudio;
  const clipFor = clips?.clipFor;
  const hasClips = useMemo(() => !!clips && script.some((l) => clips.has(l)), [clips, script]);
  const canReadAloud = (hasVoice || hasClips) && script.length > 0;
  // The creator's "Read to me" (storybooks by default) and a Read to me opening turn it on; Play waits for a tap (the
  // small Read to me pill beside the page scrubber) unless the opening asked to read.
  const [narrOpen, setNarrOpen] = useState(() => !!props.readAloudOnOpen || readAloudOf(doc));
  const readSpeed = readRateOf(prefs);
  const followLine = useCallback(
    (line: NarrationLine) => {
      const page = items[line.itemIndex]?.page;
      const box = page && line.panelIndex !== undefined ? panelBoxesFor(localized, page)[line.panelIndex] : undefined;
      webtoonRef.current?.scrollToItem(line.itemIndex, box);
    },
    [items, localized]
  );
  const tableRead = props.tableRead;
  const narration = useNarration({
    script,
    voices,
    lang: readLang,
    speed: readSpeed,
    views,
    view,
    layout: state.layout,
    phase: state.phase,
    settled: state.motion.kind === 'idle',
    dispatch,
    follow: followLine,
    onMediaNext: tableRead ? (line) => tableRead.onFlag(line) : undefined,
    clipFor,
    media: { title: localized.cover.title || localized.brief.title || 'Untitled comic', artist: endCard?.authorName }
  });
  // On and reading or paused: the bar takes the scrubber's place. On and not started (or read to the end): the pill.
  const narrOn = narrOpen && canReadAloud && state.phase !== 'intro';
  const narrActive = narrOn && narration.status !== 'idle';
  const narrReady = narrOn && narration.status === 'idle';
  const { play: narrPlay, stop: narrStop, next: narrNext, prev: narrPrev } = narration;
  const openReadAloud = useCallback(() => {
    unlockSpeech();
    setNarrOpen(true);
    narrPlay();
  }, [narrPlay]);
  const closeReadAloud = useCallback(() => {
    narrStop();
    setNarrOpen(false);
  }, [narrStop]);
  // A Read to me opening reads as soon as the device's voices are known (Chrome lists them a moment after load).
  const autoRead = useRef(!!props.readAloudOnOpen);
  useEffect(() => {
    if (!autoRead.current || !canReadAloud) return;
    autoRead.current = false;
    narrPlay();
  }, [canReadAloud, narrPlay]);
  const spokenLine = narration.line;
  // Guided View follows the line being read (or paused on), never one that only marks where Play picks up after the
  // person turned the page by hand (narration.focused).
  const narrFocused = narrActive && narration.focused;
  const stageFocus = useMemo(
    () => (narrFocused && spokenLine && spokenLine.panelIndex !== undefined ? { itemIndex: spokenLine.itemIndex, panelIndex: spokenLine.panelIndex } : null),
    [narrFocused, spokenLine]
  );
  const spokenLineId = narrActive ? spokenLine?.lineId ?? null : null;
  // Previous and next line while paused are silent: a screen reader hears the line stepped to (who says it, then the
  // words). While the voice reads, it says the line itself. The same line twice still speaks (a no-break space differs).
  const [stepNote, setStepNote] = useState<{ text: string; lang?: string }>({ text: '' });
  const castNames = localized.cast;
  const narrStep = useCallback(
    (delta: 1 | -1) => {
      const reading = narration.status === 'playing';
      const to = delta === 1 ? narrNext() : narrPrev();
      setStepNote((was) => {
        if (reading || !to) return { text: '' };
        const text = lineAnnouncement(to, castNames);
        return { text: was.text === text ? `${text}\u00a0` : text, lang: to.lang };
      });
    },
    [narration.status, narrNext, narrPrev, castNames]
  );
  useEffect(() => {
    if (narration.status === 'playing') setStepNote((was) => (was.text ? { text: '' } : was));
  }, [narration.status]);
  // The pill gives way to the bar on Play, and the bar to the pill after the last line (or to nothing on Stop): keyboard
  // focus that was on the control that left lands on the one that took its place (Play, the pill, the HUD's Read to me).
  const narrWasActive = useRef(narrActive);
  useEffect(() => {
    if (narrWasActive.current === narrActive) return;
    narrWasActive.current = narrActive;
    if (typeof document === 'undefined' || (document.activeElement && document.activeElement !== document.body)) return;
    const root = rootRef.current;
    const next =
      root?.querySelector<HTMLElement>(narrActive ? '[data-testid="narration-play"]' : '[data-testid="narration-ready"]') ??
      root?.querySelector<HTMLElement>('[data-testid="reader-hud-read-to-me"]');
    next?.focus({ preventScroll: true });
  }, [narrActive]);

  // ── Commands (keys, taps, wheel, HUD) ─────────────────────────────────────
  const onCommand = useCallback(
    (cmd: ReaderCommand) => {
      switch (cmd.type) {
        case 'step':
          if (state.phase === 'intro') dispatch({ type: 'STEP', delta: cmd.delta });
          else if (state.layout === 'scroll') webtoonRef.current?.scrollByViewport(cmd.delta * 0.85);
          else dispatch({ type: 'STEP', delta: cmd.delta });
          break;
        case 'home':
          if (state.layout === 'scroll') webtoonRef.current?.toTop();
          else dispatch({ type: 'GOTO', view: 0 });
          break;
        case 'end':
          if (state.layout === 'scroll') webtoonRef.current?.toBottom();
          else dispatch({ type: 'GOTO', view: views.length - 1 });
          break;
        case 'scroll':
          webtoonRef.current?.scrollByViewport(cmd.amount);
          break;
        case 'fullscreen':
          void immersive.toggleFullscreen();
          break;
        case 'shortcuts':
          setShortcutsOpen((o) => !o);
          break;
        case 'hud':
          if (state.hud) {
            if (hudTimer.current) clearTimeout(hudTimer.current);
            dispatchRaw({ type: 'HUD', show: false });
          } else pokeHud(true);
          break;
        case 'escape':
          if (shortcutsOpen) setShortcutsOpen(false);
          else if (settingsOpen) setSettingsOpen(false);
          else if (theirOpen) closeTheirPage();
          else if (escapeTarget(state) === 'exit') immersive.exit();
          else dispatch({ type: 'ESCAPE' });
          break;
      }
    },
    [state, views.length, immersive, shortcutsOpen, settingsOpen, theirOpen, closeTheirPage, pokeHud, dispatch]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable;
    if (typing && e.key !== 'Escape') return;
    // Buttons keep Space/Enter for themselves.
    if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    // Read to me: Space plays and pauses while its bar is open (instead of turning the page).
    if (narrActive && (e.key === ' ' || e.key === 'Spacebar') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      narration.toggle();
      return;
    }
    const cmd = keyCommand(e, { rtl, layout: state.layout });
    if (!cmd) return;
    e.preventDefault();
    if (state.phase === 'intro' && cmd.type !== 'escape' && cmd.type !== 'fullscreen') {
      dispatch({ type: 'STEP', delta: 1 });
      return;
    }
    if (cmd.type !== 'hud' && cmd.type !== 'step') pokeHud(true);
    onCommand(cmd);
  };

  // ── Layout choice ─────────────────────────────────────────────────────────
  const onLayout = useCallback((pref: LayoutPref) => {
    setLayoutPrefState(pref);
    writeLayoutPref(pref);
  }, []);

  // ── Settle effects: announcements, resume, URL, page callback ─────────────
  // Storyboard mode: a tapped panel caption goes to the host (stable, so the memoized page slots never re-render for it).
  const storyboardRef = useRef(storyboard);
  storyboardRef.current = storyboard;
  const storyboardPage = storyboard?.Page;
  const storyboardSlot = useMemo<StoryboardSlot | null>(
    () => (storyboardPage ? { Page: storyboardPage, onPanel: (ref, opener) => storyboardRef.current?.onPanel(ref, opener) } : null),
    [storyboardPage]
  );
  const current = views[view];
  const firstItem = current?.items[0];
  const isEnd = !!current?.slots.some((s) => s.kind === 'end');
  const endWords = t(closingWords(doc) === 'The End' ? 'theEnd' : 'toBeContinued');
  // A view's name in the reading language: "Page 3 of 12", "Pages 4–5 of 12", "Cover", "Inside cover", "The End".
  const labelOf = useCallback(
    (v: number) => {
      const vv = views[v];
      if (!vv) return '';
      const pages = vv.items.map((i) => items[i]).filter((it): it is ReaderItem => !!it?.page);
      if (!vv.items.length) return vv.slots.some((s) => s.kind === 'end') ? withoutFullStop(endWords) : t('insideCover');
      // A software page (Meet the cast) says its own name, like its heading (English, as the plate is lettered).
      if (!pages.length) return vv.items.map((i) => items[i]).find((it) => it?.kind === 'plate')?.label ?? t('cover');
      return pages.length > 1
        ? t('pagesOf', { from: pages[0].page!.n, to: pages[pages.length - 1].page!.n, total: totalPages })
        : t('pageOf', { n: pages[0].page!.n, total: totalPages });
    },
    [views, items, t, totalPages, endWords]
  );
  const counter = isEnd && !current?.items.length ? withoutFullStop(endWords) : labelOf(view);
  // One page's name for screen readers (the stages' page groups): the same words and total as the counter.
  const itemLabel = useCallback(
    (i: number) => {
      const it = items[i];
      if (!it) return '';
      // A storyboard page says it is a plan (the storyboard's words are English, like the rest of its chrome).
      if (it.storyboard && it.page) return `${t('pageOf', { n: it.page.n, total: totalPages })} (${STORYBOARD_NOT_DRAWN.toLowerCase()})`;
      if (it.kind === 'plate') return it.label;
      return it.page ? t('pageOf', { n: it.page.n, total: totalPages }) : t('cover');
    },
    [items, t, totalPages]
  );
  // Handmade Books (owner only): the handwritten page(s) of the page(s) on screen — both pages of a spread — flipped to
  // from the HUD.
  const herePageKey = (current?.items ?? [])
    .map((i) => items[i]?.page?.id)
    .filter((id): id is string => !!id)
    .join(',');
  const theirHere = useMemo(() => theirPagesHere(props.theirPages, herePageKey ? herePageKey.split(',') : []), [props.theirPages, herePageKey]);
  // A Back (the iOS app's Studio Back) shuts the handwritten page before the reader, as Escape does. (The settings and
  // the shortcuts report themselves.)
  useDismissable(theirOpen && theirHere.length > 0, closeTheirPage);
  // A turn closes it (it belonged to the page before), keeping the focus in the reader.
  useEffect(() => closeTheirPage(), [herePageKey, closeTheirPage]);
  const chapter = firstItem !== undefined ? chapterOf(items, firstItem) : undefined;
  // PUB-2: an issue of a series says so under its title ("Moon Pirates · Issue 2 of 4", "2/4" under 360 px; English).
  const seriesPointer = readPublicPointer(doc.issueOf);
  const seriesLine = seriesPointer ? issueHudLine(seriesPointer, ff.width < 360) : undefined;

  // What a screen reader hears after a turn: the app's words, then a chapter's name in its own language.
  const [announce, setAnnounce] = useState<{ text: string; chapter?: string }>({ text: '' });
  const urlSync = useMemo(() => createUrlSync(300), []);
  const syncUrlRef = useRef(props.syncUrl);
  syncUrlRef.current = props.syncUrl;
  useEffect(
    () => () => {
      if (!syncUrlRef.current || typeof window === 'undefined') return urlSync.cancel();
      // The link keeps the page the reader closed on. Closing pops the reader's own history entry
      // (its 'immersive' Back-stack layer: Back, or Close as the reader unmounts), so the position is
      // written onto the entry underneath — right away when it is already gone, else once the pop
      // lands (bounded wait).
      if (!readerEntryOnTop()) return urlSync.reapply();
      let t: ReturnType<typeof setTimeout> | null = null;
      const once = () => {
        window.removeEventListener('popstate', once);
        if (t) clearTimeout(t);
        urlSync.reapply();
      };
      t = setTimeout(once, 1000);
      window.addEventListener('popstate', once);
    },
    [urlSync]
  );
  useEffect(() => {
    if (state.motion.kind !== 'idle' || state.phase === 'intro') return;
    const chap = firstItem !== undefined ? chapterOf(items, firstItem) : undefined;
    const chapterStart = chap && firstItem === chap.startIndex ? chap.title : undefined;
    setAnnounce(isEnd && !current?.items.length ? { text: endWords } : { text: `${counter}.`, chapter: chapterStart });
    const n = pageNOfView(views, items, view);
    props.onPageChange?.(n);
    // The book's bookmark ("Continue from page N") is the finished book's: reading the plan never moves it (a planned
    // page is not in the normal reader, and once drawn its art would be offered unseen).
    if (!props.storyboard && firstItem !== undefined && items[firstItem]) writePosition(doc.id, { key: items[firstItem].key, at: Date.now() });
    if (props.syncUrl) {
      const lang = props.syncLanguageInUrl !== false && language?.current && !sameLanguage(language.current, doc.format.language) ? language.current : undefined;
      urlSync.schedule({ p: n, lang });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, state.motion.kind, state.phase, language?.current]);

  // The app's fold-to-turn (`window.dsReader.next()`, reader/readerCommand.ts): this reader's own step, answered once the
  // turn has landed, from the same locator the settled page reports. The cover intro, a turn in motion and this reader's
  // own sheets hold it.
  const commandKey = `${state.layout}:${views[view]?.key ?? ''}`;
  useReaderSurface(
    {
      spot: () =>
        items.length
          ? {
              key: commandKey,
              page: pageNOfView(views, items, view),
              pages: totalPages,
              lang: language?.current || localized.format.language || 'en',
              atEnd: view >= views.length - 1
            }
          : null,
      busy: () => state.phase === 'intro' || state.motion.kind !== 'idle' || settingsOpen || shortcutsOpen || theirOpen,
      next: () => onCommand({ type: 'step', delta: 1 }),
      continuous: state.layout === 'scroll'
    },
    `${commandKey}|${state.motion.kind}|${state.phase}`
  );

  // Resume chip: offered, never automatic.
  const [resume, setResume] = useState<{ view: number; n: number } | null>(() => {
    if (props.initialPage !== undefined) return null;
    const pos = readPosition(doc.id);
    const idx = pos ? items.findIndex((i) => i.key === pos.key) : -1;
    if (!pos || idx < 0 || !shouldOfferResume(pos, idx, Date.now())) return null;
    const v = viewIndexOfItem(viewsFor(initial.layout0), idx);
    const n = items[idx].page?.n;
    return v > 0 && n !== undefined ? { view: v, n } : null;
  });
  useEffect(() => {
    if (resume && view !== 0) setResume(null);
  }, [view, resume]);

  // Language: keep the page and load the script's fonts. The host controls where the choice is saved.
  const prevLang = useRef(language?.current);
  useEffect(() => {
    const lang = language?.current;
    if (!lang || lang === prevLang.current) return;
    prevLang.current = lang;
    // Lettering crossfades into the new language; the page, panel and zoom stay put.
    if (!reduced && bookEl && typeof bookEl.animate === 'function') bookEl.animate([{ opacity: 0.8 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    const sample = items.slice(0, 3).flatMap((i) => i.page?.panels.flatMap((p) => p.lines.map((l) => l.text)) ?? []).join(' ').slice(0, 400);
    void ensureFontsFor([lang], ['dialogue', 'sfx'], sample).then((r) => {
      if (r.degraded) setToast(t('fallbackFont'));
    });
  }, [language?.current, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Share & download (client-side, from the already-public images) ────────
  const share = useMemo(() => {
    const url = endCard?.shareUrl;
    if (!url) return undefined;
    return async () => {
      const title = localized.cover.title || localized.brief.title || 'A comic';
      try {
        const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string; text?: string }) => Promise<void> };
        if (typeof nav.share === 'function') {
          await nav.share({ title, url });
          props.onPublicShare?.('native');
          return;
        }
        await navigator.clipboard.writeText(url);
        props.onPublicShare?.('copy');
        setToast(t('linkCopied'));
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setToast(t('shareFailed'));
      }
    };
  }, [endCard?.shareUrl, localized, props.onPublicShare, t]);

  const [downloading, setDownloading] = useState(false);
  const downloadingRef = useRef(false);
  const onDownloadRef = useRef(onDownload);
  onDownloadRef.current = onDownload;
  const hostDownload = !!onDownload;
  const download = useMemo(() => {
    if (!hostDownload && (!allowDownload || !items.length)) return undefined;
    return async () => {
      // Synchronous guard: a double tap never starts two exports.
      if (downloadingRef.current) return;
      downloadingRef.current = true;
      setDownloading(true);
      setToast(t('preparingPdf'));
      try {
        if (hostDownload) {
          // The host's gated download (share links). Its own notice sits behind this reader, so show its line here.
          const note = await onDownloadRef.current?.();
          setToast(typeof note === 'string' && note.trim() ? note.trim() : null);
          return;
        }
        const { exportComicPdf } = await import('../export/pdfExport');
        // A withheld (safety-blocked) image is never shown, so it never goes into a download either.
        const safeUrlFor = (a?: AssetRef | string | null) => (a && typeof a === 'object' && !canServeToOwner(a) ? undefined : urlFor(a));
        // The edition being read, by name: the export localizes it and names the file "-te" (fonts per language).
        const res = await exportComicPdf(doc, safeUrlFor, readerExportOptions(doc, lang));
        setToast(pdfDownloadNote(res));
      } catch (err) {
        setToast(pdfDownloadFailedNote(err));
      } finally {
        downloadingRef.current = false;
        setDownloading(false);
      }
    };
  }, [hostDownload, allowDownload, items.length, doc, lang, urlFor, t]);

  // ── Ambient room (two layers crossfade on change) ─────────────────────────
  const bg = roomBackground(palette, prefs.room);
  const [bgLayers, setBgLayers] = useState(() => [{ id: 0, bg, room: prefs.room }]);
  useEffect(() => {
    setBgLayers((layers) => {
      const last = layers[layers.length - 1];
      if (last.bg === bg && last.room === prefs.room && (!reduced || layers.length === 1)) return layers;
      const next = { id: last.id + 1, bg, room: prefs.room };
      return reduced || last.room !== prefs.room ? [next] : [last, next];
    });
  }, [bg, prefs.room, reduced]);

  // ── Slot image options ────────────────────────────────────────────────────
  const img = useMemo(
    () => ({ urlFor, dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, saveData: ff.saveData || net.saveData, fast: net.fast }),
    [urlFor, ff.saveData, net.saveData, net.fast]
  );
  // The page box the stage draws (same geometry as BookStage / the webtoon column), so preloads and
  // the retained set name the exact file (variant) each page will show.
  const pageBox = useMemo(() => {
    if (state.layout === 'scroll') return { w: Math.min(size.w, 800), h: 0 };
    const v = views[view] ?? views[0];
    if (!v) return { w: 0, h: 0 };
    return bookGeometry({ view: v, stage: size, layout: state.layout === 'spread' ? 'spread' : 'single', rtl, aspectOf, pageAspect: trim, fit: decision.fit, widthClass: ff.widthClass, hinge: decision.perSegment ? hinge : undefined }).page;
  }, [state.layout, size, views, view, rtl, aspectOf, trim, decision.fit, decision.perSegment, ff.widthClass, hinge]);
  const sourceOf = useCallback(
    (i: number) => {
      const it = items[i];
      if (!it) return undefined;
      const w = state.layout === 'scroll' || !pageBox.h ? pageBox.w : letterbox(pageBox.w, pageBox.h, aspectOf(i)).w;
      return slotImageSource(it, w, { ...img, original: false });
    },
    [items, state.layout, pageBox, aspectOf, img]
  );
  const standInOf = useCallback(
    (i: number) => {
      const it = items[i];
      return it ? slotStandIn(it, img, sourceOf(i)?.path) : undefined;
    },
    [items, img, sourceOf]
  );
  // The cache's limits follow the device (blob bytes 96 MB desktop, 48 MB phones, 24 MB on 2 GB devices; entries
  // 48 / 16 / 12). When the reader closes, its window lets go and the cache trims back to them (each page's
  // entry leaves as its slot unmounts) — a phone does not carry the whole comic for the rest of the session.
  const limits = useMemo(() => cacheLimitsFor({ coarse: ff.coarse, deviceMemory: deviceMemoryGb() }), [ff.coarse]);
  useEffect(() => {
    pageImageCache.setByteBudget(limits.bytes);
    pageImageCache.setEntryCap(limits.entries);
    return () => {
      pageImageCache.setEntryCap(limits.entries);
      pageImageCache.retain([]);
    };
  }, [limits]);
  // Reading direction of travel: preloads lean the way you are turning (back through the book → behind you).
  const travel = useRef<{ view: number; dir: 1 | -1 }>({ view, dir: 1 });
  if (travel.current.view !== view) travel.current = { view, dir: view > travel.current.view ? 1 : -1 };
  const dir = travel.current.dir;
  // Direction-aware preloading (never a withheld page: it has no source and no stand-in).
  useEffect(() => {
    const keep = retainedPaths(views, view, ff.coarse, sourceOf, standInOf)
      .map((path) => availableCachedPath(path, urlFor)).filter((path): path is string => !!path);
    const polite = net.saveData || net.slow || ff.saveData;
    const loads: { path: string; url: string; prio: CachePriority }[] = [];
    for (const ask of preloadPlan(views, view, dir, polite, { standIns: state.layout !== 'scroll', fast: net.fast })) {
      const src = ask.kind === 'target' ? sourceOf(ask.item) : standInOf(ask.item);
      // A stand-in is only worth its bytes while the page itself is not decoded.
      if (ask.kind === 'standIn' && pageImageCache.isDecoded(availableCachedPath(sourceOf(ask.item)?.path, urlFor))) continue;
      const key = src && availableCachedPath(src.path, () => src.url);
      if (key && src?.url) loads.push({ path: key, url: src.url, prio: ask.prio });
    }
    // The entry cap never drops below what this view keeps warm (a touch tablet's spreads: ±1 views of two
    // pages plus their preloads), so a preload is never evicted before it is shown.
    pageImageCache.setEntryCap(Math.max(limits.entries, new Set([...keep, ...loads.map((l) => l.path)]).size));
    pageImageCache.retain(keep);
    const controller = new AbortController();
    for (const l of loads) void pageImageCache.ensure(l.path, l.url, l.prio, l.prio === 'idle' ? controller.signal : undefined);
    return () => controller.abort();
  }, [view, views, dir, sourceOf, standInOf, urlFor, net.saveData, net.slow, net.fast, ff.saveData, ff.coarse, state.layout, limits]);

  // ── Render ────────────────────────────────────────────────────────────────
  const title = localized.cover.title || localized.brief.title || 'Untitled comic';
  const visibleItems = current?.items ?? [];
  // PUB-4: the creator's notes under the pages on screen, in a strip of their own below the stage (the stage gives it
  // its height, so a note is never drawn over the art). Only when the reader switched them on. The strip is kept for the
  // whole read while they are on (empty under a page without a note), so the page never changes size between turns.
  const noteStrip = noteStripHeight(!!prefs.creatorNotes, creatorNotes.length);
  const shownNotes = noteStrip ? notesForItems(creatorNotes, visibleItems.map((i) => items[i])) : [];
  const transcript = visibleItems.map((i) => ({ key: items[i]?.key ?? String(i), paras: pageTranscriptRuns(localized, items[i], doc) }));
  // A run in another language than the reading one speaks in its own voice (and direction).
  const transcriptRun = (r: TranscriptRun, i: number) =>
    r.lang && !sameLanguage(r.lang, readLang) ? (
      <span key={i} lang={readerLangTag(r.lang)} dir={dirOf(r.lang)}>
        {r.text}
      </span>
    ) : (
      <React.Fragment key={i}>{r.text}</React.Fragment>
    );
  // "Chapter: {title}" with the name in its own language (split on the placeholder, so any word order holds).
  const chapterWords = (name: string) => {
    const [before, after = ''] = t('chapterTitle').split('{title}');
    return (
      <>
        {before}
        <span lang={chapterLang} dir={dirOf(chapterLang)}>
          {name}
        </span>
        {after}
      </>
    );
  };
  const titleLang = readerLangTag(fieldLanguage(doc, localized, (d) => d.cover.title || d.brief.title));
  const logline = localized.cover.tagline || localized.brief.logline;
  const loglineLang = readerLangTag(fieldLanguage(doc, localized, (d) => d.cover.tagline || d.brief.logline));
  const coverAlt = t('coverOf', { title: localized.brief.title || title });
  const loadingCoverLabel = t('loadingCover');
  // Storyboard mode: its own last page (what drawing the rest costs, and the Approve) instead of the End card.
  const endActive = isEnd && state.motion.kind === 'idle' && state.phase !== 'intro';
  const endCardNode = storyboard ? (
    storyboard.end({ active: endActive, dense: ff.widthClass === 'compact', readAgain: () => dispatch({ type: 'GOTO', view: 0 }) })
  ) : (
    <EndCard
      doc={localized}
      titleLang={titleLang}
      endCard={endCard}
      active={endActive}
      chapters={chapterStarts(items).map((c) => ({ n: c.n, title: c.title }))}
      chapterLang={chapterLang}
      language={language}
      dense={ff.widthClass === 'compact'}
      onReadAgain={() => dispatch({ type: 'GOTO', view: 0 })}
      onShare={share}
      onDownload={download}
      downloadBusy={downloading}
      ownerSteps={props.premiere?.steps({ readAgain: () => dispatch({ type: 'GOTO', view: 0 }) })}
    />
  );
  const canTurnPages = kind !== 'webtoon' || storyPages > 1;
  const fullscreenCursorHidden = immersive.fullscreen && !state.hud;

  const content = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('readingTitle', { title })}
      // The chrome's language and direction: the app's, whatever the edition (the comic's own words say theirs below).
      lang={appLanguage()}
      dir={appDir()}
      tabIndex={-1}
      data-testid="immersive-reader"
      data-layout={state.layout}
      data-phase={state.phase}
      // Portaled to <body>, so the reader carries the Atlas skin attribute itself: its chrome (HUD,
      // sheets, end card) follows the skin while the room stays a content surface (--ds-reader-*).
      data-ds-skin={COMIC_STUDIO_SKIN}
      data-comic-theme={theme}
      // The reader's own token set (readerDesigns.css): motion, ink on paper, and the room's accent / focus.
      data-reader-root=""
      data-reader-room={prefs.room}
      className={cx('gesture-root fixed inset-0 overflow-hidden text-[var(--ds-reader-hud-ink)] outline-none', Z.reader, fullscreenCursorHidden && 'cursor-none')}
      style={{ background: 'var(--ds-reader-room)' }}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') pokeHud(true);
      }}
    >
      {/* Ambient glow: the newest layer fades in over the previous one. */}
      {eff.ambient && !low.lowPower && bgLayers.map((l, i) => l.room === prefs.room && (
        <div
          key={l.id}
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: l.bg, animation: !reduced && bgLayers.length === 2 && i === 1 ? 'reader-ambient-enter var(--ds-reader-ambient-fade) linear' : undefined }}
          onAnimationEnd={() => setBgLayers((layers) => layers.length === 2 && layers[1].id === l.id ? [layers[1]] : layers)}
        />
      ))}
      <div
        ref={roomRef}
        className="absolute"
        // The book's geometry is physical (left/right pages placed by the engine, which reads right to left itself),
        // so the stage never inherits the chrome's direction.
        dir="ltr"
        data-part="reading-room"
        data-note-strip={noteStrip || undefined}
        style={{ left: 'var(--sa-left)', right: 'var(--sa-right)', top: 'var(--sa-top)', bottom: noteStrip ? `calc(var(--sa-bottom) + ${noteStrip}px)` : 'var(--sa-bottom)' }}
      >
        <SpokenLineContext.Provider value={spokenLineId}>
        <StoryboardContext.Provider value={storyboardSlot}>
        {items.length === 0 ? (
          <div className="grid h-full place-items-center p-6 text-center">
            <div className="max-w-sm space-y-3">
              <p className="text-[15px] font-semibold">{t('nothingToRead')}</p>
              <p className="text-[13px] text-[var(--ds-reader-hud-muted)]">{t('nothingToReadHint')}</p>
              <button type="button" onClick={() => immersive.exit()} className="press min-h-11 rounded-full bg-[var(--ds-reader-hud-hover)] px-5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)]">
                {t('close')}
              </button>
            </div>
          </div>
        ) : state.layout === 'scroll' ? (
          <WebtoonStage
            ref={webtoonRef}
            doc={localized}
            items={items}
            size={size}
            aspectOf={aspectOf}
            trim={trim}
            img={img}
            paper={eff.paper && !low.lowPower}
            reduced={reduced}
            gapless={kind === 'webtoon'}
            endCard={endCardNode}
            onScrollDirection={(d) => (d === 'down' ? dispatchRaw({ type: 'HUD', show: false }) : pokeHud(true))}
            onVisibleItem={(i) => {
              if (i !== firstItem) dispatchRaw({ type: 'GOTO', view: viewIndexOfItem(views, i) });
            }}
            onProgress={() => undefined}
            onTapCenter={() => onCommand({ type: 'hud' })}
            onImageError={props.onImageError}
            onExpired={props.onImageError}
            itemLabel={itemLabel}
            coverAlt={coverAlt}
            loadingCoverLabel={loadingCoverLabel}
          />
        ) : (
          <div ref={setBookEl} className="absolute inset-0">
            <BookStage
              doc={localized}
              items={items}
              views={views}
              state={{ ...state, view }}
              dispatch={dispatch}
              size={size}
              decision={decision}
              widthClass={ff.widthClass}
              trim={trim}
              aspectOf={aspectOf}
              rtl={rtl}
              turnStyle={eff.turn}
              lowPower={low.lowPower}
              paper={eff.paper && !low.lowPower}
              img={img}
              dedication={creator.dedication}
              dedicationLang={chapterLang}
              endCard={endCardNode}
              hinge={hinge}
              sound={prefs.sound}
              // The corner peel is the paper's teaser: only the paper turn folds.
              peel={ff.hover && !ff.coarse && !reduced && eff.turn === 'paper'}
              onCommand={onCommand}
              onFrames={(deltas) => low.reportFrames(deltas)}
              onImageError={props.onImageError}
              onExpired={props.onImageError}
              warmViews={resume ? [resume.view] : undefined}
              paperTone={standInPaper}
              itemLabel={itemLabel}
              coverAlt={coverAlt}
              loadingCoverLabel={loadingCoverLabel}
              focus={stageFocus}
            />
          </div>
        )}
        </StoryboardContext.Provider>
        </SpokenLineContext.Provider>
        {state.phase === 'intro' && (
          <CoverIntro
            title={title}
            titleLang={titleLang}
            logline={logline}
            loglineLang={loglineLang}
            author={endCard?.authorName}
            reduced={reduced}
            rtl={rtl}
            bookEl={bookEl}
            onOpen={() => dispatch({ type: 'STEP', delta: 1 })}
          />
        )}
      </div>

      {/* Hairline progress while the HUD is hidden: a full-width bar scaled from the reading edge (transform
          only — never an animated width), in the room's accent (visible on the room in both themes). */}
      {!state.hud && views.length > 1 && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[41] h-[2px] bg-[var(--ds-reader-hud-wash)]" style={{ marginBottom: 'var(--sa-bottom)' }}>
          <div
            data-testid="reader-progress"
            className="h-full w-full bg-[var(--ds-reader-accent)]"
            style={{
              transform: `scaleX(${Math.round((view / (views.length - 1)) * 10000) / 10000})`,
              transformOrigin: rtl ? 'right' : 'left',
              transition: reduced ? undefined : 'transform var(--ds-reader-edge-motion, 200ms) var(--ds-ease, ease)'
            }}
          />
        </div>
      )}

      {/* Under the HUD (same layer, earlier): its "Their page" turns back to the comic page. Its row of handwriting runs
          in the book's direction, like the spread it replaces, never the chrome's (an Arabic edition of a left-to-right
          book keeps page 1's handwriting on the left); the images stay in reading order, and the name keeps the root's
          lang. */}
      {theirOpen && theirHere.length ? (
        <div
          ref={theirRef}
          id="immersive-their-page"
          role="region"
          aria-label={t('theirPageLayer')}
          tabIndex={-1}
          dir={rtl ? 'rtl' : 'ltr'}
          data-testid="immersive-their-page"
          data-no-turn
          className={`ds-rise-in absolute inset-0 ${Z.chrome} flex items-center justify-center gap-4 bg-[var(--ds-reader-panel)] p-[max(16px,var(--sa-top))] pb-[max(72px,var(--sa-bottom))] pt-[max(72px,var(--sa-top))] outline-none`}
          onClick={closeTheirPage}
        >
          {theirHere.map((path, i) => (
            <img key={path} src={urlFor(path, { width: 1440 })} alt={theirHere.length > 1 ? t('handwrittenPageOf', { n: i + 1, total: theirHere.length }) : t('handwrittenPage')} className="max-h-full min-w-0 max-w-full overflow-hidden object-contain" />
          ))}
        </div>
      ) : null}

      {state.phase !== 'intro' && items.length > 0 && (
        <ReaderHud
          visible={state.hud || settingsOpen}
          title={title}
          titleLang={titleLang}
          counter={counter}
          chapter={chapter?.title ?? seriesLine}
          // The series line (PUB-2) is the app's English words around the series' name: only a chapter's own name takes the
          // comic's language.
          chapterLang={chapter?.title ? chapterLang : undefined}
          story={props.storyPlace}
          note={storyboard ? storyboardViewNote(items, current?.items ?? []) : undefined}
          compact={ff.widthClass === 'compact'}
          language={language}
          layout={{ effective: state.layout, allowSpread: decision.allowSpread, show: kind !== 'webtoon' && kind !== 'strip' }}
          onLayout={onLayout}
          onSettings={() => setSettingsOpen((o) => !o)}
          settingsOpen={settingsOpen}
          fullscreen={{ on: immersive.fullscreen, supported: immersive.fullscreenSupported }}
          onFullscreen={() => void immersive.toggleFullscreen()}
          onClose={() => immersive.exit()}
          onShare={share}
          onDownload={download}
          downloadBusy={downloading}
          onFocusWithin={() => pokeHud(true)}
          {...(theirHere.length ? { theirPage: { on: theirOpen, onToggle: () => (theirOpen ? closeTheirPage() : setTheirOpen(true)) } } : {})}
          {...(canReadAloud ? { readAloud: { on: narrActive, onToggle: () => (narrActive ? closeReadAloud() : openReadAloud()) } } : {})}
          scrubber={
            // The Read to me bar takes the scrubber's place while it reads or waits paused; ready, it is a pill beside it.
            narrActive ? null : narrReady ? (
              <div className="flex w-[min(700px,100%)] items-center justify-center gap-2">
                <NarrationReady compact={ff.widthClass === 'compact'} onPlay={openReadAloud} />
                {state.layout !== 'scroll' && (
                  <div className="flex min-w-0 flex-1 justify-center">
                    <PageScrubber urlFor={urlFor} views={views} items={items} view={view} rtl={rtl} labelOf={labelOf} sliderLabel={t('page')} onGoto={(v) => dispatch({ type: 'GOTO', view: v })} onActivity={() => pokeHud(true)} />
                  </div>
                )}
              </div>
            ) : state.layout === 'scroll' ? null : (
              <PageScrubber urlFor={urlFor} views={views} items={items} view={view} rtl={rtl} labelOf={labelOf} sliderLabel={t('page')} onGoto={(v) => dispatch({ type: 'GOTO', view: v })} onActivity={() => pokeHud(true)} />
            )
          }
        />
      )}

      {narrActive && (
        <NarrationBar
          status={narration.status}
          rtl={rtl}
          speed={readSpeed}
          onToggle={narration.toggle}
          onPrev={() => narrStep(-1)}
          onNext={() => narrStep(1)}
          announce={stepNote}
          onSpeed={(next) => onPrefs({ readRate: next === 1 ? undefined : next })}
          onClose={closeReadAloud}
          flag={
            tableRead
              ? {
                  on: !!spokenLine?.lineId && tableRead.flagged.has(spokenLine.lineId),
                  disabled: !spokenLine?.lineId,
                  onToggle: () => spokenLine && tableRead.onFlag(spokenLine)
                }
              : undefined
          }
        />
      )}

      {resume && state.phase !== 'intro' && (
        <div className="absolute inset-x-0 top-[calc(var(--sa-top)+68px)] z-[45] flex justify-center px-4" data-no-turn>
          <div className="flex items-center gap-1 rounded-full bg-[var(--ds-reader-panel)] p-1 ps-4 text-[13px] shadow-lg backdrop-blur-md">
            <button type="button" className="press min-h-11 rounded-full px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)]" onClick={() => { dispatch({ type: 'GOTO', view: resume.view }); setResume(null); }}>
              {t('continueFromPage', { n: resume.n })}
            </button>
            <button type="button" aria-label={t('startFromBeginning')} className="press min-h-11 min-w-11 rounded-full px-3 text-[var(--ds-reader-hud-muted)] outline-none hover:bg-[var(--ds-reader-hud-wash)] focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)]" onClick={() => setResume(null)}>
              ✕
            </button>
          </div>
        </div>
      )}

      {/* PUB-4: the creator's notes, in the strip the stage left free under the pages (empty under a page without one). */}
      {noteStrip > 0 && shownNotes.length > 0 && <CreatorNote notes={shownNotes} height={noteStrip} lang={chapterLang} />}

      {/* Storyboard mode: the host's panel sheet (owner only). */}
      {storyboard?.overlay}

      <ReaderSettingsSheet
        pageNumber={pageNOfView(views, items, view)}
        onCopyPageLink={props.onCopyPageLink && (async (n) => {
          const copied = await props.onCopyPageLink!(n);
          setToast(copied ? t('pageLinkCopied') : t('pageLinkFailed'));
        })}
        open={settingsOpen}
        compact={ff.widthClass === 'compact'}
        prefs={prefs}
        onPrefs={onPrefs}
        layout={{ pref: layoutPref, canTurnPages }}
        creatorTurn={creatorTurnOf(creator)}
        onLayout={onLayout}
        lowPower={low.lowPower}
        osReducedMotion={osReduced}
        onShortcuts={() => {
          setSettingsOpen(false);
          setShortcutsOpen(true);
        }}
        onClose={() => setSettingsOpen(false)}
        onShare={share}
        onDownload={download}
        downloadBusy={downloading}
        readAloud={canReadAloud}
        hasNotes={creatorNotes.length > 0}
      />
      <ReaderShortcuts open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--sa-bottom)+76px)] z-[90] flex justify-center px-4">
          <p role="status" className="max-w-[min(520px,100%)] rounded-full bg-[var(--ds-reader-panel)] px-4 py-2 text-center text-[13px] shadow-lg backdrop-blur-md [overflow-wrap:anywhere]">
            {toast}
          </p>
        </div>
      )}

      {/* Screen readers: the page's words in reading order (in the edition's language, each run in another one tagged),
          and what changed (the app's words; a chapter's name in its own language). */}
      <section className="sr-only" aria-label={t('transcript')}>
        <div lang={langTag} dir={langDir} data-testid="reader-transcript">
          {transcript.map((page) => (
            <div key={page.key}>
              {page.paras.map((runs, i) => (
                <p key={i}>{runs.map(transcriptRun)}</p>
              ))}
            </div>
          ))}
        </div>
      </section>
      <p className="sr-only" aria-live="polite" data-testid="reader-live">
        {announce.text}
        {announce.chapter !== undefined ? (
          <>
            {' '}
            {chapterWords(announce.chapter)}.
          </>
        ) : null}
      </p>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};

export default ImmersiveReader;
