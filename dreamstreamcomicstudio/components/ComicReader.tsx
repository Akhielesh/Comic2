import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Project, ComicPanel, DialogueBlock, TextLayout, PageStudioPage } from '../types';
import { CommentSection } from './CommentSection';
import { X, ChevronLeft, ChevronRight, Maximize2, Minimize2, BookOpen, MessageSquareText, Volume2, VolumeX, Sparkles, MoreHorizontal, Library, LayoutDashboard, Info, Rows3, LogIn } from 'lucide-react';
import { PaperTurnSurface, type PaperTurnDirection, type PaperTurnHandle } from './comicstudio/reader/PaperTurnSurface';
import { readPrefs, turnStyleFor } from './comicstudio/immersive/readerPrefs';
import { PanelDialogue } from './PanelDialogue';
import { derivePanelTitle } from '../services/panelDescription';
import { readerDialogueBlocks } from '../services/dialogueUtils';
import { loadReaderState, saveReaderState } from '../services/db';

import { ReviewModal } from './modals/ReviewModal';
import { submitReview } from '../services/db';
import { useAuth } from '../contexts/AuthContext';
import { StaticSiteHeader } from './layout/StaticSiteHeader';
import { LegalMicroLinks } from './layout/LegalMicroLinks';
import { SUPPORT_EMAIL } from './legal/contacts';
import { isStudioV4Project } from '../services/studioDeepLink';
import { lazyImportWithRetry } from '../services/lazyImportWithRetry';
import { halftone } from './comicstudio/library/procedural/textures';
import { useBackLayer } from './comicstudio/mobile/backStack';
import { buttonClasses } from './ds/Button';
import {
  FOCUS_ITEM,
  FOCUS_RING,
  HAIRLINE,
  HEADING,
  INK,
  INVERSE_ACTION_QUIET,
  INVERSE_SURFACE,
  MUTED,
  OVERLAY,
  OVERLINE,
  RADIUS_CONTROL,
  RADIUS_PANEL,
  SHADOW_SOFT,
  STATUS_INK,
  STATUS_SURFACE,
  TEXT_XL,
  Z
} from './chat/studioDesign';
import {
  IOS_FULLSCREEN_NOTE,
  enterFullscreen,
  exitFullscreen,
  isFullscreenActive,
  markIosFullscreenNoteSeen,
  onFullscreenChange,
  shouldShowIosFullscreenNote
} from '../services/fullscreen';
import './comicReveal.css';

// Phones read in a "phone reading mode": no site header or footer inside the reader, Close and Full screen pinned
// as 44 px controls, everything else in one "⋯" menu, chrome that gets out of the way. Coarse pointer covers
// phones and tablets; the width test covers narrow desktop windows.
const NO_PANELS: ComicPanel[] = [];
const NO_STUDIO_PAGES: PageStudioPage[] = [];
const PHONE_QUERY = '(pointer: coarse), (max-width: 639.98px)';
const CHROME_AUTO_HIDE_MS = 2500;
// Page Flip on phones: the dialogue goes UNDER the art (never beside it, where it ran off-screen) and the art gets
// the rest of the page region. The dialogue may take at most this share of the region's height (less in landscape,
// so the art stays large), and scrolls inside itself beyond that.
const FLIP_DIALOGUE_MAX_SHARE = 0.4;
const FLIP_DIALOGUE_MAX_SHARE_SHORT = 0.35;
const FLIP_SHORT_REGION_PX = 480;
const FLIP_GAP_PX = 8;
const FLIP_DIALOGUE_MAX_W = 576;
/** Pinch-zoomed in: drags pan the page instead of turning it. */
const isViewportZoomed = (): boolean => typeof window !== 'undefined' && (window.visualViewport?.scale ?? 1) > 1.01;
const PHONE_BTN = `inline-flex h-11 w-11 shrink-0 items-center justify-center ${RADIUS_CONTROL} text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`;
const PHONE_MENU_ITEM = `flex min-h-[44px] w-full items-center gap-3 ${RADIUS_CONTROL} px-3 text-left text-[14px] text-[var(--ds-ink)] hover:bg-[var(--ds-overlay-hover)] ${FOCUS_ITEM}`;
/** Chrome that fades away (reduced motion: no animation, it just goes). */
const chromeFade = (hidden: boolean) =>
  `transition-[opacity,transform,visibility] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none ${hidden ? 'invisible opacity-0 pointer-events-none' : 'visible opacity-100'}`;
/** The desktop toolbar's buttons (the Atlas outline button), the pressed one on the active step, the close icon. */
const TOOL_BTN = buttonClasses({ variant: 'outline', size: 'sm', className: 'shrink-0' });
const TOOL_BTN_ON = buttonClasses({ variant: 'outline', size: 'sm', className: 'shrink-0 border-[var(--ds-ink)] bg-[var(--ds-active)] hover:bg-[var(--ds-active)]' });
const ICON_BTN = buttonClasses({ variant: 'ghost', size: 'icon', className: 'shrink-0' });
const PAGE_BTN = buttonClasses({ variant: 'outline', className: 'shrink-0' });
/** A panel or page picture's frame: a hairline and the soft shadow (the art itself is content). */
const ART_FRAME = `border border-[var(--ds-hairline)] ${SHADOW_SOFT}`;
/** Where a picture is missing: the neutral art well, worded. */
const MISSING_ART = 'flex items-center justify-center bg-[var(--ds-well-strong)] px-3 text-center text-sm font-medium text-[var(--ds-muted)]';
/** A notice that needs a look (the status vocabulary's attention state, always worded). */
const ATTENTION_NOTE = `border ${STATUS_SURFACE.attention} ${STATUS_INK.attention}`;
/** The Story box inside the reading column. */
const STORY_BOX = `${RADIUS_PANEL} ${HAIRLINE} bg-[var(--ds-well)]`;
const STORY_TEXT = `whitespace-pre-wrap text-sm leading-6 ${INK}`;
const PROGRESS_FILL = 'h-full bg-[var(--ds-ink)]';

const useMediaQuery = (query: string): boolean => {
  const read = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [query]);
  return matches;
};

/** A full-screen sheet for Story / Info on phones (desktop keeps its inline panels). */
const PhoneSheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label={title}
    className={`fixed inset-0 ${Z.sheet} flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]`}
    style={{ paddingTop: 'var(--sa-top)', paddingBottom: 'var(--sa-bottom)', paddingLeft: 'var(--sa-left)', paddingRight: 'var(--sa-right)' }}
  >
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ds-hairline)] pl-4 pr-1">
      <h2 className="min-w-0 truncate py-3 text-[17px] font-semibold tracking-tight">{title}</h2>
      <button type="button" onClick={onClose} className={PHONE_BTN} aria-label={`Close ${title}`}>
        <X className="h-5 w-5" />
      </button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
  </div>
);

// ── Back closes the reader ──────────────────────────────────────────────────────────────────────────────────
// The app pushes ?view=read&id=… when a comic opens but never listens for Back, so on phones the Back gesture
// changed the URL under an open reader and a second Back left the site. The reader is a layer on the Back stack
// (components/comicstudio/mobile/backStack.ts): it holds ONE entry of its own ('reader:<project id>', same URL);
// Back pops it and closes the reader. A full-screen fallback (the classic reading mode, the v4 viewport mode) is a
// 'fullscreen' layer above it, so Back leaves that first. Every exit the reader controls (Close, the review prompt,
// Library, the header, legal links) leaves through `leave`, which pops the reader's entries BEFORE it acts, so the
// app rewrites the right entry and a later Back never lands on a stale one.
const readerLayerKey = (projectId: string) => `reader:${projectId}`;

// Comic Studio v4 comics (state.studioVersion === 4) keep their pages in a server-side
// ComicDoc, not in the legacy panels this reader draws — they read in the v4 reader.
const PublicComicReader = lazyImportWithRetry(() =>
  import('./comicstudio/PublicComicReader').then((module) => ({ default: module.PublicComicReader }))
);

// The FX toggle's halftone screen: the library's seamless dot tile (no seams on any screen size), laid
// over the art as a multiply screen at 16%, never catching taps.
const HALFTONE_TILE = halftone({ cell: 4, angle: 45, color: '#000000', opacity: 0.55, radius: 0.3 });
const HalftoneOverlay: React.FC = () => (
  <span
    aria-hidden
    data-testid="reader-halftone"
    className="pointer-events-none absolute inset-0 mix-blend-multiply"
    style={{ backgroundImage: HALFTONE_TILE.css, backgroundSize: `${HALFTONE_TILE.size}px ${HALFTONE_TILE.size}px`, opacity: 0.16 }}
  />
);

// Reveals its children with a comic "pop-in" the first time they scroll into view.
const RevealOnScroll: React.FC<{ pageIndex: number; className?: string; children: React.ReactNode }> = ({ pageIndex, className, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    // Degrade gracefully where IntersectionObserver isn't available (jsdom/SSR): just show.
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { setVisible(true); io.disconnect(); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  return (
    <div ref={ref} data-classic-page={pageIndex} className={`comic-reveal ${visible ? 'is-visible' : ''} ${className || ''}`}>
      {children}
    </div>
  );
};

// A short, soft "page turn" using WebAudio (filtered noise burst) — no asset needed.
const playPageTurnSound = () => {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const duration = 0.18;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      // Decaying noise = paper rustle.
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.5);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0.18;
    src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
    src.start();
    src.stop(ctx.currentTime + duration);
    src.onended = () => ctx.close().catch(() => undefined);
  } catch {
    /* audio not available — ignore */
  }
};

interface ComicReaderProps {
  project: Project;
  onClose: () => void;
  onUpdateProject: (projectId: string, updates: Partial<Project> | ((prev: Project) => Partial<Project>)) => void;
  isReadOnly?: boolean;
  allowDownload?: boolean;
  onNavigate?: (view: string, id?: string) => void;
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onOpenFaq: () => void;
}

/**
 * Reader entry point for every comic link (/?view=read&id=…, the public gallery, the
 * dashboard's Read). Classic comics render below; v4 studio comics delegate to the v4
 * PublicComicReader, which loads the published doc (or the signed-in owner's own,
 * unpublished one) from /api/comic/public/:id.
 *
 * Safe areas: both readers are full-screen layers, so they keep their chrome out of the notch,
 * the rounded corners and the home indicator (env(safe-area-inset-*) via the --sa-* tokens; the
 * v4 reader pads its own header and reader, the classic reader pads its frame on desktop and its
 * floating phone chrome on phones).
 */
export const ComicReader: React.FC<ComicReaderProps> = (props) => {
  if (isStudioV4Project(props.project)) return <StudioComicReader projectId={props.project.id} isReadOnly={props.isReadOnly} onClose={props.onClose} />;
  return <ClassicComicReader key={props.project.id} {...props} />;
};

/** The classic reader's full-screen frame, inset by the device safe areas. */
const SAFE_FRAME: React.CSSProperties = {
  paddingTop: 'var(--sa-top)',
  paddingRight: 'var(--sa-right)',
  paddingBottom: 'var(--sa-bottom)',
  paddingLeft: 'var(--sa-left)'
};

const StudioComicReader: React.FC<{ projectId: string; isReadOnly?: boolean; onClose: () => void }> = ({ projectId, isReadOnly, onClose }) => {
  // Back closes the comic; the v4 view's own full-viewport fallback is a 'fullscreen' layer above this one, so Back
  // leaves that first. Closing from the reader pops the entries before onClose runs.
  const leave = useBackLayer(true, onClose, readerLayerKey(projectId), 'route');
  // data-no-quickfinder: the comic's pages keep the browser's own right-click menu (Save image, Copy image) here too,
  // as in the classic reader and the studio board; a text selection still gets QuickFinder's pill.
  return (
    <div
      className={`fixed inset-x-0 top-0 ${Z.reader} overflow-hidden bg-[var(--ds-canvas)]`}
      style={{ height: 'var(--app-h, 100dvh)' }}
      data-testid="studio-comic-reader"
      data-no-quickfinder=""
    >
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-sm text-[var(--ds-muted)]" role="status">
            Opening the comic…
          </div>
        }
      >
        {/* The owner reads their own comic (isReadOnly is false only for a local project): no Report, no analytics.
            Anyone else's legacy link moves on to the comic's /c/<slug> page: this layer's history entry goes first, so
            the move replaces the ?view=read entry itself and Back never lands on a link that would move again. */}
        <PublicComicReader
          source={{ kind: 'project', projectId }}
          isOwner={!isReadOnly}
          onClose={() => leave(onClose)}
          navigate={(href) => leave(() => window.location.replace(href))}
        />
      </Suspense>
    </div>
  );
};

const ClassicComicReader: React.FC<ComicReaderProps> = ({
  project,
  onClose,
  onUpdateProject,
  isReadOnly = false,
  allowDownload = true,
  onNavigate,
  onOpenPrivacy,
  onOpenTerms,
  onOpenFaq
}) => {
  const { user } = useAuth();
  const [showStory, setShowStory] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [readerMode, setReaderMode] = useState<'scroll' | 'flip'>('flip');
  // Comic-feel toggles, remembered across sessions.
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try { return window.localStorage.getItem('reader_sound') !== 'off'; } catch { return true; }
  });
  const [fxOn, setFxOn] = useState<boolean>(() => {
    try { return window.localStorage.getItem('reader_fx') === 'on'; } catch { return false; }
  });
  const toggleSound = () => setSoundOn((prev) => {
    const next = !prev;
    try { window.localStorage.setItem('reader_sound', next ? 'on' : 'off'); } catch { /* ignore */ }
    return next;
  });
  const toggleFx = () => setFxOn((prev) => {
    const next = !prev;
    try { window.localStorage.setItem('reader_fx', next ? 'on' : 'off'); } catch { /* ignore */ }
    return next;
  });
  // ... existing state ...

  // Review Trigger Logic
  const handleAttemptClose = () => {
    // Only prompt for read-only (public) comics, and 30% chance, and ensure we haven't already reviewed (locally tracked for session)
    // For MVP, just random check.
    const shouldPrompt = isReadOnly && Math.random() < 0.3;

    if (shouldPrompt) {
      setShowReviewModal(true);
    } else {
      leaveReader(onClose);
    }
  };

  const handleReviewSubmit = async (data: any) => {
    await submitReview({
      ...data,
      projectId: project.id
    });
    leaveReader(onClose); // Close after review
  };

  const [pageIndex, setPageIndex] = useState(0);
  // Page Flip: the new page swings in from the spine (pageFlip.css's classes, through PaperTurnSurface). A Classic
  // comic has no creator's style, so it flips unless the reader picked another style in the reader settings; their
  // Reduce motion (and the OS setting) changes the page at once.
  const [readerPrefs] = useState(readPrefs);
  const turnStyle = turnStyleFor(undefined, readerPrefs.turn);
  const turnSurface = useRef<PaperTurnHandle>(null);
  const sheetElement = useRef<HTMLDivElement>(null);
  const restoredProject = useRef<string | null>(null);
  const modeChosen = useRef(false);
  const pendingScrollPage = useRef<number | null>(null);
  const chooseMode = (mode: 'scroll' | 'flip') => {
    if (mode === readerMode) return;
    if (mode === 'scroll') pendingScrollPage.current = pageIndex;
    else if (scrollRef.current) {
      const viewport = scrollRef.current.getBoundingClientRect();
      if (viewport.height) {
        const line = viewport.top + viewport.height * 0.4;
        const items = Array.from(scrollRef.current.querySelectorAll<HTMLElement>('[data-classic-page]'));
        const item = items.find(node => node.getBoundingClientRect().bottom > line);
        if (item) setPageIndex(Number(item.dataset.classicPage));
      }
    }
    modeChosen.current = true;
    turnSurface.current?.cancel();
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    unsavedScroll.current = null;
    setReaderMode(mode);
  };
  // Full screen: native state comes only from fullscreenchange; the reading mode is the fallback when the
  // browser has no API (iPhone) or refuses. Either one counts as "full screen" for the button label.
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  const isFullscreen = nativeFullscreen || readingMode;
  const [showIosNote, setShowIosNote] = useState(false);
  const phoneUi = useMediaQuery(PHONE_QUERY);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [chromeTick, setChromeTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const chromeHidden = phoneUi && !chromeVisible;
  // Back closes the comic (no review prompt in the way of a Back gesture); in the reading mode Back leaves the reading
  // mode first (its controls come back), then closes the comic.
  const leaveReader = useBackLayer(true, onClose, readerLayerKey(project.id), 'route');
  useBackLayer(
    readingMode,
    () => {
      setReadingMode(false);
      setChromeVisible(true);
      setChromeTick((n) => n + 1);
    },
    'fullscreen',
    'route'
  );
  /**
   * Navigation out of the reader pops the reader's history entries first. Not final: if the app keeps the reader open
   * (a view it does not handle, or the comic that is already open), the reader takes a fresh entry, so Back and Close
   * still close it.
   */
  const leaveTo = (fn: () => void) => () => leaveReader(fn, { final: false });
  const navigate = (view: string, id?: string) => leaveReader(() => (id === undefined ? onNavigate?.(view) : onNavigate?.(view, id)), { final: false });
  // On phones, multi-column comic grids (3-up splash, golden-ratio, etc.) are unreadable,
  // so we collapse every layout to a single vertical column — the standard way comics are
  // read on mobile. Tracked reactively so rotating the device re-flows immediately.
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const on = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // Phone Page Flip geometry, measured (percentage heights do not chain reliably through the flip page).
  const [flipRegion, setFlipRegion] = useState<HTMLDivElement | null>(null);
  const [flipBox, setFlipBox] = useState<{ w: number; h: number } | null>(null);
  const [flipDialogue, setFlipDialogue] = useState<HTMLDivElement | null>(null);
  const [flipDialogueH, setFlipDialogueH] = useState(0);
  useLayoutEffect(() => {
    if (!flipRegion) {
      setFlipBox(null);
      return;
    }
    const read = () => {
      const cs = window.getComputedStyle(flipRegion);
      const w = Math.floor(flipRegion.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
      const h = Math.floor(flipRegion.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0));
      if (w <= 0 || h <= 0) return;
      setFlipBox((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(flipRegion);
    return () => ro.disconnect();
  }, [flipRegion]);
  useLayoutEffect(() => {
    if (!flipDialogue) {
      setFlipDialogueH(0);
      return;
    }
    const read = () => setFlipDialogueH(Math.ceil(flipDialogue.offsetHeight));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(flipDialogue);
    return () => ro.disconnect();
  }, [flipDialogue]);
  const flipDialogueMax = flipBox
    ? Math.round(flipBox.h * (flipBox.h < FLIP_SHORT_REGION_PX ? FLIP_DIALOGUE_MAX_SHARE_SHORT : FLIP_DIALOGUE_MAX_SHARE))
    : null;
  const flipArtMaxH = flipBox ? Math.max(80, flipBox.h - (flipDialogue ? Math.min(flipDialogueH, flipDialogueMax ?? 0) + FLIP_GAP_PX : 0)) : null;
  const readerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | null>(null);
  const lastScrollTop = useRef(0);
  const unsavedScroll = useRef<(() => void) | null>(null);
  const textLayout = project.state.textLayout || 'caption';
  const panels = Array.isArray(project.state.panels) ? project.state.panels : NO_PANELS;
  const studioPages = project.state.pageStudio?.pages ?? NO_STUDIO_PAGES;
  const legacyCover = project.coverImage;
  const cover = project.state.coverImageUrl || (legacyCover && !panels.some(p => p.imageUrl === legacyCover)
    && !studioPages.some(p => p.imageUrl === legacyCover) ? legacyCover : undefined);
  const panelCount = panels.length;
  const panelsWithArtCount = panels.filter((panel) => !!panel.imageUrl).length;
  const allPanelsMissingArt = panelCount > 0 && panelsWithArtCount === 0;

  useEffect(() => {
    let live = true;
    restoredProject.current = null;
    modeChosen.current = false;
    loadReaderState(project.id).then((state) => {
      if (!live) return;
      restoredProject.current = project.id;
      if (!state || modeChosen.current) return;
      if (state.mode === 'scroll' || state.mode === 'flip') setReaderMode(state.mode);
      if (Number.isInteger(state.pageIndex)) setPageIndex(Math.max(0, state.pageIndex!));
      if (typeof state.scrollTop === 'number') lastScrollTop.current = state.scrollTop;
      if (state.mode === 'scroll' && typeof state.scrollTop === 'number') {
        requestAnimationFrame(() => { if (live && scrollRef.current) scrollRef.current.scrollTop = state.scrollTop || 0; });
      }
    }).catch(() => { if (live) restoredProject.current = project.id; });
    return () => { live = false; };
  }, [project.id]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const index = pendingScrollPage.current;
    if (readerMode !== 'scroll' || !scroll || index === null) return;
    pendingScrollPage.current = null;
    const item = scroll.querySelector<HTMLElement>(`[data-classic-page="${index}"]`);
    if (item) {
      const offset = item.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      scroll.scrollTop = index === 0 ? 0 : Math.max(0, scroll.scrollTop + offset);
      lastScrollTop.current = scroll.scrollTop;
    }
  }, [readerMode]);

  useEffect(() => onFullscreenChange(() => setNativeFullscreen(isFullscreenActive(readerRef.current))), []);

  // Entering native full screen on a phone is a "just let me read" gesture: get the chrome out of the way.
  useEffect(() => {
    if (nativeFullscreen && phoneUi) setChromeVisible(false);
  }, [nativeFullscreen, phoneUi]);

  // Reading mode locks the page behind the reader (no rubber-band scrolling of the site underneath).
  useEffect(() => {
    if (!readingMode) return;
    const html = document.documentElement;
    const body = document.body;
    const prev = [html.style.overflow, body.style.overflow];
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev[0];
      body.style.overflow = prev[1];
    };
  }, [readingMode]);

  // Phone chrome hides itself after a moment of reading, unless a menu or sheet is open.
  const chromePinned = menuOpen || showInfo || showStory || showComments || showReviewModal || showIosNote;
  useEffect(() => {
    if (!phoneUi || !chromeVisible || chromePinned) return;
    const timer = window.setTimeout(() => setChromeVisible(false), CHROME_AUTO_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [phoneUi, chromeVisible, chromePinned, chromeTick, readerMode, pageIndex]);

  const pages = useMemo(() => {
    const list: Array<{ alt: string; panel?: ComicPanel; imageUrl?: string }> = [];
    if (cover) list.push({ alt: `${project.name} cover`, imageUrl: cover });
    panels.forEach((panel, ix) => list.push({ panel, alt: derivePanelTitle(panel, ix), imageUrl: panel.imageUrl }));
    studioPages.forEach((page, ix) => list.push({ alt: `${project.name} page ${ix + 1}`, imageUrl: page.imageUrl }));
    return list;
  }, [cover, panels, studioPages, project.name]);
  // Preload nearby page images so a flip (forward OR back) never flashes blank. Scroll mode never preloads the
  // whole comic (reader.md §8.8, RD-7): the lazy <img>s load themselves, and only the next 3 images after the
  // one in view are warmed (an IntersectionObserver on the scroll list; without one, after the first).
  useEffect(() => {
    const list = pages;
    const PRELOAD_AHEAD = 3;
    const warmed = new Set<string>();
    const preload = (url?: string) => { if (url && !warmed.has(url)) { warmed.add(url); const img = new Image(); img.src = url; } };
    const ahead = (from: number) => { for (let i = from + 1; i < Math.min(from + 1 + PRELOAD_AHEAD, list.length); i++) preload(list[i]?.imageUrl); };
    if (readerMode === 'flip') {
      preload(list[pageIndex - 1]?.imageUrl);
      ahead(pageIndex);
      return;
    }
    const indexOf = new Map<string, number>();
    list.forEach((p, i) => { if (p.imageUrl && !indexOf.has(p.imageUrl)) indexOf.set(p.imageUrl, i); });
    const root = scrollRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') { ahead(0); return; }
    // The furthest image in view so far, warmed once per callback: on first paint many lazy images can
    // intersect at once, and the warm set stays "the next 3", never their union.
    let maxSeen = -1;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const i = e.isIntersecting ? indexOf.get((e.target as HTMLImageElement).getAttribute('src') || '') : undefined;
        if (i !== undefined) maxSeen = Math.max(maxSeen, i);
      }
      if (maxSeen >= 0) ahead(maxSeen);
    }, { root });
    root.querySelectorAll('img').forEach((img) => io.observe(img));
    return () => io.disconnect();
  }, [pageIndex, readerMode, pages]);

  const persistReaderState = (override?: Partial<{ mode: 'scroll' | 'flip'; pageIndex: number; scrollTop: number }>) => {
    if (restoredProject.current !== project.id && !modeChosen.current) return;
    void saveReaderState({
      projectId: project.id, mode: override?.mode ?? readerMode, pageIndex: override?.pageIndex ?? pageIndex,
      scrollTop: override?.scrollTop ?? lastScrollTop.current, updatedAt: Date.now()
    }).catch(() => undefined);
  };
  useEffect(() => {
    if (modeChosen.current) persistReaderState();
  }, [readerMode, pageIndex]);
  useEffect(() => () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    unsavedScroll.current?.();
  }, [project.id]);

  // renderPanelText removed — use <PanelDialogue /> component instead

  // Grid layouts use `auto-rows-auto` + `items-start` so every cell is exactly as tall as
  // its image — images keep their true aspect ratio instead of being squashed/cropped into
  // fixed-pixel rows (the old `auto-rows-[200px]` / `auto-rows-fr` is what made panels look
  // "never rightfully sized"). `items-start` stops short panels from stretching to match
  // taller neighbours.
  const getLayoutClass = () => {
    if (isNarrow) return 'flex flex-col items-center gap-4';
    switch (project.state.layoutType) {
      case 'webtoon': return 'flex flex-col items-center gap-4';
      case 'strip': return 'flex flex-col gap-3';
      case 'graphic_novel': return 'grid grid-cols-2 lg:grid-cols-3 gap-4 auto-rows-auto items-start';
      case 'conversation_grid': return 'grid grid-cols-2 gap-4 auto-rows-auto items-start';
      case 'splash_insets': return 'grid grid-cols-2 lg:grid-cols-3 gap-4 auto-rows-auto items-start';
      case 'golden_ratio': return 'grid grid-cols-2 lg:grid-cols-3 gap-4 auto-rows-auto items-start';
      case 'diagonal_action': return 'grid grid-cols-2 gap-4 auto-rows-auto items-start';
      case 'storyboard': return 'grid grid-cols-2 lg:grid-cols-3 gap-3 auto-rows-auto items-start';
      case 'manga': return 'grid grid-cols-2 gap-4 auto-rows-auto items-start';
      case 'cinematic': return 'flex flex-col items-center gap-4';
      case 'grid':
      case 'custom':
      default:
        return 'grid grid-cols-1 md:grid-cols-2 gap-6 auto-rows-auto items-start';
    }
  };

  // Only horizontal emphasis (col-span) survives — row-span needs fixed row heights, which
  // we removed, and it was the other half of the distortion. A full-width "splash" panel
  // still reads as a hero shot; the rest flow naturally at their own aspect ratios.
  const getPanelClass = (idx: number) => {
    if (isNarrow) return 'w-full max-w-xl';
    switch (project.state.layoutType) {
      case 'splash_insets':
        return idx === 0 ? 'col-span-2 lg:col-span-3' : 'col-span-1';
      case 'golden_ratio':
        return idx === 0 ? 'col-span-2' : 'col-span-1';
      case 'diagonal_action':
        return idx % 3 === 0 ? 'col-span-2' : 'col-span-1';
      case 'graphic_novel':
        return idx % 4 === 0 ? 'col-span-2' : 'col-span-1';
      default:
        return 'col-span-1';
    }
  };

  useEffect(() => {
    if (pageIndex >= pages.length && pages.length > 0) {
      setPageIndex(pages.length - 1);
    }
  }, [pages.length, pageIndex]);

  const handleScroll = () => {
    if (readerMode !== 'scroll') return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    lastScrollTop.current = scrollRef.current?.scrollTop || 0;
    unsavedScroll.current = () => persistReaderState({scrollTop:lastScrollTop.current});
    saveTimer.current = window.setTimeout(() => {
      unsavedScroll.current?.();
      unsavedScroll.current = null;
    }, 400);
  };

  const renderFlipPage = (index: number, preview: boolean) => {
    const page = pages[index];
    if (!page) return null;
    const art = page.imageUrl ? (
      <img src={page.imageUrl} alt={page.alt}
        className={`mx-auto block max-h-full max-w-full w-auto h-auto object-contain bg-[var(--ds-surface)] ${ART_FRAME}`}
        style={phoneUi && flipBox && flipArtMaxH ? { maxWidth: flipBox.w, maxHeight: flipArtMaxH } : undefined} />
    ) : (
      <div className={`${phoneUi ? 'min-h-[200px]' : 'min-h-[300px]'} w-[70vw] max-w-md ${RADIUS_CONTROL} ${MISSING_ART}`}>
        {page.panel ? 'Image missing for this panel' : 'Image missing for this page'}
      </div>
    );
    if (!phoneUi) return (
      <div key={index} ref={preview ? undefined : sheetElement} data-no-quickfinder="" className="relative inline-flex max-h-full max-w-full">
        {art}
        {page.panel && <PanelDialogue panel={page.panel} layout={textLayout} placement="overlay" reader />}
        {fxOn && <HalftoneOverlay />}
      </div>
    );
    const showDialogue = page.panel && textLayout !== 'none' && readerDialogueBlocks(page.panel).length > 0;
    return (
      <div key={index} ref={preview ? undefined : sheetElement} data-testid={preview ? undefined : 'flip-page'}
        className="flex max-h-full w-full flex-col items-center" style={{ gap: FLIP_GAP_PX }}>
        <div data-testid={preview ? undefined : 'flip-art'} data-no-quickfinder="" className="relative inline-flex max-w-full shrink-0">
          {art}
          {fxOn && <HalftoneOverlay />}
        </div>
        {showDialogue && page.panel && (
          <div ref={preview ? undefined : setFlipDialogue} data-testid={preview ? undefined : 'flip-dialogue'}
            data-no-page-turn="" className="w-full shrink-0 overflow-y-auto overscroll-contain"
            style={{ maxWidth: FLIP_DIALOGUE_MAX_W, maxHeight: flipDialogueMax ?? `${FLIP_DIALOGUE_MAX_SHARE * 100}%` }}>
            <PanelDialogue panel={page.panel} layout={textLayout} placement="below" reader />
          </div>
        )}
      </div>
    );
  };

  const goNext = () => turnSurface.current?.turn(1);
  const goPrev = () => turnSurface.current?.turn(-1);
  const legacyState = project.state as typeof project.state & {readingDirection?:string; format?:{readingDirection?:string}};
  const rtl = (legacyState.readingDirection ?? legacyState.format?.readingDirection ?? (project.state.layoutType === 'manga' ? 'rtl' : 'ltr')) === 'rtl';
  const canTurn = (dir: PaperTurnDirection) => pageIndex + dir >= 0 && pageIndex + dir < pages.length;
  const commitTurn = (dir: PaperTurnDirection) => {
    if (!canTurn(dir)) return;
    if (soundOn) playPageTurnSound();
    modeChosen.current = true;
    setPageIndex(pageIndex + dir);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input,textarea,select,[contenteditable="true"]')) return;
      if ((e.key === ' ' || e.key === 'Enter') && t?.closest('button,a[href],summary,[role="button"],[role="menuitem"]')) return;
      if (e.key === 'Escape') {
        // Esc peels one layer at a time: the menu, then the reading mode, then the comic.
        if (menuOpen) { setMenuOpen(false); return; }
        if (readingMode) { exitReadingMode(); return; }
        handleAttemptClose();
        return;
      }
      if (readerMode === 'flip') {
        if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); goNext(); }
        else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || e.key === 'PageUp') { e.preventDefault(); goPrev(); }
        else if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          // Home and End flip too: the first page swings in backwards, the last one forwards.
          const target = e.key === 'Home' ? 0 : Math.max(pages.length - 1, 0);
          if (target === pageIndex) return;
          const move = () => { if (soundOn) playPageTurnSound(); modeChosen.current = true; setPageIndex(target); };
          if (turnSurface.current) turnSurface.current.jump(target > pageIndex ? 1 : -1, move, renderFlipPage(target, true));
          else move();
        }
      } else {
        const el = scrollRef.current;
        if (!el) return;
        const page = el.clientHeight * 0.9;
        const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
        if (e.key === 'ArrowDown') { e.preventDefault(); el.scrollBy({ top: 140, behavior }); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); el.scrollBy({ top: -140, behavior }); }
        else if (e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); el.scrollBy({ top: page, behavior }); }
        else if (e.key === 'PageUp') { e.preventDefault(); el.scrollBy({ top: -page, behavior }); }
        else if (e.key === 'Home') { e.preventDefault(); el.scrollTo({ top: 0, behavior }); }
        else if (e.key === 'End') { e.preventDefault(); el.scrollTo({ top: el.scrollHeight, behavior }); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readerMode, pageIndex, pages.length, menuOpen, readingMode, rtl, soundOn]);

  // The reading mode's Back-stack layer ('fullscreen') comes and goes with readingMode: entering pushes its entry,
  // leaving with a control pops it (useBackLayer above).
  const enterReadingMode = useCallback(() => {
    setReadingMode(true);
    setMenuOpen(false);
    setChromeVisible(false);
    if (shouldShowIosFullscreenNote()) {
      markIosFullscreenNoteSeen();
      setShowIosNote(true);
    }
  }, []);

  // Leaving the reading mode brings the controls back (that is what the reader asked for by tapping Exit).
  const exitReadingMode = () => {
    setReadingMode(false);
    setChromeVisible(true);
    setChromeTick((n) => n + 1);
  };

  // Called synchronously from the tap (the browser only grants full screen inside the user gesture). The label
  // never flips optimistically: native state arrives as fullscreenchange, the fallback sets readingMode.
  const toggleFullscreen = () => {
    if (readingMode) {
      exitReadingMode();
      return;
    }
    if (isFullscreenActive(readerRef.current)) {
      exitFullscreen();
      return;
    }
    enterFullscreen(readerRef.current, { onFallback: enterReadingMode });
  };

  // Phones: a tap on the art shows or hides the chrome (a tap with the menu open just closes the menu).
  const onArtTap = (e: React.MouseEvent) => {
    if (!phoneUi) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="menu"]')) return;
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    setChromeVisible((v) => !v);
  };
  const showChrome = () => {
    setChromeVisible(true);
    setChromeTick((n) => n + 1);
  };
  const menuSelect = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };

  const infoDetails = (
    <div className={`space-y-3 text-sm ${INK}`}>
      <div>
        <div className={OVERLINE}>Title</div>
        <div className="font-semibold">{project.name}</div>
      </div>
      <div>
        <div className={OVERLINE}>Author</div>
        <div>{project.authorName || 'Unknown creator'}</div>
      </div>
      <div>
        {/* A classic comic is never published (no check, no listing; only Comic Studio comics publish): an older one
            made public before is read by its link, and one read through a share link was shared with this reader.
            The owner's own copy reads "Not public", never "Private": a share link made in Share still opens it. */}
        <div className={OVERLINE}>Visibility</div>
        <div data-testid="reader-visibility">
          {project.isPublic ? 'Anyone with the link' : isReadOnly ? 'Shared with you' : 'Not public'}
        </div>
      </div>
      <div>
        <div className={OVERLINE}>Overview</div>
        <p className="whitespace-pre-wrap">{project.state.overview || 'No overview added yet.'}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className={`${HAIRLINE} ${RADIUS_CONTROL} p-2`}>
          <div className={OVERLINE}>Panels</div>
          <div>{panelCount}</div>
        </div>
        <div className={`${HAIRLINE} ${RADIUS_CONTROL} p-2`}>
          <div className={OVERLINE}>Layout</div>
          <div>{project.state.layoutType || 'grid'}</div>
        </div>
      </div>
      {project.state.storyMood && (
        <div className={`${HAIRLINE} ${RADIUS_CONTROL} p-2`}>
          <div className={OVERLINE}>Mood the AI read</div>
          <div className="font-semibold">{project.state.storyMood.label}</div>
          <div className={`mt-0.5 text-xs ${MUTED}`}>{project.state.storyMood.summary}</div>
        </div>
      )}
    </div>
  );

  const storyText = (
    <pre className={STORY_TEXT}>{project.state.script || "No story text yet."}</pre>
  );

  return (
    <div
      ref={readerRef}
      className={`fixed inset-0 ${Z.reader} flex flex-col overflow-hidden bg-[var(--ds-well)] text-[var(--ds-ink)]`}
      data-testid="classic-reader"
      data-phone={phoneUi ? 'true' : 'false'}
      data-reading-mode={readingMode ? 'true' : 'false'}
      data-chrome={chromeHidden || (!phoneUi && readingMode) ? 'hidden' : 'visible'}
      style={
        phoneUi
          ? {
              // Edge-to-edge on notched phones (viewport-fit=cover): keep the art out of the cut-outs. The floating
              // chrome pads itself for the notch and the home indicator (bar, menu, Exit, note, scroller).
              paddingLeft: 'var(--sa-left)',
              paddingRight: 'var(--sa-right)',
              ...(readingMode ? { height: '100dvh', bottom: 'auto' } : null)
            }
          : { ...SAFE_FRAME, ...(readingMode ? { height: '100dvh', bottom: 'auto' } : null) }
      }
    >
      {phoneUi && (
        // Screen readers and keyboards can always bring the chrome back, even while it is hidden.
        <button type="button" className={`sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 ${Z.dialog} ${RADIUS_CONTROL} focus:bg-[var(--ds-raised)] focus:px-3 focus:py-2 focus:text-[var(--ds-ink)] ${FOCUS_RING}`} onClick={showChrome}>
          Show reader controls
        </button>
      )}
      {!phoneUi && !readingMode && (
      <StaticSiteHeader
        isAuthenticated={!!user}
        onGoHome={() => navigate('home')}
        onViewComics={() => navigate('gallery')}
        onEnterStudio={() => navigate('dashboard')}
        onSignIn={() => navigate('auth')}
        onOpenProfile={() => navigate('settings')}
        onNavigate={navigate}
      />
      )}

      {phoneUi && (
        <header
          data-testid="reader-phone-bar"
          aria-hidden={chromeHidden || undefined}
          className={`absolute inset-x-0 top-0 ${Z.chrome} border-b border-[var(--ds-hairline)] bg-[var(--ds-raised)] ${chromeFade(chromeHidden)} ${chromeHidden ? '-translate-y-full' : 'translate-y-0'}`}
          style={{ paddingTop: 'var(--sa-top)', paddingLeft: 'calc(var(--sa-left) + 12px)', paddingRight: 'calc(var(--sa-right) + 4px)' }}
          onPointerDown={() => setChromeTick((n) => n + 1)}
        >
          <div className="flex min-h-[48px] items-center gap-1">
            <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">{project.name}</h1>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className={PHONE_BTN}
              aria-label="More reader options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className={PHONE_BTN}
              aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
            </button>
            <button type="button" onClick={handleAttemptClose} className={PHONE_BTN} aria-label="Close reader">
              <X className="h-6 w-6" />
            </button>
          </div>
        </header>
      )}

      {phoneUi && menuOpen && (
        <div
          role="menu"
          aria-label="Reader options"
          className={`absolute right-2 ${Z.sheet} w-60 max-w-[calc(100%-16px)] overflow-y-auto overscroll-contain p-1 ${OVERLAY}`}
          style={{ top: 'calc(var(--sa-top) + 52px)', maxHeight: 'calc(100dvh - var(--sa-top) - 64px)' }}
        >
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => navigate('gallery'))}>
            <Library className="h-4 w-4 shrink-0" aria-hidden /> Library
          </button>
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => navigate('dashboard'))}>
            <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden /> Dashboard
          </button>
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => setShowStory(true))}>
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden /> Story
          </button>
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => setShowInfo(true))}>
            <Info className="h-4 w-4 shrink-0" aria-hidden /> Info
          </button>
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => setShowComments(true))}>
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden /> Comments
          </button>
          <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => chooseMode(readerMode === 'scroll' ? 'flip' : 'scroll'))}>
            {readerMode === 'scroll' ? <BookOpen className="h-4 w-4 shrink-0" aria-hidden /> : <Rows3 className="h-4 w-4 shrink-0" aria-hidden />}
            {readerMode === 'scroll' ? 'Page flip' : 'Scroll'}
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={fxOn} className={PHONE_MENU_ITEM} onClick={toggleFx}>
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden /> Paper texture
            <span className="ml-auto text-[12px] text-[var(--ds-muted)]">{fxOn ? 'On' : 'Off'}</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={soundOn} className={PHONE_MENU_ITEM} onClick={toggleSound}>
            {soundOn ? <Volume2 className="h-4 w-4 shrink-0" aria-hidden /> : <VolumeX className="h-4 w-4 shrink-0" aria-hidden />} Page-turn sound
            <span className="ml-auto text-[12px] text-[var(--ds-muted)]">{soundOn ? 'On' : 'Off'}</span>
          </button>
          {!user && (
            <button type="button" role="menuitem" className={PHONE_MENU_ITEM} onClick={menuSelect(() => navigate('auth'))}>
              <LogIn className="h-4 w-4 shrink-0" aria-hidden /> Sign in
            </button>
          )}
        </div>
      )}

      {((readingMode && (!phoneUi || chromeHidden)) || (nativeFullscreen && phoneUi && chromeHidden)) && (
        // The way out of full screen (the reading mode, or native full screen on a phone): always on screen while the
        // chrome is away (the bar's own toggle takes over when the chrome is showing).
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label="Exit full screen"
          className={`absolute ${Z.sheet} inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-[var(--ds-radius-pill)] px-3 text-[13px] font-semibold ${INVERSE_SURFACE} shadow-[shadow:var(--ds-shadow-panel)] transition-opacity duration-[var(--ds-motion-medium)] hover:opacity-90 ${FOCUS_RING}`}
          style={{ top: 'calc(var(--sa-top) + 8px)', right: 'calc(var(--sa-right) + 8px)' }}
        >
          <Minimize2 className="h-4 w-4" aria-hidden /> Exit
        </button>
      )}

      {showIosNote && (
        <div
          role="status"
          className={`absolute inset-x-3 ${Z.sheet} mx-auto max-w-sm ${RADIUS_PANEL} ${INVERSE_SURFACE} p-3 text-[13px] leading-snug shadow-[shadow:var(--ds-shadow-panel)]`}
          style={{ bottom: 'calc(var(--sa-bottom) + 16px)' }}
        >
          <p>{IOS_FULLSCREEN_NOTE}</p>
          <div className="mt-1 flex justify-end">
            <button type="button" onClick={() => setShowIosNote(false)} className={buttonClasses({ variant: 'outline', size: 'sm', className: `min-h-[44px] px-4 text-[13px] font-semibold ${INVERSE_ACTION_QUIET}` })}>
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Reader Controls */}
      {!phoneUi && !readingMode && (
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-3 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className={`truncate text-lg sm:text-xl ${HEADING}`}>{project.name}</h1>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto p-1 [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden">
          <button
            onClick={() => navigate('gallery')}
            className={TOOL_BTN}
          >
            Library
          </button>
          <button
            onClick={() => navigate('dashboard')}
            className={TOOL_BTN}
          >
            Dashboard
          </button>
          <button
            onClick={() => setShowStory((prev) => !prev)}
            className={TOOL_BTN}
          >
            <BookOpen className="w-4 h-4" /> Story
          </button>
          <button
            onClick={() => setShowInfo((prev) => !prev)}
            className={TOOL_BTN}
          >
            Info
          </button>
          <button
            onClick={() => setShowComments((prev) => !prev)}
            className={TOOL_BTN}
          >
            <MessageSquareText className="w-4 h-4" /> Comments
          </button>
          <div role="group" aria-label="Reading mode" className="inline-flex gap-1">
            <button type="button" aria-pressed={readerMode==='flip'} onClick={()=>chooseMode('flip')} className={readerMode==='flip' ? TOOL_BTN_ON : TOOL_BTN}>Page flip</button>
            <button type="button" aria-pressed={readerMode==='scroll'} onClick={()=>chooseMode('scroll')} className={readerMode==='scroll' ? TOOL_BTN_ON : TOOL_BTN}>Scroll</button>
          </div>
          <details className="shrink-0">
            <summary className={TOOL_BTN}>Reading options</summary>
            <div className="mt-1 flex gap-1">
              <button type="button" onClick={toggleFx} title="Halftone comic texture" aria-pressed={fxOn} className={TOOL_BTN}><Sparkles className="h-4 w-4" /> Paper texture</button>
              <button type="button" onClick={toggleSound} aria-pressed={soundOn} className={TOOL_BTN}>
                {soundOn ? <Volume2 className="h-4 w-4"/> : <VolumeX className="h-4 w-4"/>} Page-turn sound
              </button>
            </div>
          </details>
          <button
            onClick={toggleFullscreen}
            className={TOOL_BTN}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {isFullscreen ? 'Exit' : 'Full'}
          </button>
          <button onClick={handleAttemptClose} className={ICON_BTN} aria-label="Close reader">
            <X className="size-5" />
          </button>
        </div>
      </header >
      )}

      <div className="flex-1 flex overflow-hidden">
        {/* Main Comic Area */}
        <div className="flex-1 overflow-hidden bg-[var(--ds-well-strong)]" onClick={onArtTap}>
          {readerMode === 'scroll' ? (
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className={phoneUi ? 'h-full overflow-y-auto overscroll-contain custom-scrollbar flex justify-center' : 'h-full overflow-y-auto custom-scrollbar p-4 md:p-8 flex justify-center'}
              // Phones: the art runs edge to edge under the floating bar (which hides itself while reading).
              style={phoneUi ? { paddingTop: 52, paddingBottom: 'calc(var(--sa-bottom) + 12px)' } : undefined}
            >
              <div className="min-h-full w-full max-w-4xl bg-[var(--ds-surface)] shadow-[shadow:var(--ds-shadow-panel)]">
                {showStory && !phoneUi && (
                  <div className="border-b border-[var(--ds-hairline)] p-6">
                    <div className={`${STORY_BOX} p-4`}>
                      <div className={`mb-2 ${OVERLINE}`}>Story</div>
                      <pre className={STORY_TEXT}>{project.state.script || "No story text yet."}</pre>
                    </div>
                  </div>
                )}
                {cover && (
                  <div data-classic-page={0} data-no-quickfinder="" className="border-b border-[var(--ds-hairline)] bg-[var(--ds-well)] p-6">
                    <div className={`overflow-hidden ${RADIUS_PANEL} ${ART_FRAME}`}>
                      <img src={cover} alt={`${project.name} cover`} className="block w-full h-auto animate-fade-in" />
                    </div>
                  </div>
                )}
	                {/* The pages keep the browser's own right-click menu (Save image, Copy image): data-no-quickfinder. */}
	                <div data-no-quickfinder="" className={`${phoneUi ? 'p-2' : 'p-4 sm:p-8'} ${getLayoutClass()}`}>
	                  {allPanelsMissingArt && (
	                    <div role="status" className={`col-span-full py-6 text-center font-semibold ${RADIUS_PANEL} ${ATTENTION_NOTE}`}>
	                      All panel artwork is currently missing for this comic.
	                    </div>
	                  )}
                  {panels.map((panel, idx) => (
                    <RevealOnScroll key={idx} pageIndex={idx + Number(!!cover)} className={getPanelClass(idx)}>
                      <div className={`relative bg-[var(--ds-surface)] ${ART_FRAME}`}>
                        {panel.imageUrl ? (
                          <img src={panel.imageUrl} alt={derivePanelTitle(panel, idx)} loading="lazy" className="block w-full h-auto animate-fade-in" />
                        ) : (
                          <div className={`min-h-[280px] w-full border-b border-[var(--ds-hairline)] ${MISSING_ART}`}>
                            Image missing for this panel
                          </div>
                        )}
                        {!panel.imageUrl && (
                          <div className={`border-x-0 border-t-0 px-3 py-1 text-[11px] font-semibold ${ATTENTION_NOTE}`}>
                            Dialogue shown without artwork
                          </div>
                        )}
                        <PanelDialogue panel={panel} layout={textLayout} placement="auto" reader />
                        {fxOn && <HalftoneOverlay />}
	                      </div>
	                    </RevealOnScroll>
	                  ))}
	                  {studioPages.map((page, idx) => (
	                    <RevealOnScroll key={page.id || idx} pageIndex={idx + panels.length + Number(!!cover)} className="col-span-full">
	                      {page.imageUrl ? (
	                        <img src={page.imageUrl} alt={`${project.name} page ${idx + 1}`} loading="lazy" className={`mx-auto block h-auto max-w-full animate-fade-in ${ART_FRAME}`} />
	                      ) : (
	                        <div className={`min-h-[280px] w-full ${RADIUS_PANEL} ${MISSING_ART}`}>
	                          Image missing for this page
	                        </div>
	                      )}
	                    </RevealOnScroll>
	                  ))}
	                  {panels.length === 0 && studioPages.length === 0 && (
	                    <div className={`col-span-full py-20 text-center font-semibold ${TEXT_XL} ${MUTED}`}>
	                      This comic hasn't been drawn yet!
	                    </div>
	                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className={phoneUi ? 'h-full flex flex-col' : 'h-full flex flex-col items-center p-2 sm:p-4'}>
              <div className={phoneUi ? 'relative flex flex-col w-full flex-1 min-h-0 bg-[var(--ds-well)] overflow-hidden' : `flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-hidden bg-[var(--ds-surface)] ${HAIRLINE} ${RADIUS_PANEL} shadow-[shadow:var(--ds-shadow-panel)]`}>
                {showStory && !phoneUi && (
                  <div className="max-h-40 shrink-0 overflow-y-auto border-b border-[var(--ds-hairline)] p-4 custom-scrollbar">
                    <div className={`${STORY_BOX} p-3`}>
                      <div className={`mb-2 ${OVERLINE}`}>Story</div>
                      <pre className={STORY_TEXT}>{project.state.script || "No story text yet."}</pre>
                    </div>
                  </div>
                )}
                {pages.length > 0 ? (
                  <PaperTurnSurface ref={turnSurface} elementRef={phoneUi ? setFlipRegion : undefined}
                    data-testid={phoneUi ? 'flip-region' : undefined}
                    className="classic-paper-stage flex-1 min-h-0 overflow-hidden select-none bg-[var(--ds-well)]"
                    paperElement={()=>sheetElement.current}
                    pageKey={project.id+':'+pageIndex} rtl={rtl} isZoomed={isViewportZoomed}
                    turnStyle={turnStyle} reducedMotion={readerPrefs.reduceMotion}
                    onClick={event => {
                      if (!event.detail || isViewportZoomed() || menuOpen || (event.target instanceof Element && event.target.closest('button,a,[data-no-page-turn]'))) return;
                      const box = event.currentTarget.getBoundingClientRect();
                      if (!box.width) return;
                      const x = (event.clientX-box.left)/box.width;
                      if (x>0.24 && x<0.76) return;
                      const dir = (x>0.5)!==rtl ? 1 : -1;
                      if (canTurn(dir)) { event.stopPropagation(); turnSurface.current?.turn(dir); }
                    }}
                    canTurn={canTurn} onTurn={commitTurn} renderAdjacent={dir=>renderFlipPage(pageIndex+dir,true)}>
                    {renderFlipPage(pageIndex,false)}
                  </PaperTurnSurface>
                ) : (
                  <div className={`flex flex-1 items-center justify-center p-10 text-center font-semibold ${TEXT_XL} ${MUTED}`}>This comic hasn't been drawn yet!</div>
                )}
                <div
                  className={phoneUi ? `absolute inset-x-0 bottom-0 ${Z.chrome} border-t border-[var(--ds-hairline)] bg-[var(--ds-raised)] ${chromeFade(chromeHidden)} ${chromeHidden ? 'translate-y-full' : 'translate-y-0'}` : 'shrink-0 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)]'}
                  style={phoneUi ? { paddingBottom: 'var(--sa-bottom)' } : undefined}
                  aria-hidden={chromeHidden || undefined}
                  onPointerDown={phoneUi ? () => setChromeTick((n) => n + 1) : undefined}
                >
                  <div className="h-1 bg-[var(--ds-well-strong)]" aria-hidden>
                    <div className={`${PROGRESS_FILL} transition-[width] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none`} style={{ width: `${(Math.min(pageIndex + 1, pages.length) / Math.max(pages.length, 1)) * 100}%` }} />
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3">
                    <button onClick={goPrev} disabled={pageIndex <= 0} className={PAGE_BTN}>
                      {rtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />} Prev
                    </button>
                    <div className={`text-xs font-semibold tabular-nums ${INK}`}>{Math.min(pageIndex + 1, Math.max(pages.length, 1))} / {Math.max(pages.length, 1)}</div>
                    <button onClick={goNext} disabled={pageIndex >= pages.length - 1} className={PAGE_BTN}>
                      Next {rtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                {phoneUi && chromeHidden && (
                  // While the chrome is away, a hairline progress bar keeps your place.
                  <div className={`pointer-events-none absolute inset-x-0 bottom-0 ${Z.chrome} h-1 bg-[var(--ds-hairline)]`} aria-hidden>
                    <div className={PROGRESS_FILL} style={{ width: `${(Math.min(pageIndex + 1, pages.length) / Math.max(pages.length, 1)) * 100}%` }} />
                  </div>
                )}
              </div>
              {!phoneUi && <div className={`mt-1.5 hidden text-[11px] sm:block ${MUTED}`}>{turnStyle === 'paper' ? 'Drag or click a page edge to turn' : 'Click a page edge to turn'} · ← → or Space · Home/End to jump · Esc to close · swipe on touch</div>}
            </div>
          )}
        </div>

        {showInfo && !phoneUi && (
          <aside className="w-full shrink-0 overflow-y-auto border-l border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4 md:w-80">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[length:var(--ds-text-lg)] font-semibold leading-6 text-[var(--ds-ink)]">Comic Info</h2>
              <button onClick={() => setShowInfo(false)} className={`-mr-2 md:hidden ${ICON_BTN}`} aria-label="Close info">
                <X className="w-5 h-5" />
              </button>
            </div>
            {infoDetails}
          </aside>
        )}
      </div>

      {!phoneUi && !readingMode && (
      <LegalMicroLinks
        onOpenPrivacy={leaveTo(onOpenPrivacy)}
        onOpenTerms={leaveTo(onOpenTerms)}
        onOpenFaq={leaveTo(onOpenFaq)}
      />
      )}

      {phoneUi && showInfo && (
        <PhoneSheet title="Comic Info" onClose={() => setShowInfo(false)}>
          {infoDetails}
          {/* The site footer is not drawn inside the phone reader: its links live here. */}
          <div className="mt-5 border-t border-[var(--ds-hairline)] pt-3">
            <div className={OVERLINE}>DreamStream</div>
            <div className={`mt-1 flex flex-wrap items-center gap-x-1 text-[13px] font-semibold ${MUTED}`}>
              <button type="button" onClick={leaveTo(onOpenPrivacy)} className={`min-h-[44px] ${RADIUS_CONTROL} px-2 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}>Privacy Policy</button>
              <button type="button" onClick={leaveTo(onOpenTerms)} className={`min-h-[44px] ${RADIUS_CONTROL} px-2 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}>Terms &amp; Conditions</button>
              <button type="button" onClick={leaveTo(onOpenFaq)} className={`min-h-[44px] ${RADIUS_CONTROL} px-2 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}>FAQs</button>
              <a href={`mailto:${SUPPORT_EMAIL}`} className={`inline-flex min-h-[44px] items-center ${RADIUS_CONTROL} px-2 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}>Contact</a>
            </div>
          </div>
        </PhoneSheet>
      )}

      {phoneUi && showStory && (
        <PhoneSheet title="Story" onClose={() => setShowStory(false)}>
          {storyText}
        </PhoneSheet>
      )}

      {showComments && (
        <div className={`fixed inset-y-0 left-0 ${Z.dialog} flex w-full flex-col border-r border-[var(--ds-overlay-edge)] bg-[var(--ds-raised)] shadow-[shadow:var(--ds-shadow-overlay)] md:w-96`} style={{ paddingTop: 'var(--sa-top)', paddingBottom: 'var(--sa-bottom)', paddingLeft: 'var(--sa-left)' }}>
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--ds-hairline)] p-4">
            <div className="text-[length:var(--ds-text-lg)] font-semibold leading-6 text-[var(--ds-ink)]">Comments</div>
            <button onClick={() => setShowComments(false)} className={ICON_BTN} aria-label="Close comments">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-[var(--ds-well)]">
            <CommentSection projectId={project.id} onNavigate={onNavigate ? navigate : undefined} />
          </div>
        </div>
      )}
      {/* Review Modal */}
      <ReviewModal
        isOpen={showReviewModal}
        onClose={() => leaveReader(onClose)} // If they skip/close modal, we just close the reader
        onSubmit={handleReviewSubmit}
        projectName={project.name}
      />
    </div >
  );
};
