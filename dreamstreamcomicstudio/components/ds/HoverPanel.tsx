/**
 * HoverPanel: a small panel that shows what is behind a link or a mark, right where it stands. Resting on it is enough;
 * nothing has to be opened. It is the Popover (its look, its layer, its placement) opened without a press, for what a
 * Tooltip cannot hold: text to read, a button to use.
 *
 * When it shows, one at a time in the whole app:
 * - a mouse or pen that moves onto the trigger and rests: after HOVER_PANEL_OPEN_MS, sooner when another one was just
 *   open. A trigger that scrolls in under a still pointer, and a pointer that is selecting text, open nothing;
 * - keyboard focus on the trigger, after the same wait, so tabbing past links does not flash;
 * - touch: `kind="link"` shows it on the first tap and follows the link on the second; `kind="button"` on each tap.
 * It goes when the pointer has left both the trigger and the panel (HOVER_PANEL_GRACE_MS, enough to cross the gap), on
 * Esc, on a press elsewhere, and when focus moves on. After Esc it stays away until the trigger is entered again.
 *
 * Focus stays where it was: nothing is trapped and nothing is taken. Down arrow goes from the trigger into the panel;
 * Tab past its last control goes on after the trigger, and Esc goes back to it. A keyboard press on a `button` trigger
 * goes in too. Give the words that matter `id={state.wordsId}`: they describe the trigger while the panel is open.
 *
 * It costs nothing until it opens: a closed panel is a few handlers, no element, no measuring, no listener. It follows
 * its trigger while the page scrolls, goes when the trigger scrolls out of sight, flips at the edges, and on a link that
 * wraps it opens under the line pointed at.
 *
 * Use: <HoverPanel label="Source: Example" panel={(s) => <Words id={s.wordsId} />}>
 *   {(trigger) => <a {...trigger} href={url}>Example</a>}
 * </HoverPanel>
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { Popover, PopoverAnchor, PopoverContent } from './Popover';

/** How long a pointer rests on the trigger, or focus stays on it, before the panel shows. */
export const HOVER_PANEL_OPEN_MS = 250;
/** The wait when another panel is open or has only just closed: the reader is going from one to the next. */
export const HOVER_PANEL_NEXT_MS = 90;
/** How long the panel stays after the pointer left, so the pointer can cross to it. */
export const HOVER_PANEL_GRACE_MS = 160;
/** "Only just closed". */
const JUST_CLOSED_MS = 400;
/** On a long line the panel starts this far before the pointer instead of at the start of the line. */
const LEAD_PX = 120;

export const HOVER_PANEL = 'w-[min(22rem,calc(100vw-1rem))] p-0';

export type HoverPanelOpenedBy = 'pointer' | 'keyboard' | 'press';

export interface HoverPanelState {
  openedBy: HoverPanelOpenedBy;
  /** The id for the words that describe the trigger. */
  wordsId: string;
  close(): void;
}

/** Everything the trigger element needs: spread it on one `<a>` or `<button>`. */
export interface HoverPanelTrigger {
  ref: (el: HTMLElement | null) => void;
  'data-state': 'open' | 'closed';
  'aria-describedby': string | undefined;
  'aria-haspopup'?: 'dialog';
  'aria-expanded'?: boolean;
  onPointerDown(event: React.PointerEvent): void;
  onPointerMove(event: React.PointerEvent): void;
  onPointerLeave(event: React.PointerEvent): void;
  onFocus(event: React.FocusEvent): void;
  onBlur(event: React.FocusEvent): void;
  onKeyDown(event: React.KeyboardEvent): void;
  onClick(event: React.MouseEvent): void;
}

export interface HoverPanelProps {
  /** Names the panel for a screen reader. */
  label: string;
  /** `link`: the trigger goes somewhere, so a press follows it. `button`: a press shows the panel and keeps it. */
  kind?: 'link' | 'button';
  panel: (state: HoverPanelState) => React.ReactNode;
  children: (trigger: HoverPanelTrigger) => React.ReactNode;
  className?: string;
}

/** The one panel that is open, and when the last one closed. */
let shown: { close(): void } | null = null;
let closedAt = 0;

const CONTROLS = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const controlsOf = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(CONTROLS)];

const isKeyboardFocus = (el: Element): boolean => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
};

/** Which line of the trigger the pointer is on (a link that wraps has one box for each). */
const lineAt = (el: Element, x: number, y: number): number => {
  const lines = [...el.getClientRects()];
  const at = lines.findIndex((r) => y >= r.top && y <= r.bottom && x >= r.left && x <= r.right);
  return Math.max(0, at);
};

export function HoverPanel({ label, kind = 'link', panel, children, className }: HoverPanelProps): React.ReactElement {
  const [openedBy, setOpenedBy] = useState<HoverPanelOpenedBy | null>(null);
  const wordsId = useId();
  const trigger = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<{ contextElement: Element; getBoundingClientRect(): DOMRect } | null>(null);
  const timer = useRef(0);
  const now = useRef<HoverPanelOpenedBy | null>(null);
  /** Closed with Esc, or its link was followed: nothing opens again before the trigger is entered again. */
  const quiet = useRef(false);
  const touched = useRef(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const goIn = useRef(false);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    if (!now.current) return;
    now.current = null;
    closedAt = Date.now();
    if (shown === self.current) shown = null;
    if (content.current?.contains(document.activeElement)) {
      quiet.current = true;
      trigger.current?.focus({ preventScroll: true });
    }
    setOpenedBy(null);
  }, []);
  const self = useRef({ close });

  useEffect(() => {
    const me = self.current;
    return () => {
      window.clearTimeout(timer.current);
      if (shown === me) shown = null;
    };
  }, []);

  const show = (by: HoverPanelOpenedBy) => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    const el = trigger.current;
    if (!el) return;
    if (shown !== self.current) shown?.close();
    shown = self.current;
    if (!now.current) {
      const at = by === 'keyboard' ? null : pointer.current;
      const line = at ? lineAt(el, at.x, at.y) : 0;
      const start = at ? Math.max(0, at.x - (el.getClientRects()[line]?.left ?? at.x) - LEAD_PX) : 0;
      anchor.current = {
        // The scroll containers of the link itself: the panel follows it.
        contextElement: el,
        getBoundingClientRect: () => {
          const lines = el.getClientRects();
          const box = lines[Math.min(line, lines.length - 1)] ?? el.getBoundingClientRect();
          const { left, top, width, height } = box;
          const x = left + Math.min(start, width);
          return { x, y: top, left: x, top, right: left + width, bottom: top + height, width: left + width - x, height, toJSON: () => null };
        }
      };
    }
    now.current = by;
    setOpenedBy(by);
  };

  const wait = (by: HoverPanelOpenedBy) => {
    if (now.current || timer.current || quiet.current) return;
    const next = shown !== null || Date.now() - closedAt < JUST_CLOSED_MS;
    timer.current = window.setTimeout(() => show(by), next ? HOVER_PANEL_NEXT_MS : HOVER_PANEL_OPEN_MS);
  };

  const stay = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  };

  const leave = () => {
    stay();
    // One that was opened by a press or from the keyboard stays: the pointer is not what holds it.
    if (now.current === 'pointer' && !content.current?.contains(document.activeElement)) timer.current = window.setTimeout(close, HOVER_PANEL_GRACE_MS);
  };

  const enterPanel = () => {
    const el = content.current;
    if (el) (controlsOf(el)[0] ?? el).focus();
  };

  const setTrigger = useCallback((el: HTMLElement | null) => {
    trigger.current = el;
  }, []);
  const open = openedBy !== null;
  useEffect(() => {
    const el = trigger.current;
    if (!open || !el || typeof IntersectionObserver !== 'function') return;
    let seen = false;
    const watch = new IntersectionObserver((entries) => {
      const inSight = entries.at(-1)?.isIntersecting ?? false;
      if (inSight) seen = true;
      // Scrolled away: a panel about something nobody can see would hang at the edge of the screen.
      else if (seen) close();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, close]);
  const button = kind === 'button';

  return (
    <>
      {children({
        ref: setTrigger,
        'data-state': open ? 'open' : 'closed',
        'aria-describedby': open ? wordsId : undefined,
        ...(button ? { 'aria-haspopup': 'dialog' as const, 'aria-expanded': open } : {}),
        onPointerDown: (e) => {
          touched.current = e.pointerType === 'touch';
          pointer.current = { x: e.clientX, y: e.clientY };
          // A press is a click, a selection or a drag, not a rest.
          if (!now.current) stay();
        },
        onPointerMove: (e) => {
          if (e.pointerType === 'touch') return;
          pointer.current = { x: e.clientX, y: e.clientY };
          // The page scrolled under a pointer that did not move: the reader is reading, not pointing.
          if (e.buttons || (e.movementX === 0 && e.movementY === 0)) return;
          if (now.current) stay();
          else wait('pointer');
        },
        onPointerLeave: (e) => {
          quiet.current = false;
          if (e.pointerType === 'touch') return;
          pointer.current = null;
          leave();
        },
        onFocus: (e) => {
          if (isKeyboardFocus(e.currentTarget)) wait('keyboard');
        },
        onBlur: (e) => {
          if (content.current?.contains(e.relatedTarget as Node | null)) return;
          quiet.current = false;
          // An open panel closes when focus arrives somewhere else (Radix sees it). Closing it here, while focus is
          // between two places, would make the layer hand it back to the trigger and Tab could never leave it.
          if (!now.current) stay();
        },
        onKeyDown: (e) => {
          if (e.key !== 'ArrowDown' || !now.current || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          enterPanel();
        },
        onClick: (e) => {
          const byTouch = touched.current;
          touched.current = false;
          if (button) {
            if (now.current === 'press') return close();
            const byKey = e.detail === 0;
            if (byKey && now.current) enterPanel();
            else goIn.current = byKey;
            return show('press');
          }
          if (byTouch && !now.current && !e.defaultPrevented) {
            e.preventDefault();
            return show('press');
          }
          // The link is being followed.
          quiet.current = true;
          close();
          stay();
        }
      })}
      {open ? (
        <Popover open onOpenChange={(next) => {
          if (next) return;
          quiet.current = true;
          close();
        }}>
          <PopoverAnchor virtualRef={anchor} />
          <PopoverContent
            ref={content}
            data-slot="hover-panel"
            aria-label={label}
            align="start"
            className={cn(HOVER_PANEL, className)}
            onOpenAutoFocus={(e) => {
              if (!goIn.current) e.preventDefault();
              goIn.current = false;
            }}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              // The trigger answers its own presses, and focus on it is where focus belongs.
              if (trigger.current?.contains(e.target as Node)) e.preventDefault();
            }}
            onPointerEnter={stay}
            onPointerLeave={(e) => {
              // Selecting words out over the edge does not close what is being selected.
              if (e.pointerType !== 'touch' && !e.buttons) leave();
            }}
            onKeyDown={(e) => {
              // React hands a portal's events to the tree it was written in: a card's own arrow keys are not for here.
              e.stopPropagation();
              if (e.key !== 'Tab' || !content.current) return;
              const all = controlsOf(content.current);
              const at = all.indexOf(document.activeElement as HTMLElement);
              if (e.shiftKey ? at <= 0 : at === all.length - 1) {
                // Back to the trigger; a plain Tab then goes on from there by itself, to what follows it on the page.
                if (e.shiftKey) e.preventDefault();
                quiet.current = true;
                trigger.current?.focus({ preventScroll: true });
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {panel({ openedBy, wordsId, close })}
          </PopoverContent>
        </Popover>
      ) : null}
    </>
  );
}
