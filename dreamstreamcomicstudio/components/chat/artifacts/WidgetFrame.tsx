import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, Expand, FoldVertical, LayoutDashboard, MoreHorizontal, Plus, RefreshCw, RotateCcw, UnfoldVertical } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../../ds/Menu';
import { claimPlayed, hasPlayed } from '../../ds/playedOnce';
import { FADE_IN, FOCUS_RING, STATUS_INK, TRANSITION, WIDGET_CAPTION, WIDGET_EDGE, WIDGET_LABEL, Z } from '../studioDesign';
import { DensityProvider, useLiveData, type WidgetDensity } from './kit';
import { ExpandLightbox } from './kit/ExpandLightbox';
import { CardFrameProvider, CardLimitContext, CardSlotContext, type CardFrame } from './kit/flow';
import { insideWords, useWholeLines } from './kit/preview';
import { prefersReducedMotion } from './kit/Chart';
import { useCoarsePointer } from './kit/useCoarsePointer';
import { WidgetViewProvider } from './kit/viewState';
import { readWidgetPrefs, widgetInstanceKey, widgetTitle, writeWidgetPrefs } from './kit/widgetPrefs';
import { PINNED_TILE, createDashboard, getDashboard, listDashboards } from '../../../services/customDashboards';
import { commitOps, type CommitResult } from '../../../services/board/commit';
import type { TripBoardArtifact } from '../../../shared/trip/types';

// The place a card has in an answer (docs/design/widgets.md). A card is part of the answer, so the frame draws nothing
// around it and nothing over it. What it adds is one quiet line, in the gap that is under every card anyway:
//
//  - on the left, how fresh the card is, when there is something to say;
//  - with a mouse or a keyboard, the controls on the right and the resize handle in the middle, only while the card is
//    pointed at or focused. The line keeps its height either way, so nothing moves;
//  - with a finger, one More button that holds the same controls.
//
// Two versions per card: `compact` (a glance) and `detailed`. Cards with a compact layout of their own read the mode
// with useDensity(); the others show their first whole lines and a row that says what else is inside. The model can
// pick the first mode with `density: 'compact'` in the data; after that the person's choice for this card wins.
//
// A card can be dragged taller by the handle under it (arrow keys move it too; a double click puts it back). Size and
// mode are remembered per card, not per type (kit/widgetPrefs.ts).

interface WidgetFrameProps {
  /** Artifact type — the starting point for the size and mode when this card has none of its own yet. */
  type: string;
  /** AI-provided density hint from the artifact data (`data.density`). */
  densityHint?: WidgetDensity;
  /** True when the card implements a real compact layout via useDensity(). */
  densityAware: boolean;
  /** Controlled density (used by the gallery's global toggle); hides the controls. */
  forcedDensity?: WidgetDensity;
  /** The refresh-whitelisted tool call that produced this widget. When present the
   *  frame offers "Add to dashboard" — the same call becomes a live board tile. */
  origin?: { tool: string; args: Record<string, unknown> };
  /** The artifact itself — cards WITHOUT a refreshable origin pin as a frozen
   *  snapshot instead, so every gallery component can live on a board. */
  snapshot?: { type: string; data: unknown };
  /** What this card's size and mode are remembered under (kit/widgetPrefs.ts widgetInstanceKey). */
  instanceKey?: string;
  /** The card's name: the frame's label and the title of the expanded view. */
  title?: string;
  children: React.ReactNode;
}

/** Short human label for a pinned tile, derived from the producing call's args. */
const tileLabelFor = (origin: { tool: string; args: Record<string, unknown> }): string | undefined => {
  const a = origin.args;
  const first = [a.symbol, a.location, a.query, a.topic, a.coin, a.destination]
    .find((v) => typeof v === 'string' && (v as string).trim());
  return typeof first === 'string' ? first : undefined;
};

/** The most a preview takes (px) for a card without a compact layout of its own; it ends on the last whole line. */
const PREVIEW_HEIGHT = 216;
const MIN_HEIGHT = 140;
const MAX_HEIGHT = 1400;
const KEY_STEP = 24;
const clampHeight = (h: number): number => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h));

/** In the expanded view the dialog is the edge. */
const EXPANDED: CardFrame = { framed: true, inAnswer: false, edged: true };

const timeOf = (iso?: string): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
};

/** Why a card did not get onto a board. */
const refusal = (board: string, { reason, rejected }: CommitResult): string => {
  const why = rejected[0]?.reason;
  if (reason === 'locked') return `${board} is locked`;
  if (reason === 'storage') return 'Not added: this browser’s storage is full';
  if (reason === 'missing') return `${board} is not there any more`;
  return why === 'limit' ? `${board} is full` : `Already on ${board}`;
};

/** The boards to add to, and a new one. Shared by the bar's button and the More menu. */
const BoardChoices: React.FC<{ onPick: (dashId: string | null, name: string) => void; fresh?: string }> = ({ onPick, fresh = 'New dashboard' }) => (
  <>
    <MenuLabel>Add to dashboard</MenuLabel>
    {listDashboards().map((d) => (
      <MenuItem key={d.id} disabled={d.locked} onSelect={() => onPick(d.id, d.name)}>
        <span aria-hidden="true" className="w-4 shrink-0 text-center leading-none">{d.icon || '▦'}</span>
        <span className="min-w-0 truncate">{d.locked ? `${d.name} (locked)` : d.name}</span>
      </MenuItem>
    ))}
    <MenuItem onSelect={() => onPick(null, 'My pulse')}>
      <Plus aria-hidden="true" />
      {fresh}
    </MenuItem>
  </>
);

/** A researched trip is kept as itself, never as a picture of itself: its dates still move and its picks are the person's. */
const pinTrip = async (data: TripBoardArtifact, dashId: string | null, boardName: string): Promise<{ ok: boolean; text: string }> => {
  const { TRIP_SAVE_WORDS, saveTripBoard, tripTile } = await import('../../../services/board/tripBoard');
  const save = await saveTripBoard(data);
  if (save.status === 'unfinished') return { ok: false, text: 'Not added yet: this trip is still being put together' };
  // On another board it shows the trip as it is saved, so an older answer or a locked trip board is no reason to refuse.
  const shows = save.datasetId && (save.status === 'saved' || save.status === 'kept' || (dashId && dashId !== save.board?.id));
  if (!shows) return { ok: false, text: TRIP_SAVE_WORDS[save.status as keyof typeof TRIP_SAVE_WORDS] };
  if (!dashId || dashId === save.board?.id) return { ok: true, text: save.status === 'kept' ? `Already on ${save.board!.name}` : `Added to ${save.board!.name}` };
  const result = commitOps(dashId, [{ op: 'add', tile: { ...tripTile(save.datasetId!, data.brief.title), size: 'l' } }], { by: 'you' });
  return result.ok ? { ok: true, text: `Added to ${boardName}` } : { ok: false, text: refusal(boardName, result) };
};

export const WidgetFrame: React.FC<WidgetFrameProps> = ({ type, densityHint, densityAware, forcedDensity, origin, snapshot, instanceKey, title, children }) => {
  const coarse = useCoarsePointer();
  const live = useLiveData();
  const prefKey = instanceKey ?? (origin || snapshot ? widgetInstanceKey({ type, data: snapshot?.data, origin }) : type);
  const name = title ?? widgetTitle({ type, data: snapshot?.data });

  const [prefs, setPrefs] = useState(() => readWidgetPrefs(prefKey, type));
  const save = (next: { density?: WidgetDensity; height?: number }) => {
    setPrefs(next);
    writeWidgetPrefs(prefKey, next);
  };
  const density: WidgetDensity = forcedDensity ?? prefs.density ?? (densityHint === 'compact' ? 'compact' : 'detailed');
  const height = typeof prefs.height === 'number' && prefs.height >= MIN_HEIGHT ? prefs.height : null;

  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [menuPage, setMenuPage] = useState<'main' | 'boards'>('main');
  const [menuOpen, setMenuOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  /** What came of adding the card to a board, in words. */
  const [pinned, setPinned] = useState<{ ok: boolean; text: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startH: number; last: number } | null>(null);
  const dragging = dragHeight !== null;
  const canPin = !forcedDensity && !!(origin || snapshot);
  const isTrip = snapshot?.type === 'trip_board';

  useEffect(() => {
    if (!pinned) return;
    const timer = window.setTimeout(() => setPinned(null), pinned.ok ? 2600 : 6000);
    return () => window.clearTimeout(timer);
  }, [pinned]);

  const pinTo = (dashId: string | null, boardName: string) => {
    if (isTrip)
      return void pinTrip(snapshot!.data as TripBoardArtifact, dashId, boardName).then(setPinned, () => setPinned({ ok: false, text: 'Not added. Try again' }));
    // Live-data cards pin their producing call (a refreshing tile); everything
    // else pins as a frozen snapshot of the artifact data.
    const tile = origin
      ? { tool: origin.tool, args: { ...origin.args }, label: tileLabelFor(origin), density }
      : snapshot
        ? { tool: PINNED_TILE, args: {}, label: widgetTitle(snapshot).slice(0, 60), density, snapshot }
        : null;
    if (!tile) return;
    if (dashId) {
      const result = commitOps(dashId, [{ op: 'add', tile }], { by: 'you' });
      return setPinned(result.ok ? { ok: true, text: `Added to ${boardName}` } : { ok: false, text: refusal(boardName, result) });
    }
    const made = createDashboard(boardName, '⚡', [{ ...tile, by: 'you' }]);
    setPinned(getDashboard(made.id) ? { ok: true, text: `Added to ${boardName}` } : { ok: false, text: 'Not added: this browser’s storage is full' });
  };

  // A card comes in once, with a short fade, however often the list around it is drawn again.
  const playKey = `card:${prefKey}`;
  const [enters] = useState(() => !hasPlayed(playKey));
  useEffect(() => {
    claimPlayed(playKey);
  }, [playKey]);

  // In a set of cards, say how big this one came up: that decides whether it can stand beside its neighbours.
  const slot = useContext(CardSlotContext);
  useLayoutEffect(() => slot?.(density === 'compact'), [slot, density]);

  // A card with no glance of its own: its first whole lines, then what else is inside.
  const preview = density === 'compact' && !densityAware;
  // A full card in a row to swipe ends the same way: the row is as tall as its tallest card, so none may be a tower.
  const rowLimit = useContext(CardLimitContext);
  const [whole, setWhole] = useState(false);
  const bounded = rowLimit !== null && density === 'detailed' && !whole && height === null && !dragging;
  const short = preview || bounded;
  const measured = useWholeLines(fitRef, short, preview ? PREVIEW_HEIGHT : rowLimit ?? PREVIEW_HEIGHT);
  const cut = short ? measured : null;
  const inside = cut !== null ? insideWords(snapshot?.data) : '';

  // Switching the view glides from the old height to the new one instead of jumping the page.
  const fromHeight = useRef<number | null>(null);
  const toggleDensity = () => {
    fromHeight.current = bodyRef.current?.getBoundingClientRect().height ?? null;
    // Mode switches reset any manual height so the new layout sizes naturally.
    save({ density: density === 'compact' ? 'detailed' : 'compact' });
  };
  /** The rest of a card that was cut: its full version, or for a full card in a row the lines under the cut. */
  const showRest = () => {
    if (preview) return toggleDensity();
    fromHeight.current = bodyRef.current?.getBoundingClientRect().height ?? null;
    setWhole(true);
  };
  useLayoutEffect(() => {
    const el = bodyRef.current;
    const from = fromHeight.current;
    if (short && cut === null && from !== null) {
      // The preview has not been measured yet: it comes back here with its cut before anything is painted.
      const forget = requestAnimationFrame(() => {
        fromHeight.current = null;
      });
      return () => cancelAnimationFrame(forget);
    }
    fromHeight.current = null;
    if (!el || from === null || prefersReducedMotion() || typeof el.animate !== 'function') return;
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 2) return;
    const timing = { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };
    el.style.overflow = 'hidden';
    const anim = el.animate([{ height: `${from}px` }, { height: `${to}px` }], timing);
    const done = () => {
      el.style.overflow = '';
    };
    anim.onfinish = done;
    anim.oncancel = done;
    fitRef.current?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }, [density, short, cut]);

  const onHandleDown = (e: React.PointerEvent) => {
    const el = bodyRef.current;
    if (!el) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const startH = height ?? el.getBoundingClientRect().height;
    drag.current = { startY: e.clientY, startH, last: startH };
    setDragHeight(startH);
  };
  const onHandleMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current.last = clampHeight(drag.current.startH + (e.clientY - drag.current.startY));
    setDragHeight(drag.current.last);
  };
  const onHandleUp = () => {
    if (!drag.current) return;
    const { startH, last } = drag.current;
    drag.current = null;
    setDragHeight(null);
    if (last !== startH) save({ ...prefs, density, height: Math.round(last) });
  };
  const resetHeight = useCallback(() => {
    setPrefs((p) => {
      const next = { density: p.density };
      writeWidgetPrefs(prefKey, next);
      return next;
    });
  }, [prefKey]);
  const onHandleKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? KEY_STEP : e.key === 'ArrowUp' ? -KEY_STEP : 0;
    if (step) {
      const from = height ?? bodyRef.current?.getBoundingClientRect().height;
      if (!from) return;
      e.preventDefault();
      save({ ...prefs, density, height: Math.round(clampHeight(from + step)) });
    } else if (e.key === 'Home') {
      e.preventDefault();
      resetHeight();
    }
  };

  // Esc puts the card back while it is being dragged.
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      drag.current = null;
      setDragHeight(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dragging]);

  const shownHeight = density === 'detailed' ? dragHeight ?? height : null;

  const refreshedAt = timeOf(live.asOf);
  const status = live.refreshing ? (
    <span className="ds-shimmer-text">Updating</span>
  ) : pinned ? (
    <span className={cn('inline-flex min-w-0 items-center gap-1 text-[var(--ds-ink)]', FADE_IN)}>
      {pinned.ok ? <Check aria-hidden="true" className="size-3.5 shrink-0" /> : <AlertTriangle aria-hidden="true" className={cn('size-3.5 shrink-0', STATUS_INK.attention)} />}
      <span className={pinned.ok ? 'truncate' : undefined}>{pinned.text}</span>
    </span>
  ) : live.error ? (
    <span className={cn('min-w-0 truncate', STATUS_INK.attention)}>{`Couldn't refresh. ${refreshedAt ? `Showing ${refreshedAt}` : 'Showing the last numbers'}`}</span>
  ) : refreshedAt ? (
    <span className="truncate">Updated {refreshedAt}</span>
  ) : null;
  const retry = live.error && !live.refreshing && (
    <Button size="sm" variant="ghost" className="h-6 shrink-0 px-2 text-xs" onClick={() => void (live.retry ?? live.refresh)()}>
      Try again
    </Button>
  );
  const densityLabel = density === 'compact' ? 'Show details' : 'Show less';
  const DensityIcon = density === 'compact' ? UnfoldVertical : FoldVertical;

  const toggle = useRef(toggleDensity);
  toggle.current = toggleDensity;
  const canShowAll = density === 'compact' && !forcedDensity;
  const canShowRest = canShowAll || bounded;
  const frame = useMemo<CardFrame>(
    () => ({ framed: true, inAnswer: !forcedDensity && !slot, edged: short, showAll: canShowAll ? () => toggle.current() : undefined, expand: forcedDensity ? undefined : () => setExpanded(true) }),
    [forcedDensity, slot, short, canShowAll]
  );
  const expandedFrame = useMemo<CardFrame>(() => ({ ...EXPANDED, close: () => setExpanded(false) }), []);

  return (
    <WidgetViewProvider>
      <section
        aria-label={name}
        data-widget-frame=""
        className={cn('group/widget relative isolate min-w-0', enters && FADE_IN)}
      >
        <div
          ref={bodyRef}
          data-widget-content=""
          data-widget-preview={short || undefined}
          className={cn('relative', Z.stage, short && WIDGET_EDGE, shownHeight !== null && 'overflow-hidden', dragging && 'select-none')}
          style={shownHeight !== null ? { height: shownHeight, overflowY: 'auto' } : undefined}
        >
          <div
            className={cut === null ? 'contents' : 'overflow-hidden'}
            style={cut === null ? undefined : { height: cut }}
            onFocus={(e) => {
              // The keyboard went past the cut: show the card rather than something that cannot be seen.
              if (cut === null || !canShowRest || e.target.getBoundingClientRect().top < e.currentTarget.getBoundingClientRect().bottom) return;
              e.currentTarget.scrollTop = 0;
              showRest();
            }}
          >
            <div ref={fitRef} className="widget-fit">
              <CardFrameProvider value={frame}>
                <DensityProvider value={density}>{children}</DensityProvider>
              </CardFrameProvider>
            </div>
          </div>
          {cut !== null && (canShowRest ? (
            <button
              type="button"
              onClick={showRest}
              className={cn('mt-2 flex w-full items-center gap-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2 text-left can-hover:hover:text-[var(--ds-ink)] coarse:min-h-11', WIDGET_LABEL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
            >
              <span className="min-w-0 flex-1 truncate">{inside}</span>
              <span className="shrink-0 font-medium text-[var(--ds-ink)]">Show all</span>
              <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
            </button>
          ) : (
            <p className={cn('m-0 mt-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2', WIDGET_LABEL)}>{inside || 'More inside'}</p>
          ))}
        </div>

        {/* The gap under the card: how fresh it is, the handle, the controls. Always the same height. */}
        {(!forcedDensity || status) && (
          <div data-widget-footer="" className={cn('relative flex items-center gap-1', WIDGET_CAPTION, coarse && !forcedDensity ? 'h-8' : 'h-6')}>
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {status}
              {retry}
            </div>
            <p className="sr-only" aria-live="polite">
              {pinned ? `${pinned.text}.` : live.error && !live.refreshing ? `Couldn't refresh ${name}.` : ''}
            </p>
            {!coarse && !forcedDensity && density === 'detailed' && !live.error && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label={`Resize ${name}`}
                aria-valuemin={MIN_HEIGHT}
                aria-valuemax={MAX_HEIGHT}
                aria-valuenow={shownHeight !== null ? Math.round(shownHeight) : undefined}
                aria-valuetext={shownHeight !== null ? undefined : 'Automatic height'}
                tabIndex={0}
                title="Drag to resize. Double click to reset."
                onPointerDown={onHandleDown}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
                onDoubleClick={resetHeight}
                onKeyDown={onHandleKey}
                className={cn(
                  'absolute left-1/2 flex h-5 w-16 -translate-x-1/2 cursor-ns-resize touch-none items-center justify-center rounded-[var(--ds-radius-sm)] opacity-0 group-hover/widget:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ds-focus)]',
                  TRANSITION,
                  dragging && 'opacity-100'
                )}
              >
                <span aria-hidden="true" className={cn('h-1 w-9 rounded-full', dragging ? 'bg-[var(--ds-muted)]' : 'bg-[var(--ds-faint)]')} />
              </div>
            )}
            <div className="flex shrink-0 justify-end">
              {!coarse && !forcedDensity && (
                <div
                  role="group"
                  aria-label={`${name} controls`}
                  data-widget-toolbar=""
                  className={cn(
                    // No width at rest, so the words have the line; still there for the Tab key.
                    '-mr-1 flex w-0 items-center overflow-hidden text-[var(--ds-muted)] opacity-0 transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
                    'group-hover/widget:w-auto group-hover/widget:overflow-visible group-hover/widget:opacity-100 group-has-[:focus-visible]/widget:w-auto group-has-[:focus-visible]/widget:overflow-visible group-has-[:focus-visible]/widget:opacity-100',
                    (pinOpen || live.refreshing) && 'w-auto overflow-visible opacity-100'
                  )}
                >
                  {live.canRefresh && (
                    <IconButton label="Refresh" size="sm" className="size-6" disabled={live.refreshing} onClick={() => void live.refresh()}>
                      <RefreshCw className={cn('size-3.5', live.refreshing && 'motion-safe:animate-spin')} />
                    </IconButton>
                  )}
                  {canPin && (
                    <Menu open={pinOpen} onOpenChange={setPinOpen}>
                      <MenuTrigger asChild>
                        <IconButton label={origin || isTrip ? 'Add to dashboard' : 'Add a copy to dashboard'} size="sm" className="size-6">
                          {pinned?.ok ? <Check className="size-3.5" /> : <LayoutDashboard className="size-3.5" />}
                        </IconButton>
                      </MenuTrigger>
                      <MenuContent align="end" className="w-52">
                        <BoardChoices onPick={pinTo} fresh={isTrip ? 'Its own board' : undefined} />
                      </MenuContent>
                    </Menu>
                  )}
                  <IconButton label="Expand" size="sm" className="size-6" onClick={() => setExpanded(true)}>
                    <Expand className="size-3.5" />
                  </IconButton>
                  <IconButton label={densityLabel} size="sm" className="size-6" onClick={toggleDensity}>
                    <DensityIcon className="size-3.5" />
                  </IconButton>
                </div>
              )}
              {coarse && !forcedDensity && (
                <Menu
                  open={menuOpen}
                  onOpenChange={(open) => {
                    setMenuOpen(open);
                    if (open) setMenuPage('main');
                  }}
                >
                  <MenuTrigger asChild>
                    <IconButton label={`More for ${name}`} title={null} className="-my-1.5 -mr-2 text-[var(--ds-muted)]">
                      <MoreHorizontal className="size-5" />
                    </IconButton>
                  </MenuTrigger>
                  <MenuContent align="end" className="w-60">
                    {menuPage === 'main' ? (
                      <>
                        <MenuItem onSelect={() => setExpanded(true)}>
                          <Expand aria-hidden="true" />
                          Expand
                        </MenuItem>
                        {live.canRefresh && (
                          <MenuItem disabled={live.refreshing} onSelect={() => void live.refresh()}>
                            <RefreshCw aria-hidden="true" />
                            Refresh
                          </MenuItem>
                        )}
                        <MenuItem onSelect={toggleDensity}>
                          <DensityIcon aria-hidden="true" />
                          {densityLabel}
                        </MenuItem>
                        {height !== null && density === 'detailed' && (
                          <MenuItem onSelect={resetHeight}>
                            <RotateCcw aria-hidden="true" />
                            Reset size
                          </MenuItem>
                        )}
                        {canPin && (
                          <>
                            <MenuSeparator />
                            <MenuItem
                              onSelect={(e) => {
                                e.preventDefault();
                                setMenuPage('boards');
                              }}
                            >
                              <LayoutDashboard aria-hidden="true" />
                              Add to dashboard
                            </MenuItem>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <MenuItem
                          onSelect={(e) => {
                            e.preventDefault();
                            setMenuPage('main');
                          }}
                        >
                          <ArrowLeft aria-hidden="true" />
                          Back
                        </MenuItem>
                        <MenuSeparator />
                        <BoardChoices onPick={pinTo} fresh={isTrip ? 'Its own board' : undefined} />
                      </>
                    )}
                  </MenuContent>
                </Menu>
              )}
            </div>
          </div>
        )}

        {expanded && (
          <ExpandLightbox title={name} onClose={() => setExpanded(false)}>
            <CardFrameProvider value={expandedFrame}>
              <DensityProvider value="detailed">{children}</DensityProvider>
            </CardFrameProvider>
          </ExpandLightbox>
        )}
      </section>
    </WidgetViewProvider>
  );
};
