import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, Expand, LayoutDashboard, Maximize2, Minimize2, MoreHorizontal, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../../ds/Menu';
import { FOCUS_RING, OVERLAY, STATUS_INK, TRANSITION, Z } from '../studioDesign';
import { DensityProvider, useLiveData, type WidgetDensity } from './kit';
import { ExpandLightbox } from './kit/ExpandLightbox';
import { prefersReducedMotion } from './kit/Chart';
import { useCoarsePointer } from './kit/useCoarsePointer';
import { WidgetViewProvider } from './kit/viewState';
import { readWidgetPrefs, widgetInstanceKey, widgetTitle, writeWidgetPrefs } from './kit/widgetPrefs';
import { PINNED_TILE, createDashboard, getDashboard, listDashboards } from '../../../services/customDashboards';
import { commitOps, type CommitResult } from '../../../services/board/commit';

// The chrome around every card. The card owns its whole surface: nothing here is ever drawn over its content.
//
//  - With a mouse, a small raised bar sits on the card's top edge, above the header, while the pointer or the keyboard
//    is on the card. The frame keeps a strip of its own above the card for it.
//  - With a finger there are no floating buttons. A row under the card holds how fresh it is and one More button.
//
// Two versions per card: `compact` (a glance) and `detailed`. Cards with a compact layout of their own read the mode
// with useDensity(); the others are clamped to a short faded preview. The model can pick the first mode with
// `density: 'compact'` in the data; after that the person's choice for this card wins.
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

/** Height (px) of the clamped preview for cards without a bespoke compact layout. */
const CLAMP_HEIGHT = 210;
const MIN_HEIGHT = 140;
const MAX_HEIGHT = 1400;
const KEY_STEP = 24;
const clampHeight = (h: number): number => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h));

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
const BoardChoices: React.FC<{ onPick: (dashId: string | null, name: string) => void }> = ({ onPick }) => (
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
      New dashboard
    </MenuItem>
  </>
);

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
  const drag = useRef<{ startY: number; startH: number; last: number } | null>(null);
  const dragging = dragHeight !== null;
  const canPin = !forcedDensity && !!(origin || snapshot);

  useEffect(() => {
    if (!pinned) return;
    const timer = window.setTimeout(() => setPinned(null), pinned.ok ? 2600 : 6000);
    return () => window.clearTimeout(timer);
  }, [pinned]);

  const pinTo = (dashId: string | null, boardName: string) => {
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

  // Switching the view glides from the old height to the new one instead of jumping the page.
  const fromHeight = useRef<number | null>(null);
  const toggleDensity = () => {
    fromHeight.current = bodyRef.current?.getBoundingClientRect().height ?? null;
    // Mode switches reset any manual height so the new layout sizes naturally.
    save({ density: density === 'compact' ? 'detailed' : 'compact' });
  };
  useLayoutEffect(() => {
    const el = bodyRef.current;
    const from = fromHeight.current;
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
    el.firstElementChild?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }, [density]);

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

  // Compact fallback for cards without their own compact layout: clamp + fade.
  const clamped = density === 'compact' && !densityAware;
  const shownHeight = density === 'detailed' ? dragHeight ?? height : null;

  const refreshedAt = timeOf(live.asOf);
  const status = live.refreshing ? (
    <span className="ds-shimmer-text">Updating</span>
  ) : pinned ? (
    <span className="ds-fade-in inline-flex min-w-0 items-center gap-1 text-[var(--ds-ink)]">
      {pinned.ok ? <Check aria-hidden="true" className="size-3 shrink-0" /> : <AlertTriangle aria-hidden="true" className={cn('size-3 shrink-0', STATUS_INK.attention)} />}
      <span className={pinned.ok ? 'truncate' : undefined}>{pinned.text}</span>
    </span>
  ) : live.error ? (
    <span className={cn('min-w-0 truncate', STATUS_INK.attention)}>{`Couldn't refresh. ${refreshedAt ? `Showing ${refreshedAt}` : 'Showing the last numbers'}`}</span>
  ) : refreshedAt ? (
    <span className="tabular-nums">Updated {refreshedAt}</span>
  ) : null;
  const retry = live.error && !live.refreshing && (
    <Button size="sm" variant="ghost" className="shrink-0 px-2 text-[11px]" onClick={() => void (live.retry ?? live.refresh)()}>
      Try again
    </Button>
  );
  const densityLabel = density === 'compact' ? 'Show details' : 'Show less';
  const DensityIcon = density === 'compact' ? Maximize2 : Minimize2;

  return (
    <WidgetViewProvider>
      <section
        aria-label={name}
        data-widget-frame=""
        className={cn('group/widget relative isolate', !coarse && !forcedDensity && 'pt-3')}
      >
        <div
          ref={bodyRef}
          data-widget-content=""
          className={cn('relative', Z.stage, (clamped || shownHeight !== null) && 'overflow-hidden', dragging && 'select-none')}
          style={clamped ? { maxHeight: CLAMP_HEIGHT } : shownHeight !== null ? { height: shownHeight, overflowY: 'auto' } : undefined}
        >
          <DensityProvider value={density}>{children}</DensityProvider>
          {clamped && (
            <button
              type="button"
              onClick={toggleDensity}
              className={`absolute inset-x-0 bottom-0 flex h-16 items-end justify-center bg-gradient-to-t from-[var(--ds-canvas)] via-[var(--ds-canvas)] to-transparent pb-1.5 text-[11px] font-semibold text-[var(--ds-muted)] transition-colors hover:text-[var(--ds-ink)] ${FOCUS_RING}`}
            >
              Show more
            </button>
          )}
        </div>

        {/* A mouse or a keyboard: the bar on the card's top edge, clear of the header under it. */}
        {!forcedDensity && !coarse && (
          <div
            role="group"
            aria-label={`${name} controls`}
            data-widget-toolbar=""
            className={cn(
              'absolute right-3 top-0.5 flex items-center p-px opacity-0 group-hover/widget:opacity-100 group-has-[:focus-visible]/widget:opacity-100',
              Z.stage,
              OVERLAY,
              TRANSITION,
              'rounded-[var(--ds-radius-control)]',
              (pinOpen || live.refreshing) && 'opacity-100'
            )}
          >
            <IconButton label="Expand" size="sm" className="size-6" onClick={() => setExpanded(true)}>
              <Expand className="size-3" />
            </IconButton>
            {canPin && (
              <Menu open={pinOpen} onOpenChange={setPinOpen}>
                <MenuTrigger asChild>
                  <IconButton label={origin ? 'Add to dashboard' : 'Add a copy to dashboard'} size="sm" className="size-6">
                    {pinned?.ok ? <Check className="size-3" /> : <LayoutDashboard className="size-3" />}
                  </IconButton>
                </MenuTrigger>
                <MenuContent align="end" className="w-52">
                  <BoardChoices onPick={pinTo} />
                </MenuContent>
              </Menu>
            )}
            {live.canRefresh && (
              <IconButton label="Refresh" size="sm" className="size-6" disabled={live.refreshing} onClick={() => void live.refresh()}>
                <RefreshCw className={cn('size-3', live.refreshing && 'motion-safe:animate-spin')} />
              </IconButton>
            )}
            <IconButton label={densityLabel} size="sm" className="size-6" onClick={toggleDensity}>
              <DensityIcon className="size-3" />
            </IconButton>
          </div>
        )}

        {/* Under the card: how fresh it is, the handle (a mouse or a keyboard) and the one button (a finger). */}
        {(!forcedDensity || status) && (
          <div data-widget-footer="" className={cn('-mt-1 flex items-center gap-1 px-1 text-[11px] leading-5 text-[var(--ds-muted)]', coarse && !forcedDensity ? '-mt-2 min-h-11' : 'min-h-5')}>
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {status}
              {retry}
            </div>
            <p className="sr-only" aria-live="polite">
              {pinned ? `${pinned.text}.` : live.error && !live.refreshing ? `Couldn't refresh ${name}.` : ''}
            </p>
            {!coarse && !forcedDensity && density === 'detailed' && (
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
                  'flex h-4 w-16 shrink-0 cursor-ns-resize touch-none items-center justify-center rounded-[var(--ds-radius-sm)] opacity-0 group-hover/widget:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ds-focus)]',
                  TRANSITION,
                  dragging && 'opacity-100'
                )}
              >
                <span aria-hidden="true" className={cn('h-1 w-9 rounded-full', dragging ? 'bg-[var(--ds-muted)]' : 'bg-[var(--ds-faint)]')} />
              </div>
            )}
            {/* On a phone the words get the row; with a mouse the handle sits in the middle of it. */}
            <div className={cn('flex justify-end', coarse ? 'shrink-0' : 'flex-1')}>
              {coarse && !forcedDensity && (
                <Menu
                  open={menuOpen}
                  onOpenChange={(open) => {
                    setMenuOpen(open);
                    if (open) setMenuPage('main');
                  }}
                >
                  <MenuTrigger asChild>
                    <IconButton label={`More for ${name}`} title={null} className="-mr-1 text-[var(--ds-muted)]">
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
                        <BoardChoices onPick={pinTo} />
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
            <DensityProvider value="detailed">{children}</DensityProvider>
          </ExpandLightbox>
        )}
      </section>
    </WidgetViewProvider>
  );
};
