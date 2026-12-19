// BottomSheet (mobile.md §4.2): the phone presentation of every studio sheet.
//
//  - Portalled and `position: fixed`, sitting ON the keyboard (`bottom: var(--kb)`), never taller
//    than the visible app (`--app-h` − top safe area − 12 px); content pads the bottom safe area.
//  - A 36×4 grabber in a 52 px header that is also the drag zone (title + 44 px Close).
//  - Detents (peek / half / full / content / px / fraction). A release snaps by velocity: a flick
//    (> 600 px/s) moves one detent in its direction, otherwise the nearest; dragging well below the
//    lowest detent dismisses (when dismissible).
//  - Half (dr-dock; snap.ts halfHeight): half the room, at least 280 px. With `fitHalf` (the ask sheet, the picture
//    pickers) it rests at what the sheet holds when that is shorter, measured with a ResizeObserver while the sheet is
//    open, and it only grows while open: a block that gets shorter never pulls the sheet down under the finger. Other
//    half sheets (tabbed ones whose tabs differ in height) keep a fixed half. While the on-screen keyboard is up
//    (html.kb-open) and focus is inside a half sheet, it takes the whole visible height, so typing never squeezes the
//    box. `detent` makes the detent controlled (the host knows half from full).
//  - `footer` (the ask sheet's box): a fixed foot under the scrolling content. It never covers what scrolls, carries
//    the bottom safe area, and the half detent gives the content half of the room it leaves. Only when the sheet cannot
//    hold the header and the whole foot (sideways, keyboard up) does the foot shrink and scroll inside itself.
//  - The content scroller and the sheet drag are arbitrated like iOS: the sheet only follows a
//    finger moving DOWN while the content is scrolled to the top.
//  - Modal: scrim, aria-modal, focus trap + restore, Esc, and the back gesture closes it (when dismissible).
//    Non-modal: a labelled region with no scrim (the canvas behind stays interactive).
//  - Reduced motion: detents jump (no spring); the entrance is a plain fade.
//  - Layered at z 85 (scrim) / 86 (sheet), like SideSheet and the fixed PopSheet: above the page
//    editor (70) and the full-screen reader (80), so a sheet opened from either is never hidden under it.

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { FOCUS_RING, HAIRLINE } from '../../../chat/studioDesign';
import { useSheetBehaviour } from '../../conversation/PopSheet';
import { useBackLayer } from '../backStack';
import { useFormFactor } from '../useFormFactor';
import { detentHeights, rubber, snapDetent, type SheetDetent } from './snap';


import { cn } from '../../../../lib/utils';
export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name. */
  label: string;
  /** Visible heading (optional; the label names the dialog either way). */
  title?: string;
  /** Default ['content']. */
  detents?: SheetDetent[];
  /** Index into `detents` to open at (default 0). */
  initialDetent?: number;
  /** Controlled: the detent to show (an index into `detents`); a drag or the grabber reports through onDetentChange. */
  detent?: number;
  /**
   * The half detent fits a content shorter than half the room (and grows with it while open, never shrinking). For a
   * sheet whose content does not change height under the finger: the ask sheet, a picker. Default false: half is half.
   */
  fitHalf?: boolean;
  /**
   * A fixed foot below the scrolling content (the ask sheet's box): it never scrolls, so what scrolls never passes under
   * it, and it carries the bottom safe area. With one, the half detent is half the room it leaves plus the foot.
   */
  footer?: React.ReactNode;
  /** Default true. */
  modal?: boolean;
  /** Drag-down / scrim / Esc / Back may close it (default true). */
  dismissible?: boolean;
  /** Element that opened it (focus returns there). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  onDetentChange?: (index: number) => void;
  className?: string;
  children: React.ReactNode;
}

const HEADER_PX = 52;
const DRAG_SLOP = 6;

type Pair = { detent: SheetDetent; h: number; index: number };

/** Scroll `box` (the content scroller, or a foot that had to shrink) just enough that `el` shows inside it. */
const revealIn = (box: HTMLElement, el: HTMLElement) => {
  if (typeof el.getBoundingClientRect !== 'function') return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
  else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
};

const availableHeight = (el: HTMLElement | null): number => {
  if (typeof window === 'undefined') return 600;
  if (el) {
    const mh = parseFloat(getComputedStyle(el).maxHeight);
    if (Number.isFinite(mh) && mh > 0) return mh;
  }
  const vv = window.visualViewport;
  return Math.max(200, (vv?.height || window.innerHeight || 600) - 12);
};

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  label,
  title,
  detents,
  initialDetent = 0,
  detent,
  fitHalf = false,
  footer,
  modal = true,
  dismissible = true,
  anchorRef,
  onDetentChange,
  className,
  children
}) => {
  const ff = useFormFactor();
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const list = useMemo<SheetDetent[]>(() => (detents && detents.length ? detents : ['content']), [detents]);
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialDetent), list.length - 1));
  const [dragH, setDragH] = useState<number | null>(null);
  const [avail, setAvail] = useState(600);
  const drag = useRef<{ y: number; h: number; samples: { y: number; t: number }[]; active: boolean; pointerId?: number } | null>(null);
  const suppressClick = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) setIndex(Math.min(Math.max(0, initialDetent), list.length - 1));
  }, [open, initialDetent, list.length]);
  // Controlled: the host's detent wins whenever it changes (and on open).
  useEffect(() => {
    if (open && typeof detent === 'number' && Number.isFinite(detent)) setIndex(Math.min(Math.max(0, Math.round(detent)), list.length - 1));
  }, [open, detent, list.length]);

  const close = useCallback(() => {
    if (dismissible) onClose();
  }, [dismissible, onClose]);

  useSheetBehaviour(open, close, sheetRef, anchorRef, { closeOnOutside: false, trapFocus: modal, autoFocus: modal });
  // Back is a dismiss like Esc: a sheet that cannot be dismissed stays (the iOS app's Studio Back answers busy).
  useBackLayer(open && modal, close, `sheet:${label}`);

  // Available height follows the visible viewport (keyboard, rotation).
  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const measure = () => setAvail(availableHeight(sheetRef.current));
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [open]);

  const contentHeight = (): number => {
    const scroller = scrollerRef.current;
    const header = sheetRef.current?.querySelector<HTMLElement>('[data-sheet-header]');
    return (header?.offsetHeight || HEADER_PX) + (scroller?.scrollHeight || 0);
  };

  /**
   * What a half sheet holds at its natural height: the header, the span of the content's own blocks and the scroller's
   * padding (the safe area at its foot). Read from the blocks, not the scroller's scrollHeight, which is never less than
   * the scroller itself (a half sheet would otherwise never fit a short content). 0 where nothing is laid out: the half
   * detent is then simply half the room.
   */
  const naturalHeight = (): number => {
    const scroller = scrollerRef.current;
    const header = sheetRef.current?.querySelector<HTMLElement>('[data-sheet-header]');
    let inner = 0;
    if (scroller) {
      const blocks = Array.from(scroller.children) as HTMLElement[];
      if (blocks.length) {
        const span = blocks[blocks.length - 1].getBoundingClientRect().bottom - blocks[0].getBoundingClientRect().top;
        inner = span > 0 ? span : blocks.reduce((sum, b) => sum + (b.offsetHeight || 0), 0);
      }
      if (inner > 0 && typeof window !== 'undefined') {
        try {
          const cs = getComputedStyle(scroller);
          inner += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        } catch {
          /* no layout */
        }
      }
    }
    return inner > 0 ? (header?.offsetHeight || HEADER_PX) + inner + (footerRef.current?.scrollHeight || 0) : 0;
  };

  // The fixed foot's height (the half detent leaves the content half of the rest), kept current while open.
  const hasFooter = footer !== undefined && footer !== null && footer !== false;
  const [footH, setFootH] = useState(0);
  useLayoutEffect(() => {
    const foot = footerRef.current;
    if (!open || !hasFooter || !foot) return;
    // Its whole height (scrollHeight), even while it has shrunk to fit a sheet with no room; a field focused in a foot
    // that just shrank (the keyboard came up) stays in view inside it.
    const measure = () => {
      setFootH(foot.scrollHeight || 0);
      const active = typeof document === 'undefined' ? null : document.activeElement;
      if (active instanceof HTMLElement && foot.contains(active) && foot.scrollHeight > foot.clientHeight + 1) revealIn(foot, active);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(foot);
    return () => {
      ro.disconnect();
      setFootH(0);
    };
  }, [open, hasFooter]);

  // fitHalf: a half detent fits a content shorter than half the room: the tallest natural height it has had since it
  // opened (it grows with what it holds and never shrinks under the finger; it starts afresh on each open).
  const fitsHalf = fitHalf && list.includes('half');
  const [fitH, setFitH] = useState(0);
  useLayoutEffect(() => {
    if (!open || !fitsHalf || typeof ResizeObserver === 'undefined') return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let tallest = 0;
    const ro = new ResizeObserver(() => measure());
    // Blocks that mount later are watched too (observing one already watched is a no-op).
    const measure = () => {
      Array.from(scroller.children).forEach((child) => ro.observe(child));
      tallest = Math.max(tallest, naturalHeight());
      setFitH(tallest);
    };
    ro.observe(scroller);
    if (footerRef.current) ro.observe(footerRef.current);
    measure();
    return () => {
      ro.disconnect();
      setFitH(0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fitsHalf]);

  /** Detents as px, sorted, de-duplicated (a 'content' detent wins a tie: it stays auto-sized). */
  const pairs = (): Pair[] => {
    const content = contentHeight();
    const natural = fitsHalf ? Math.max(fitH, naturalHeight()) : 0;
    const out: Pair[] = [];
    list.forEach((d, i) => {
      // 'content' reads the scroller's own measure, as it always has; a fitted 'half' the content's natural height (it
      // fits a short content); any other 'half' is half the room.
      const [h] = detentHeights([d], avail, d === 'half' ? natural : content, footH);
      if (!h) return;
      const same = out.find((p) => Math.abs(p.h - h) < 1);
      if (same) {
        if (d === 'content') Object.assign(same, { detent: d, index: i });
        return;
      }
      out.push({ detent: d, h, index: i });
    });
    return out.sort((a, b) => a.h - b.h);
  };

  const current = list[index];
  const restingHeight = current === 'content' ? undefined : detentHeights([current], avail, current === 'half' && fitsHalf ? fitH : 0, footH)[0];

  const go = (i: number) => {
    setIndex(i);
    onDetentChange?.(i);
  };

  const startDrag = (y: number) => {
    const h = sheetRef.current?.getBoundingClientRect().height || restingHeight || 0;
    drag.current = { y, h, samples: [{ y, t: performance.now() }], active: false };
  };

  const moveDrag = (y: number): boolean => {
    const d = drag.current;
    if (!d) return false;
    const dy = y - d.y;
    if (!d.active && Math.abs(dy) < DRAG_SLOP) return false;
    d.active = true;
    const now = performance.now();
    d.samples.push({ y, t: now });
    while (d.samples.length > 2 && now - d.samples[0].t > 100) d.samples.shift();
    setDragH(Math.max(0, rubber(d.h - dy, 0, avail)));
    return true;
  };

  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.active) {
      setDragH(null);
      return;
    }
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 0);
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = Math.max(1, last.t - first.t);
    const velocity = ((last.y - first.y) / dt) * 1000;
    const h = sheetRef.current?.getBoundingClientRect().height || d.h;
    const ps = pairs();
    const target = snapDetent(h, velocity, ps.map((p) => p.h), { dismissible });
    setDragH(null);
    if (target < 0) onCloseRef.current();
    else go(ps[target].index);
  };

  // Header / grabber: pointer events (touch-action: none on the zone).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startDrag(e.clientY);
    if (drag.current) drag.current.pointerId = e.pointerId;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.pointerId !== e.pointerId) return;
    if (moveDrag(e.clientY) && !(e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId)) {
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* jsdom / released pointer */
      }
    }
  };
  const onPointerUp = () => endDrag();

  // Content: follow a finger moving down only while the scroller is at the top (iOS behaviour).
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!open || !scroller) return;
    let startY = 0;
    let tracking = false;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      tracking = scroller.scrollTop <= 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      if (!drag.current) {
        if (y - startY > DRAG_SLOP && scroller.scrollTop <= 0) startDrag(startY);
        else {
          if (y < startY) tracking = false; // scrolling the content up: not ours
          return;
        }
      }
      if (moveDrag(y) && e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      tracking = false;
      if (drag.current) endDrag();
    };
    scroller.addEventListener('touchstart', onStart, { passive: true });
    scroller.addEventListener('touchmove', onMove, { passive: false });
    scroller.addEventListener('touchend', onEnd);
    scroller.addEventListener('touchcancel', onEnd);
    return () => {
      scroller.removeEventListener('touchstart', onStart);
      scroller.removeEventListener('touchmove', onMove);
      scroller.removeEventListener('touchend', onEnd);
      scroller.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, avail, list, dismissible]);

  // A focused field scrolls into view inside the sheet, never the document.
  const onFocusCapture = (e: React.FocusEvent) => {
    const target = e.target as HTMLElement;
    const box = [scrollerRef.current, footerRef.current].find((el) => !!el && el.contains(target));
    if (box) revealIn(box, target);
  };

  const cycle = () => {
    if (suppressClick.current || list.length < 2) return;
    go((index + 1) % list.length);
  };

  if (!open || typeof document === 'undefined') return null;

  const dragging = dragH !== null;
  const height = dragging ? dragH : restingHeight;
  const motion = ff.reducedMotion || dragging ? '' : 'transition-[height] duration-200 ease-out';

  const sheet = (
    <div
      ref={sheetRef}
      role={modal ? 'dialog' : 'region'}
      aria-modal={modal || undefined}
      aria-label={label}
      tabIndex={-1}
      data-sheet="bottom"
      data-detent={typeof current === 'number' ? String(current) : current}
      onFocusCapture={onFocusCapture}
      className={cn(
        `fixed inset-x-0 z-[86] mx-auto flex w-full max-w-[640px] flex-col overflow-hidden rounded-t-[var(--sheet-radius,20px)] ${HAIRLINE} border-b-0 bg-[var(--ds-surface-strong)] shadow-[0_-8px_40px_rgba(0,0,0,0.18)] backdrop-blur-xl focus:outline-none`,
        // Under reduced motion the sheet is simply there: no slide and no fade (the fade-in also lifts 10 px).
        !ff.reducedMotion && 'studio-reveal',
        motion,
        // Typing in a half sheet: the keyboard took the room, so the sheet takes all that is left.
        current === 'half' && '[html.kb-open_&:focus-within]:!h-[calc(var(--app-h,100dvh)-var(--sa-top,0px)-12px)]',
        className
      )}
      style={{
        bottom: 'var(--kb, 0px)',
        maxHeight: 'calc(var(--app-h, 100dvh) - var(--sa-top, 0px) - 12px)',
        ...(height !== undefined ? { height } : {}),
        paddingLeft: 'var(--sa-left, 0px)',
        paddingRight: 'var(--sa-right, 0px)'
      }}
    >
      <div
        data-sheet-header
        className="relative flex h-[52px] shrink-0 touch-none select-none items-center gap-2 pl-4 pr-1.5"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {list.length > 1 ? (
          // Several detents: the grabber is also a keyboard/screen-reader way to resize.
          <button
            type="button"
            onClick={cycle}
            aria-label="Resize sheet"
            data-hit-exempt="grabber: the whole 52 px header is its drag zone"
            className={`absolute left-1/2 top-0 flex h-5 w-16 -translate-x-1/2 cursor-grab items-start justify-center pt-1.5 ${FOCUS_RING}`}
          >
            <span aria-hidden className="block h-1 w-9 rounded-full bg-[var(--ds-hairline)]" />
          </button>
        ) : (
          // One detent: a visual affordance only (drag the header down; Close and Esc are the accessible way out).
          <span aria-hidden data-sheet-grabber className="pointer-events-none absolute left-1/2 top-0 flex h-5 w-16 -translate-x-1/2 items-start justify-center pt-1.5">
            <span className="block h-1 w-9 rounded-full bg-[var(--ds-hairline)]" />
          </span>
        )}
        {title ? (
          <h2 id={titleId} className="min-w-0 flex-1 truncate pt-1.5 text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">
            {title}
          </h2>
        ) : (
          <span className="flex-1" />
        )}
        {(dismissible || !modal) && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] transition-colors hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={hasFooter ? undefined : { paddingBottom: 'var(--sa-bottom-eff, 0px)' }}>
        {children}
      </div>
      {hasFooter && (
        // Shrinks (and scrolls inside) only when the sheet cannot hold the header and the whole foot: a phone held
        // sideways with the keyboard up, where the content above has already given all its room.
        <div ref={footerRef} data-sheet-footer className="min-h-0 shrink overflow-y-auto overscroll-contain" style={{ paddingBottom: 'var(--sa-bottom-eff, 0px)' }}>
          {footer}
        </div>
      )}
    </div>
  );

  return createPortal(
    modal ? (
      <>
        <div className="fixed inset-0 z-[85] bg-black/30 animate-fade-in motion-reduce:animate-none" aria-hidden onClick={close} data-sheet-scrim />
        {sheet}
      </>
    ) : (
      sheet
    ),
    document.body
  );
};

export default BottomSheet;
