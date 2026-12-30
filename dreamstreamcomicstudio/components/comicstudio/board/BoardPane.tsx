// The Board — the "living comic". A structured, always-current view of the ComicDoc that
// fills in as the director works: Story · Cast · Style · Pages · Read. Each tab keeps its
// own scroll position; the page editor opens over everything when a page is focused (and the
// back gesture closes it first — mobile.md §3.10).
//
// Feature tabs (Media, Languages, …) come from the tab registry (features.ts, contract
// §13.2): they merge with the built-ins by `order` and show only while `visible(doc, caps)`.
//
// Standalone boards retain an inline tab strip. The project shell supplies left navigation
// and uses navigation="external" to give this pane all remaining height.
// Small standalone screens: the tab strip is a row of 44 px chips that
// scrolls sideways with snap, fades the clipped edge so it reads as "more", and keeps the active
// tab in view; inactive badges step aside below 380 px. The spend gate stays pinned above the
// scroller as ONE compact line in a narrow board (details on demand) so the content keeps ≥ 45 %
// of a phone screen. The book timeline docks at the foot (its own summary bar; collapsed below
// `lg`, remembered per device; hidden in Read, where the reader owns the whole pane).
//
// Feature tabs show only while their `visible(doc, caps)` holds (Media once the comic has an image,
// Languages once there is dialogue). A tab the user is ON stays listed and rendered even if its
// check flips (a card or the director can open Languages early): never a blank panel.
// Prices print through formatCostForUser — governed users see a share of their usage, never dollars.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { getImageModel } from '../../../shared/comic/models';
import type { ComicDoc } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { BoardTab, StudioController } from '../types';
import { boardTabsFor, CHANGED_WORD, ChangedDot } from './boardNavigation';
import { ACCENT_SOFT_BG, CLIP_TEXT, FOCUS_RING, HAIRLINE, OVERLINE, RADIUS_PANEL, STATUS_SURFACE, TWO_LINE_TEXT, WRAP_TEXT } from '../../chat/studioDesign';
import { Skeleton } from '../../studio/kit/Shimmer';
import { CastTab } from './CastTab';
import { PageEditor } from './PageEditor';
import { PagesTab } from './PagesTab';
import { ReaderTab } from './ReaderTab';
import { StoryTab } from './StoryTab';
import { StyleTab } from './StyleTab';
import { pageProgress } from './boardModel';
import { CountUp } from '../../ds/CountUp';
import { saveDataOn } from '../mobile/feedback';
import { useCostFormat } from './costFormat';
import { GhostButton, PrimaryButton, cx, edgeFadeMask, useClickGuard, useEdgeClip, useElementSize } from './ui';
import { useFormFactor } from '../mobile/useFormFactor';
import { useBackLayer } from '../mobile/backStack';
import { BookTimeline } from '../timeline/BookTimeline';
import { PremiereHost } from '../premiere/PremiereHost';

/** Below this board width the spend gate collapses to one line (details on demand). */
export const GATE_COMPACT_BELOW_PX = 520;
/** …and below this board HEIGHT (a landscape phone: the full banner would cover the Pages grid). */
export const GATE_COMPACT_BELOW_H_PX = 480;
/** Below this window width only the active tab keeps its badge (so the strip fits a 360 phone better). */
export const TAB_BADGES_MIN_WIDTH = 380;

export { BOARD_TABS, boardTabsFor } from './boardNavigation';

/** An open spend approval, mirrored on the board so a click here can be answered here. */
export const GateBanner: React.FC<{
  studio: StudioController;
  compact?: boolean;
  /** A short board (a landscape phone): the one-line banner drops its outer spacing (one 44 px row). */
  dense?: boolean;
  /** In the studio's stage strip: the same approval on the strip's own row, with no box of its own. */
  strip?: boolean;
}> = ({ studio, compact = false, dense = false, strip = false }) => {
  const gate = studio.doc?.gate;
  const { busyKey, fire } = useClickGuard(4000);
  // The gate this banner already sent an approval for. Approve keeps focus while it is sent, so a second Enter lands
  // on it again; the 4 s click guard alone would let that Enter send a second approval once it ends. The gate's
  // answer stays held until the gate closes (or a new gate opens), and is released only if the approval failed, so
  // the user can try again.
  const [answeredGateId, setAnsweredGateId] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const cost = useCostFormat(studio.caps);
  const open = !!gate && gate.status === 'open';
  // When the gate the user answered closes, the banner (and the Approve that held focus) unmounts and the browser
  // drops focus to <body>. If focus was inside the banner and nothing else took it, move it to the board's tab
  // panel, so a keyboard user carries on from the board instead of from the top of the page.
  const focusInside = useRef(false);
  useEffect(() => {
    if (open || !focusInside.current) return;
    focusInside.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.getElementById('board-panel')?.focus({ preventScroll: true });
  }, [open]);
  if (!gate || !open) return null;
  const onFocusIn = () => {
    focusInside.current = true;
  };
  const onFocusOut = (e: React.FocusEvent) => {
    // Focus moved to a real element outside the banner: the user went elsewhere, so leave their focus alone.
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) focusInside.current = false;
  };
  const approving = busyKey === 'approve' || answeredGateId === gate.id;
  const approve = () => {
    if (approving) return;
    const gateId = gate.id;
    setAnsweredGateId(gateId);
    const release = () => setAnsweredGateId((cur) => (cur === gateId ? null : cur));
    fire('approve', () =>
      Promise.resolve(studio.act({ type: 'approve_gate', gateId })).then(
        (out) => {
          // A failed approval (offline, refused) may be sent again; a skipped duplicate means one is already in flight.
          const o = out as { ok?: unknown; skipped?: unknown } | undefined;
          if (o && o.ok === false && !o.skipped) release();
        },
        release
      )
    );
  };
  const price = cost.quote(gate.estimateUsd);
  // A governed price is usage words, not an amount: closed, the strip leaves it to the details so the title keeps the line.
  const priceIsAmount = /\d/.test(price);
  // People read the model's nickname ("Nano Banana 2.1"), not a long raw id (visualqa P0-1 / P1-6).
  const modelName = getImageModel((gate.model || '').trim())?.nickname || gate.model;
  const images = `${gate.imageCount} ${gate.imageCount === 1 ? 'image' : 'images'} on ${modelName}`;
  const overBudget = gate.reason === 'budget' ? ' · over your budget cap' : '';
  const small = compact || strip;
  const buttons = (
    <div className="flex shrink-0 gap-2">
      {/* keepFocusWhileBusy: Enter on Approve leaves focus on Approve while it is sent (a disabled button dropped it
          to <body>), and a second Enter sends nothing until the gate closes or the approval fails. */}
      <PrimaryButton size={small ? 'xs' : 'sm'} busy={approving} keepFocusWhileBusy onClick={approve}>
        Approve
      </PrimaryButton>
      <GhostButton size={small ? 'xs' : 'sm'} disabled={approving} onClick={() => fire('decline', () => studio.act({ type: 'decline_gate', gateId: gate.id }))}>
        Not now
      </GhostButton>
    </div>
  );

  if (strip) {
    return (
      <div
        role="region"
        aria-label="Waiting for your approval"
        data-gate-banner="strip"
        onFocus={onFocusIn}
        onBlur={onFocusOut}
        className="flex min-w-0 items-center gap-3 text-[12px] leading-4 text-[var(--ds-ink)]"
      >
        <div className="flex min-w-0 items-center gap-2" title={`${gate.title} · ${price} · ${images}${overBudget}`}>
          <span className={cx('font-semibold', TWO_LINE_TEXT)}>{gate.title}</span>
          <span className="shrink-0 tabular-nums">{price}</span>
          <span className={cx('hidden text-[var(--ds-muted)] [@media(min-width:1440px)]:block', CLIP_TEXT)}>{images}</span>
          {gate.reason === 'budget' && (
            // Said with an icon and heavier ink, never a colour: it stands beside a price.
            <span className="inline-flex shrink-0 items-center gap-1 font-semibold" data-gate-over-budget>
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden /> Over your budget cap
            </span>
          )}
        </div>
        {buttons}
      </div>
    );
  }

  if (compact) {
    // One calm line (≤ 56 px) on phones and narrow panes: what, how much, Approve / Not now.
    return (
      <div
        role="region"
        aria-label="Waiting for your approval"
        data-gate-banner="compact"
        onFocus={onFocusIn}
        onBlur={onFocusOut}
        className={cx('mx-2 shrink-0 border border-[var(--ds-hairline)] px-2.5 text-[var(--ds-ink)]', RADIUS_PANEL, ACCENT_SOFT_BG, dense ? 'mt-1 py-0' : 'mt-2 py-1.5')}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setDetails((d) => !d)}
            aria-expanded={details}
            title={`${gate.title} · ${price} · ${images}${overBudget}`}
            data-gate-summary={details ? 'open' : 'closed'}
            className={cx(
              'flex min-h-[36px] min-w-0 flex-1 gap-1 text-left text-[12.5px] leading-snug coarse:min-h-[44px]',
              FOCUS_RING,
              // Opened (one tap; a phone has no hover title): the whole label and the whole price, wrapped onto as
              // many lines as they need — closed it was "Draw the re… · ≈ $1.…" (the phone gate label).
              details ? 'flex-wrap items-start py-1' : 'items-center'
            )}
          >
            {/* Closed, the title (the decision) may take two lines; the amount is capped so it never squeezes the title. */}
            <span className={cx('font-semibold', details ? WRAP_TEXT : TWO_LINE_TEXT)}>{gate.title}</span>
            {(details || priceIsAmount) && (
              <span className={cx('tabular-nums text-[var(--ds-muted)]', details ? WRAP_TEXT : 'min-w-0 max-w-[30%] shrink-0 truncate')}>
                {/* Closed, the price shares the title's line ("Title · price"). Opened, it may wrap onto its own line, so it
                    drops the separator rather than start a line with a dangling "·"; the gap still parts the two. */}
                {details ? price : `· ${price}`}
              </span>
            )}
            <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)] transition-transform motion-reduce:transition-none', details && 'mt-0.5 rotate-180')} aria-hidden />
            <span className="sr-only">{details ? 'Hide details' : 'Show details'}</span>
          </button>
          {buttons}
        </div>
        {details && (
          <p className="pb-1 pt-0.5 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
            {images}
            {overBudget}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Waiting for your approval"
      data-gate-banner="full"
      onFocus={onFocusIn}
      onBlur={onFocusOut}
      className={cx('mx-3 mt-3 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border border-[var(--ds-hairline)] px-3 py-2.5 sm:mx-4', RADIUS_PANEL, ACCENT_SOFT_BG)}
    >
      <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        <span className="font-semibold">{gate.title}</span>
        <span className="text-[var(--ds-muted)]">
          {' '}
          · {price} · {images}
          {overBudget}
        </span>
      </div>
      {buttons}
    </div>
  );
};

/** A feature surface docked in the board (the book timeline): a crash hides it, never the board. */
class DockBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[comicstudio] board dock failed to render', error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The board while the page editor is open over it (a full-screen modal): frozen. Every edit in the
 * editor — a balloon drop, a line of text — changes the doc, and without this the whole board behind
 * the modal (every page card, the tab strip, the gate, the book timeline) re-rendered inside the same
 * task as the drop: one 190–230 ms task on a mid phone (QA `editor-drop-long-task`). Nobody can see or
 * touch the board then (the modal covers it and traps focus); it catches up in one render the moment
 * the editor closes. Hooks inside it (store subscriptions) still update themselves.
 */
export const FrozenWhileEditing = React.memo<{ frozen: boolean; children: React.ReactNode }>(
  ({ children }) => <>{children}</>,
  // Skip only while frozen before AND after: opening renders once (unchanged), closing catches up.
  (prev, next) => prev.frozen && next.frozen
);
FrozenWhileEditing.displayName = 'FrozenWhileEditing';

const TabBadge: React.FC<{ children: React.ReactNode; active: boolean }> = ({ children, active }) => (
  <span
    className={cx(
      // The 11 px step of the chrome scale (--ds-text-xs; it follows the user's text size), not a spelled 10 px (FX-15).
      'min-w-[1.25rem] rounded-full px-1.5 py-px text-center text-[length:var(--ds-text-xs)] font-semibold tabular-nums leading-4',
      active ? 'bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]' : 'bg-[var(--ds-well-strong)] text-[var(--ds-muted)]'
    )}
  >
    {children}
  </span>
);

export const BoardPane: React.FC<{
  studio: StudioController;
  navigation?: 'inline' | 'external';
  /** Shown at the top of the scrolling panel (not in Read, where the reader owns the scroll): the phone stage row. */
  lead?: React.ReactNode;
  /** The open approval is on screen already (its card in the chat beside, or the stage strip), so the board doesn't repeat it. */
  gateElsewhere?: boolean;
  /** Where the Pages tab puts its tools (the stage strip's own row); without it they stand above the pages. */
  toolsHost?: HTMLElement | null;
}> = ({ studio, navigation = 'inline', lead, gateElsewhere = false, toolsHost = null }) => {
  const { doc, tab, setTab, changedTabs } = studio;
  const ff = useFormFactor();
  const [dockTools, setDockTools] = useState<HTMLDivElement | null>(null);
  const [rootRef, rootSize] = useElementSize<HTMLDivElement>();
  const tabRefs = useRef<Partial<Record<BoardTab, HTMLButtonElement | null>>>({});
  const stripRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollTops = useRef<Partial<Record<BoardTab, number>>>({});
  const shownTab = useRef<BoardTab>(tab);

  // Remember each tab's scroll position; restore it when the tab comes back.
  const onScroll = useCallback(() => {
    if (scrollRef.current) scrollTops.current[shownTab.current] = scrollRef.current.scrollTop;
  }, []);
  useLayoutEffect(() => {
    shownTab.current = tab;
    if (scrollRef.current) scrollRef.current.scrollTop = scrollTops.current[tab] || 0;
  }, [tab]);

  const caps = studio.caps || DEFAULT_CAPS;
  const tabs = useMemo(() => (doc ? boardTabsFor(doc, caps, tab) : []), [doc, caps, tab]);
  const tabKey = tabs.map((t) => t.id).join('|');
  const { clip, measure } = useEdgeClip(stripRef, [tabKey, ff.width]);

  // Keep the active tab in view when it changes (a card or the director can switch tabs).
  useEffect(() => {
    const el = tabRefs.current[tab];
    if (el && typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      } catch {
        /* old engines without options */
      }
    }
    measure();
  }, [tab, tabKey, measure]);

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = tabs[next].id;
    setTab(id);
    tabRefs.current[id]?.focus();
  };

  // A focused page that no longer exists closes (the controller does this too; belt and braces).
  const focused = studio.focusedPageId && doc?.pages.some((p) => p.id === studio.focusedPageId) ? studio.focusedPageId : null;
  useEffect(() => {
    if (studio.focusedPageId && doc && !focused) studio.openPage(null);
  }, [studio, doc, focused]);
  // Android back / browser back closes the page editor before it leaves the studio.
  const { openPage } = studio;
  useBackLayer(!!focused, () => openPage(null), 'page-editor', 'route');

  if (!doc) {
    return (
      <div className="flex h-full min-h-0 flex-col" aria-busy={studio.loading || undefined}>
        {studio.loadError ? (
          <div role="alert" className={`m-4 rounded-2xl border ${STATUS_SURFACE.error} p-4 text-[13px] text-[var(--ds-ink)]`}>
            <p className="font-semibold">Couldn’t open this comic.</p>
            <p className="mt-1 text-[var(--ds-muted)]">{studio.loadError}</p>
            <GhostButton size="sm" className="mt-3" onClick={() => void studio.refresh()}>
              Try again
            </GhostButton>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            <Skeleton className="h-8 w-2/3" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="aspect-[2/3]" />
              <Skeleton className="aspect-[2/3]" />
            </div>
          </div>
        )}
      </div>
    );
  }

  const progress = pageProgress(doc);
  const badge = (id: BoardTab): React.ReactNode => {
    if (id === 'cast') return doc.cast.length ? doc.cast.length : null;
    // Pages drawn count up as they land (fn-feel: CountUp from the number shown; plain under Save-Data).
    if (id === 'pages')
      return progress.total ? (
        <>
          {saveDataOn() ? progress.ready : <CountUp value={progress.ready} mode="change" />}/{progress.total}
        </>
      ) : null;
    if (id === 'style') return doc.style.status === 'locked' ? '✓' : null;
    return null;
  };

  const gateCompact =
    (rootSize.width > 0 ? rootSize.width < GATE_COMPACT_BELOW_PX : ff.widthClass === 'compact') ||
    (rootSize.height > 0 ? rootSize.height < GATE_COMPACT_BELOW_H_PX : ff.heightClass === 'compact');
  const hideInactiveBadges = ff.width < TAB_BADGES_MIN_WIDTH;
  // A landscape phone (~343 px tall, of which the shell keeps ~140): the board's own chrome — the tab row
  // and the one-line gate — loses its outer padding, so the panel under them is not a 35 px slit.
  const denseChrome = ff.heightClass === 'compact';
  const mask = edgeFadeMask(clip);
  const externalNavigation = navigation === 'external';

  return (
    // data-no-quickfinder: a right-click on the board's pages keeps the board's own menu or the browser's (Save image),
    // never QuickFinder's on top of it (components/QuickFinder.tsx).
    <div ref={rootRef} className="flex h-full min-h-0 min-w-0 flex-col" data-board data-no-quickfinder="" data-board-frozen={focused ? 'true' : undefined}>
      <FrozenWhileEditing frozen={!!focused}>
        {!externalNavigation && <div className={cx('flex shrink-0 items-center gap-2 border-x-0 border-t-0 px-2 sm:px-4', denseChrome ? 'py-0.5' : 'py-1.5 sm:py-2', HAIRLINE)} data-board-tabs={denseChrome ? 'dense' : undefined}>
          <span className={cx('hidden md:inline', OVERLINE)}>Board</span>
          <div
            ref={stripRef}
            role="tablist"
            aria-label="Board"
            onScroll={measure}
            data-tab-strip
            className={cx('-mx-1 flex min-w-0 flex-1 snap-x snap-proximity scroll-px-2 gap-0.5 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', mask)}
          >
            {tabs.map((t, i) => {
              const active = t.id === tab;
              const b = badge(t.id);
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`board-tab-${t.id}`}
                  // The Assets tab is the media library's home on the board (declutter C2; DC-1 wave note 5). Read is a view,
                  // not the full-screen action, so it carries no id; History gets one only with DC-1 #7.
                  data-action={t.id === 'media' ? 'media' : undefined}
                  aria-selected={active}
                  aria-controls="board-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={cx(
                    `inline-flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-[13px] font-medium transition-all duration-[var(--ds-motion-medium)] ${FOCUS_RING} sm:px-2.5 coarse:min-h-[44px] coarse:px-3`,
                    active ? 'bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]' : 'text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]'
                  )}
                >
                  {/* Below 600 px: labels only (the row scrolls, with a fade, when it still doesn't fit). */}
                  <span className="hidden medium:inline-flex">{t.icon}</span>
                  {t.label}
                  {b !== null && (!hideInactiveBadges || active) && <TabBadge active={active}>{b}</TabBadge>}
                  {!active && changedTabs?.has(t.id) && (
                    <>
                      <ChangedDot />
                      <span className="sr-only">{CHANGED_WORD}</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>}
        {!gateElsewhere && <GateBanner studio={studio} compact={gateCompact} dense={denseChrome} />}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          id="board-panel"
          role="tabpanel"
          aria-labelledby={externalNavigation ? undefined : `board-tab-${tab}`}
          aria-label={externalNavigation ? `${tabs.find((item) => item.id === tab)?.label || 'Comic'} workspace` : undefined}
          tabIndex={-1}
          data-board-scroll={tab === 'read' ? 'reader' : 'board'}
          className={cx(
            'min-h-0 flex-1 overscroll-contain focus:outline-none',
            // Read: the reader owns the ONLY scroller (visualqa P1-6) — no nested scrolling, and on a phone
            // the page art shows on first view. Its root fills this box instead of forcing a min height.
            tab === 'read' ? 'flex flex-col overflow-hidden [&>div]:min-h-0' : 'overflow-y-auto'
          )}
        >
          {tab !== 'read' && lead}
          {tab === 'story' && <StoryTab studio={studio} doc={doc} />}
          {tab === 'cast' && <CastTab studio={studio} doc={doc} />}
          {tab === 'style' && <StyleTab studio={studio} doc={doc} />}
          {tab === 'pages' && <PagesTab studio={studio} doc={doc} toolsHost={toolsHost} dockHost={dockTools} />}
          {tab === 'read' && <ReaderTab studio={studio} doc={doc} />}
          {(() => {
            const reg = tabs.find((t) => t.id === tab)?.registration;
            return reg ? <reg.Component studio={studio} /> : null;
          })()}
        </div>
        {/* Timeline dock slot: the book timeline's own summary bar / strip (collapsed below lg; not in Read). */}
        <div data-board-dock className="min-w-0 shrink-0 empty:hidden">
          {tab !== 'read' && (
            <DockBoundary>
              <BookTimeline studio={studio} toolsRef={setDockTools} />
            </DockBoundary>
          )}
        </div>
      </FrozenWhileEditing>
      {focused && <PageEditor studio={studio} doc={doc} pageId={focused} />}
      {/* "Your comic is ready" (fn-premiere): once per comic, the first time every planned page is drawn. */}
      <PremiereHost studio={studio} doc={doc} hold={!!focused} />
    </div>
  );
};

export default BoardPane;
