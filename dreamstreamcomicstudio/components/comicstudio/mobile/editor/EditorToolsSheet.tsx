// The page editor's tools, presented per form factor (mobile.md §4.3 "Page editor tools", §5.6):
//
//   sheet    phones and tablet portrait: a NON-modal bottom sheet inside the editor (no scrim; the page
//            stays live above it) with three detents — peek (Edit with AI + Apply), half (page actions,
//            versions, quality check), full (the script). Drag the header, or use the grabber button to
//            step through the detents. The editor shrinks the stage to the resting height, so the sheet
//            never covers the page; only a live drag overlays it. Tablets (`collapsible`) never lose it: put away,
//            it collapses to its 44 px handle ("Page tools"), and the page takes the height back (fx-editor).
//   side     landscape phones: a 320 px side sheet beside the stage, collapsible to a 44 px tab.
//   aside    tablet landscape / desktop: today's 360–400 px aside.
//   segment  foldables: the tools fill the second screen.
//
// It is rendered INSIDE the editor dialog (not portalled), so the dialog's focus trap and aria-modal
// keep working for keyboard and screen-reader users. The tools themselves are always one
// `aside[aria-label="Page tools"]` landmark.

import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, PanelRightOpen, X } from 'lucide-react';
import { TOOLS_HANDLE_CSS, TOOLS_HANDLE_PX, cycleToolsDetent, nextToolsDetent, toolsSheetHeights, type ToolsDetent } from './editorModel';

import { FOCUS_RING } from '../../../chat/studioDesign';
import { cn } from '../../../../lib/utils';
const FOCUS = FOCUS_RING;

export interface EditorToolsSheetProps {
  presentation: 'sheet' | 'side' | 'aside' | 'segment';
  /** Sheet / side: shown (phones may close the sheet; landscape collapses the side sheet to a tab). */
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Sheet: resting detent. */
  detent: ToolsDetent;
  onDetentChange(detent: ToolsDetent): void;
  /** Sheet: the editor body's height (px) the detents are measured against. */
  avail: number;
  /** Sheet: a drag below peek (or Close) closes it (phones: the toolbar reopens it). */
  dismissible?: boolean;
  /**
   * Sheet on tablets (no toolbar to reopen it): put away (`open` false, a drag below peek, or "Collapse page tools"), it
   * collapses to its 44 px handle instead of closing; the handle (or a drag up from it) opens it again.
   */
  collapsible?: boolean;
  /** Side / aside width (px). */
  width?: number;
  /** Stacked foldable segment (tools below the hinge): no left border. */
  stacked?: boolean;
  /** Extra content above the scroller (e.g. the mode row in a tabletop foldable). */
  header?: React.ReactNode;
  /** Sheet at the very bottom of the screen (no toolbar under it): pad the home-indicator inset. */
  padBottom?: boolean;
  children: React.ReactNode;
}

const DETENT_LABEL: Record<ToolsDetent, string> = { peek: 'Edit with AI', half: 'Actions and versions', full: 'Everything, with the script' };
const DRAG_SLOP = 6;

// Hidden (collapsed under the tablet handle) it is also `inert`: none of its fields or buttons can take focus, so the
// editor's focus trap wraps at the handle instead of at a control nobody can see.
const ToolsAside: React.FC<{ className?: string; style?: React.CSSProperties; hidden?: boolean; children: React.ReactNode }> = ({ className, style, hidden, children }) => (
  <aside aria-label="Page tools" hidden={hidden} inert={hidden || undefined} className={cn('min-h-0 min-w-0 space-y-5 overflow-y-auto overscroll-contain bg-[var(--ds-surface)]', className)} style={style} data-testid="page-tools">
    {children}
  </aside>
);

export const EditorToolsSheet: React.FC<EditorToolsSheetProps> = ({
  presentation,
  open,
  onOpenChange,
  detent,
  onDetentChange,
  avail,
  dismissible = false,
  collapsible = false,
  width,
  stacked,
  header,
  padBottom,
  children
}) => {
  const [dragH, setDragH] = useState<number | null>(null);
  const drag = useRef<{ y: number; h: number; id: number; active: boolean; samples: { y: number; t: number }[] } | null>(null);
  const suppressClick = useRef(false);

  if (presentation === 'aside' || presentation === 'segment') {
    return (
      <div
        className={cn('flex min-h-0 min-w-0 flex-col bg-[var(--ds-surface)]', presentation === 'aside' ? 'shrink-0 border-l border-[var(--ds-hairline)]' : stacked ? 'flex-1' : 'h-full flex-1', stacked && 'border-t border-[var(--ds-hairline)]')}
        style={presentation === 'aside' && width ? { width } : undefined}
        data-tools="aside"
      >
        {header}
        <ToolsAside className="flex-1 p-4">{children}</ToolsAside>
      </div>
    );
  }

  if (presentation === 'side') {
    if (!open) {
      return (
        <button
          type="button"
          aria-label="Show page tools"
          aria-expanded={false}
          onClick={() => onOpenChange(true)}
          data-tools="side-tab"
          className={cn('press flex h-full w-11 shrink-0 flex-col items-center justify-center gap-2 border-l border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] text-[var(--ds-muted)] hover:text-[var(--ds-ink)]', FOCUS)}
          style={{ boxSizing: 'content-box', paddingRight: 'var(--sa-right, 0px)' }}
        >
          <PanelRightOpen className="h-4 w-4" aria-hidden />
          <span className="text-[11px] font-semibold [writing-mode:vertical-rl]">Tools</span>
        </button>
      );
    }
    return (
      <div
        className="flex h-full min-h-0 shrink-0 flex-col border-l border-[var(--ds-hairline)] bg-[var(--ds-surface)]"
        style={{ width: width ?? 320, boxSizing: 'content-box', paddingRight: 'var(--sa-right, 0px)' }}
        data-tools="side"
      >
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--ds-hairline)] pl-3 pr-1">
          <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--ds-ink)]">Page tools</h3>
          <button
            type="button"
            aria-label="Hide page tools"
            aria-expanded
            onClick={() => onOpenChange(false)}
            className={cn('grid h-11 w-11 place-items-center rounded-xl text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', FOCUS)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <ToolsAside className="flex-1 p-3">{children}</ToolsAside>
      </div>
    );
  }

  // ── Bottom sheet ──
  if (!open && !collapsible) return null;
  const heights = toolsSheetHeights(avail);
  const resting = open ? heights[detent] : TOOLS_HANDLE_PX;
  const height = dragH ?? resting;
  // Collapsed to its handle (tablets). A drag up from the handle grows the same element (its pointer capture holds);
  // the tools appear once it lands on a detent.
  const collapsed = !open;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { y: e.clientY, h: resting, id: e.pointerId, active: false, samples: [{ y: e.clientY, t: performance.now() }] };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.y;
    if (!d.active && Math.abs(dy) < DRAG_SLOP) return;
    if (!d.active) {
      d.active = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } catch {
        /* jsdom / released pointer */
      }
    }
    const now = performance.now();
    d.samples.push({ y: e.clientY, t: now });
    while (d.samples.length > 2 && now - d.samples[0].t > 100) d.samples.shift();
    setDragH(Math.max(0, Math.min(heights.full, d.h - dy)));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      setDragH(null);
      return;
    }
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 0);
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const velocity = ((last.y - first.y) / Math.max(1, last.t - first.t)) * 1000;
    const h = Math.max(0, d.h - (e.clientY - d.y));
    setDragH(null);
    const next = nextToolsDetent(h, velocity, avail, dismissible || collapsible);
    if (next === null) {
      if (open) onOpenChange(false);
    } else onDetentChange(next);
  };
  const onPointerCancel = () => {
    drag.current = null;
    setDragH(null);
  };

  // The root clips but must NEVER scroll: its header (grabber, title, Close) sits at its top and only the
  // tools aside scrolls. `overflow: clip` makes it no scroll container at all, so a scrollIntoView() or
  // focus() deep in the tools can't scroll it the way it can an `overflow: hidden` box (gate:
  // editor-tools-sheet-header-scrolled-away). Tailwind emits .overflow-clip after .overflow-hidden, so
  // `hidden` is only the fallback where `clip` is unsupported (Safari < 16); there, onScroll undoes any
  // programmatic scroll that reaches the root. Both overflow classes are joined after cn, which would keep only the
  // last of two conflicting utilities and drop the fallback.
  const dragZone = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } as const;
  const sheetClass = cn(
    'absolute inset-x-0 bottom-0 z-[6] mx-auto flex w-full max-w-[720px] flex-col rounded-t-[var(--sheet-radius,20px)] border border-b-0 border-[var(--ds-hairline)] bg-[var(--ds-surface)] shadow-[0_-8px_30px_rgba(0,0,0,0.14)]',
    dragH === null && 'transition-[height] duration-[var(--ds-motion-slow)] ease-out motion-reduce:transition-none'
  );

  // One tree, open or collapsed (tablets): the tools stay mounted (hidden) under the handle, so collapsing for a selected
  // balloon and coming back costs no remount and keeps their scroll; a drag up from the handle grows the same element.
  return (
    <div
      role="region"
      aria-label="Page tools sheet"
      data-tools="sheet"
      data-detent={collapsed ? 'handle' : detent}
      className={`${sheetClass} overflow-hidden overflow-clip`}
      style={
        collapsed
          ? {
              // The handle row stands on the home-indicator inset at rest and all through a drag up from it, so the
              // sheet's top moves with the finger from the first pixel (never drops by the inset when the drag starts).
              height: dragH === null ? TOOLS_HANDLE_CSS : `calc(${Math.max(TOOLS_HANDLE_PX, dragH)}px + var(--sa-bottom-eff, 0px))`,
              paddingBottom: 'var(--sa-bottom-eff, 0px)'
            }
          : { height }
      }
      onScroll={(e) => {
        // Only the root's own scroll (React's onScroll doesn't bubble; the aside scrolls freely).
        const root = e.currentTarget;
        if (e.target !== root) return;
        if (root.scrollTop || root.scrollLeft) {
          root.scrollTop = 0;
          root.scrollLeft = 0;
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !collapsed && detent !== 'peek') {
          e.stopPropagation();
          onDetentChange('peek');
        }
      }}
    >
      {collapsed ? (
        // The handle: one 44 px row standing on the home-indicator inset. A tap opens the tools at peek; a drag lifts them.
        <div className="relative flex h-11 shrink-0 touch-none select-none" {...dragZone} data-sheet-header>
          <button
            type="button"
            aria-label="Show page tools"
            aria-expanded={false}
            onClick={() => {
              if (suppressClick.current) return;
              onOpenChange(true);
            }}
            className={cn('flex h-11 min-w-0 flex-1 items-center gap-2 pl-4 pr-3 text-left text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', FOCUS)}
          >
            <span aria-hidden className="absolute left-1/2 top-1.5 block h-1 w-9 -translate-x-1/2 rounded-full bg-[var(--ds-hairline)]" />
            <span className="min-w-0 flex-1 truncate pt-1 text-[13px] font-semibold">Page tools</span>
            <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-[var(--ds-muted)]" aria-hidden />
          </button>
        </div>
      ) : (
        <div className="relative flex h-11 shrink-0 touch-none select-none items-center gap-2 pl-4 pr-1" {...dragZone} data-sheet-header>
          <button
            type="button"
            aria-label={`Resize page tools (now: ${DETENT_LABEL[detent]})`}
            onClick={() => {
              if (suppressClick.current) return;
              onDetentChange(cycleToolsDetent(detent));
            }}
            className={cn('absolute left-1/2 top-0 flex h-6 w-20 -translate-x-1/2 cursor-grab items-start justify-center pt-1.5', FOCUS)}
            data-hit-exempt="grabber: the whole 44 px header is its drag zone"
          >
            <span aria-hidden className="block h-1 w-9 rounded-full bg-[var(--ds-hairline)]" />
          </button>
          <h3 className="min-w-0 flex-1 truncate pt-1 text-[13px] font-semibold text-[var(--ds-ink)]">Page tools</h3>
          {collapsible && (
            <button
              type="button"
              aria-label="Collapse page tools"
              aria-expanded
              onClick={() => onOpenChange(false)}
              // Exactly the header's 44 px (no top margin): it never reaches over the tools scrolling under the header.
              className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', FOCUS)}
            >
              <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          )}
          {dismissible && (
            <button
              type="button"
              aria-label="Close page tools"
              onClick={() => onOpenChange(false)}
              className={cn('mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', FOCUS)}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      )}
      {!collapsed && header}
      <ToolsAside hidden={collapsed} className="flex-1 px-4 pb-4 pt-1" style={padBottom ? { paddingBottom: 'calc(var(--sa-bottom-eff, 0px) + 16px)' } : undefined}>
        {children}
      </ToolsAside>
    </div>
  );
};

export default EditorToolsSheet;
