// The Director Dock (dr-dock; docs/features/director-dock.md): the Director in the thumb zone on a phone.
//
// While the Board is on screen in the phone layouts, the Director stays one thumb away:
//   - portrait (`single`): a 52 px row just above the tab bar: the Director's mark, ONE live line (dockModel.ts
//     dockViewOf: what the chat's live line says while work runs, "Waiting for your OK" while an approval waits, else the
//     last thing the Director said), an elapsed clock while a step runs, and "Up next · N" while notes wait;
//   - landscape (`single-rail`): a pill at the foot of the navigation rail, the rail item's own shape: the mark, one word
//     ("Ask", "Working", "Waiting") and the Up next count on the mark.
// A tap (or Enter / Space) or a swipe up opens the ask sheet at its half detent; a press held for 450 ms lifts the mark
// ("Let go to talk", the lift's one tick through feel()) and letting go opens the sheet with the mic listening in the
// sheet's own box (the release is the gesture the browser needs for the microphone). Nothing sends by itself: the take's
// words wait in the box (only Send, or Done with the person's "Send when I tap Done" on, sends them).
// The dock never shows a price, a money word, an Approve, or colour beside "Waiting for your OK": the approval card in
// the sheet states the price once, in the person's format. It hides while the on-screen keyboard is up (html.kb-open),
// as the tab bar does. Its live dot is the ds LiveDot (still under reduced motion, paused off screen); the clock is a
// local one-second timer that runs only while a step does and the tab is visible, and reaches nothing.
//
// DirectorSheet is the ask sheet: the studio's BottomSheet at the half detent (snap.ts halfHeight), with the last three
// conversation entries drawn exactly as the chat draws them (ConversationPane's useConversationRows / ConversationRows,
// so a question's chips, KID-1's chip policy, a gate's card and its Approve are all the chat's own), and the sheet
// composer with Up next as the sheet's fixed foot. Pulled to full it holds the whole chat. A held approval opens the
// sheet at full, its card at the top of the messages and focused.

import React, { useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { ChevronUp, Feather } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK_TILE, LIFTED, MUTED, RADIUS_CONTROL, TRANSITION } from '../../../chat/studioDesign';
import { LiveDot } from '../../../ds/LiveDot';
import { voiceInputSupported } from '../../../../hooks/useDictation';
import { useAppDictation } from '../../../../hooks/appDictation';
import { needsYouOf } from '../../../../shared/comic/attention';
import type { ComicDoc, Msg } from '../../../../shared/comic/doc';
import type { ComicStudioController } from '../../useStudio';
import { ConversationRows, useConversationRows } from '../../conversation/ConversationPane';
import { MessageIdScope } from '../../conversation/messageIdScope';
import { StudioComposer, type StudioComposerHandle } from '../../conversation/StudioComposer';
import { feel } from '../feedback';
import { longPressMs, longPressTolerancePx } from '../touch/pointerPolicy';
import { BottomSheet } from '../sheets/BottomSheet';
import type { SheetDetent } from '../sheets/snap';
import { DOCK_HOLD_LINE, DOCK_WORDS, dockAnnouncement, dockRelease, dockViewOf, formatElapsed, type DockKind } from './dockModel';
import { PHONE_DOCK_PX } from './phoneChrome';

// ── The elapsed clock ────────────────────────────────────────────────────────

/**
 * "0:42": how long the dock's working line has been its line. One local timer a second, only while there is a line to
 * time and the tab is visible (cleared on hide and on unmount); it reaches nothing but this component's render.
 */
const useDockClock = (key: string | undefined, since: number | undefined): string | null => {
  const start = useRef<{ key: string; at: number } | null>(null);
  if (!key) start.current = null;
  else if (start.current?.key !== key) {
    const now = Date.now();
    start.current = { key, at: typeof since === 'number' && since > 0 && since <= now ? since : now };
  }
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!key || typeof document === 'undefined') return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const run = () => {
      if (timer === null && document.visibilityState !== 'hidden') timer = setInterval(tick, 1000);
    };
    const halt = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') halt();
      else {
        tick();
        run();
      }
    };
    run();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      halt();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [key]);
  return key && start.current ? formatElapsed(Date.now() - start.current.at) : null;
};

// ── Toasts above the dock ────────────────────────────────────────────────────

/** Docks on screen (the QA scene shows several): the app's toasts sit above the row while any does. */
let liftedBy = 0;

/**
 * While the portrait row shows, the app's toasts (ds Toast's host, `--dock-lift`) sit above it instead of over its line.
 * A layout effect, so a toast raised in the same commit is placed right.
 */
const useToastLift = (on: boolean) => {
  useLayoutEffect(() => {
    if (!on || typeof document === 'undefined') return;
    liftedBy += 1;
    document.documentElement.style.setProperty('--dock-lift', `${PHONE_DOCK_PX}px`);
    return () => {
      liftedBy = Math.max(0, liftedBy - 1);
      if (!liftedBy) document.documentElement.style.removeProperty('--dock-lift');
    };
  }, [on]);
};

// ── Gestures ─────────────────────────────────────────────────────────────────

interface DockGesture {
  armed: boolean;
  handlers: Pick<React.DOMAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onClickCapture' | 'onContextMenu'>;
}

/**
 * Tap is the button's own click. A swipe up opens; a press held `longPressMs` inside `longPressTolerancePx` arms the
 * mic (one lift tick) and letting go dictates; sliding away while held cancels. A press that moved or was held never
 * also counts as a tap: the click a browser may send with that release (at once for a mouse, a moment later for a
 * touch) is swallowed for SWALLOW_MS, and no longer, since a touch that moved or was held often sends no click at all,
 * and the next Enter, switch or screen-reader activation must open the sheet the first time.
 */
const SWALLOW_MS = 400;

const useDockGesture = (opts: { canHold: boolean; onOpen: () => void; onDictate: () => void }): DockGesture => {
  const [armed, setArmed] = useState(false);
  const press = useRef<{ id: number; x: number; y: number; moved: boolean; armed: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Until when (Date.now()) a click is the release's own and not a tap; 0: none pending. */
  const swallowUntil = useRef(0);
  const latest = useRef(opts);
  latest.current = opts;

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const reset = useCallback(() => {
    clear();
    press.current = null;
    setArmed(false);
  }, [clear]);
  useEffect(() => clear, [clear]);

  return {
    armed,
    handlers: {
      onPointerDown: (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // A second finger while one is down is a pinch or a palm, never a press: let both go.
        if (press.current && press.current.id !== e.pointerId) return reset();
        swallowUntil.current = 0;
        clear();
        press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, armed: false };
        if (!latest.current.canHold) return;
        timer.current = setTimeout(() => {
          timer.current = null;
          const p = press.current;
          if (!p || p.moved) return;
          p.armed = true;
          setArmed(true);
          // A held press is a lift (fn-feel): the one tick every pick-up shares (the iOS app's haptic in its web view).
          feel('lift');
        }, longPressMs);
      },
      onPointerMove: (e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId || p.moved) return;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) <= longPressTolerancePx) return;
        p.moved = true;
        clear();
        // Sliding away from a held press puts the mic down again.
        if (p.armed) {
          p.armed = false;
          setArmed(false);
        }
      },
      onPointerUp: (e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return reset();
        const what = dockRelease({ dx: e.clientX - p.x, dy: e.clientY - p.y, armed: p.armed });
        if (p.moved || p.armed) swallowUntil.current = Date.now() + SWALLOW_MS;
        reset();
        if (what === 'dictate') latest.current.onDictate();
        else if (what === 'open') latest.current.onOpen();
      },
      onPointerCancel: () => reset(),
      onClickCapture: (e) => {
        const until = swallowUntil.current;
        swallowUntil.current = 0;
        if (!until || Date.now() > until) return;
        e.preventDefault();
        e.stopPropagation();
      },
      // A long press never opens the browser's own menu or text selection over the dock.
      onContextMenu: (e) => e.preventDefault()
    }
  };
};

// ── The mark ─────────────────────────────────────────────────────────────────

/** The Director's mark (the chat's DirectorMark), with the live dot while work runs. Ink only: no hue for any state. */
const DockMark: React.FC<{ kind: DockKind; lifted: boolean; size: 'bar' | 'rail' }> = ({ kind, lifted, size }) => (
  <span aria-hidden className={cn('relative grid shrink-0 place-items-center rounded-full', INK_TILE, size === 'bar' ? 'h-8 w-8' : 'h-7 w-7', lifted && LIFTED)}>
    <Feather className={size === 'bar' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
    {kind === 'working' && (
      <span className="absolute -right-0.5 -top-0.5 grid h-3 w-3 place-items-center rounded-full bg-[var(--ds-surface-strong)]">
        <LiveDot className="h-2 w-2 text-[var(--ds-accent)]" />
      </span>
    )}
  </span>
);

// ── The dock ─────────────────────────────────────────────────────────────────

export interface DirectorDockProps {
  studio: ComicStudioController;
  /** 'bar': the portrait row above the tab bar; 'rail': the pill at the foot of the landscape rail. */
  variant: 'bar' | 'rail';
  /** The ask sheet is open (the dock's button reports it). */
  open: boolean;
  /** A tap, Enter / Space, or a swipe up. */
  onOpen: () => void;
  /** Press, hold, let go: open the sheet with the mic listening (absent: a hold just opens it). */
  onDictate?: () => void;
  className?: string;
}

export const DirectorDock: React.FC<DirectorDockProps> = ({ studio, variant, open, onOpen, onDictate, className }) => {
  const view = dockViewOf(studio);
  const [voice] = useState(() => {
    try {
      return voiceInputSupported();
    } catch {
      return false;
    }
  });
  // Inside the iOS app that takes dictation itself (bridge v2), the hold asks the app's dictation through the sheet's mic.
  const appVoice = useAppDictation() === 'app';
  const canHold = (voice || appVoice) && !!onDictate;
  const gesture = useDockGesture({ canHold, onOpen, onDictate: onDictate ?? onOpen });
  const clock = useDockClock(variant === 'bar' && view.kind === 'working' ? view.clockKey : undefined, view.since);
  useToastLift(variant === 'bar');
  const hintId = useId();
  const lineId = useId();
  const queueId = useId();
  const line = gesture.armed ? DOCK_HOLD_LINE : view.line;
  const queued = view.queued;
  const queuedWords = queued ? `${queued} ${queued === 1 ? 'note' : 'notes'} up next` : '';
  const hint = canHold ? 'Opens the Director. Press and hold to talk.' : 'Opens the Director.';
  // One polite line for a screen reader when the state changes (never every step of a run): see dockAnnouncement.
  const announce = dockAnnouncement(view);

  if (variant === 'rail') {
    const word = gesture.armed ? 'Talk' : DOCK_WORDS[view.kind];
    return (
      <div className={cn('relative flex w-14 flex-col items-center', className)} data-director-dock="rail" data-dock-state={view.kind}>
        <p role="status" aria-live="polite" className="sr-only">
          {announce}
        </p>
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-describedby={hintId}
          data-armed={gesture.armed || undefined}
          className={cn(
            'press flex min-h-[52px] w-14 touch-none select-none flex-col items-center justify-center gap-1 px-1 py-1 text-[11px] font-medium leading-none text-[var(--ds-ink)] [-webkit-touch-callout:none] hover:bg-[var(--ds-hover)]',
            RADIUS_CONTROL,
            TRANSITION,
            FOCUS_RING
          )}
          {...gesture.handlers}
        >
          <DockMark kind={view.kind} lifted={gesture.armed} size="rail" />
          <span className="max-w-full truncate [html.kb-open_&]:hidden">{word}</span>
          <span className="sr-only">{`, ${view.line}${queuedWords ? `, ${queuedWords}` : ''}. Open the Director`}</span>
        </button>
        {queued > 0 && (
          // The count sits on the mark (aria-hidden: the button's name says it in words).
          <span aria-hidden data-dock-queue className="pointer-events-none absolute right-1 top-0.5 min-w-4 rounded-full bg-[var(--ds-well-strong)] px-1 text-center text-[9.5px] font-semibold leading-4 tabular-nums text-[var(--ds-ink)] ring-2 ring-[var(--ds-surface-strong)]">
            {queued}
          </span>
        )}
        <span id={hintId} hidden>
          {hint}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative flex h-[var(--dock-h,52px)] shrink-0 items-center gap-2 border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-surface-strong)] px-3 [html.kb-open_&]:hidden',
        className
      )}
      data-director-dock="bar"
      data-dock-state={view.kind}
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={queuedWords ? `${lineId} ${queueId}` : lineId}
        aria-describedby={hintId}
        data-armed={gesture.armed || undefined}
        className={cn(
          // The button's ::after covers the whole row, so the 52 px row is one target; the line, the clock and the count
          // beside it let taps through (pointer-events: none). The clock stays out of its name (it would change it every
          // second); the line names it (aria-labelledby).
          "flex min-h-11 shrink-0 touch-none select-none items-center text-start [-webkit-touch-callout:none] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-[color:var(--ds-focus)]",
          RADIUS_CONTROL
        )}
        {...gesture.handlers}
      >
        <DockMark kind={view.kind} lifted={gesture.armed} size="bar" />
        {queuedWords && (
          <span id={queueId} className="sr-only">
            {`, ${queuedWords}`}
          </span>
        )}
      </button>
      {/* What the Director is doing, or said last: a read-out of the conversation, clipped to the one line the row has,
          not the button's own label (that is the whole row; the line names it for a screen reader, and the full words
          are one tap away in the sheet). Beside the mark, outside the button, like the clock and the count. */}
      <span
        id={lineId}
        aria-hidden
        className="pointer-events-none ms-0.5 min-w-0 select-none truncate text-[13.5px] leading-snug text-[var(--ds-ink)]"
        data-dock-line
      >
        {line}
      </span>
      {clock && (
        <span aria-hidden data-dock-clock className={cn('pointer-events-none shrink-0 text-[12px] tabular-nums', MUTED)}>
          · {clock}
        </span>
      )}
      <span aria-hidden className="pointer-events-none flex-1" />
      {queued > 0 && (
        <span aria-hidden data-dock-queue className="pointer-events-none shrink-0 truncate rounded-full bg-[var(--ds-well-strong)] px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-[var(--ds-ink)]">
          Up next · {queued}
        </span>
      )}
      <ChevronUp aria-hidden className={cn('pointer-events-none h-4 w-4 shrink-0', MUTED)} />
      <span id={hintId} hidden>
        {hint}
      </span>
    </div>
  );
};

// ── The ask sheet ────────────────────────────────────────────────────────────

/** Half: what the Director said last, with its live choices, and the box. Full: the whole chat. */
export const ASK_SHEET_DETENTS: SheetDetent[] = ['half', 'full'];
/** The entries the half detent shows (KID-1's "last three"). */
export const ASK_SHEET_RECENT = 3;
export const ASK_SHEET_PLACEHOLDER = 'Ask about this board — e.g. “make page 2 moodier”';
const NEAR_END_PX = 96;

/** The message that carries the open approval's card (a gate's, or the plan of work waiting for its Approve). */
export const approvalMessageId = (doc: ComicDoc | null | undefined): string | null => {
  const needs = needsYouOf(doc);
  if (!doc || needs?.why !== 'approval') return null;
  const [kind, id] = [needs.key.slice(0, needs.key.indexOf(':')), needs.key.slice(needs.key.indexOf(':') + 1)];
  const conv = Array.isArray(doc.conversation) ? (doc.conversation as Msg[]) : [];
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const m = conv[i];
    if (m?.role !== 'assistant' || !Array.isArray(m.cards)) continue;
    for (const c of m.cards) {
      if (kind === 'gate' && c?.type === 'gate' && c.gateId === id) return m.id;
      if (kind === 'work_plan' && c?.type === 'work_plan' && c.planId === id) return m.id;
    }
  }
  return null;
};

/**
 * The detent the ask sheet opens at (0 half, 1 full): full while an approval waits, so its card, its price and its
 * Approve have the room (a phone's half is mostly the box); half otherwise.
 */
export const askSheetDetentFor = (doc: ComicDoc | null | undefined): number => (needsYouOf(doc)?.why === 'approval' ? 1 : 0);

/** The held approval's card sits this far below the top of what scrolls. */
const CARD_TOP_GAP_PX = 8;

/** Where the half detent starts: the last three entries, reaching back to the open approval's message when it is older. */
export const askSheetStart = (ids: readonly string[], approvalId: string | null, recent = ASK_SHEET_RECENT): number => {
  const last = Math.max(0, ids.length - recent);
  const at = approvalId ? ids.indexOf(approvalId) : -1;
  return at >= 0 ? Math.min(last, at) : last;
};

const SheetBody: React.FC<{
  studio: ComicStudioController;
  full: boolean;
  onFull: () => void;
  composerRef: React.MutableRefObject<StudioComposerHandle | null>;
}> = ({ studio, full, onFull, composerRef }) => {
  const rows = useConversationRows(studio);
  const rootRef = useRef<HTMLDivElement>(null);
  const approvalId = approvalMessageId(studio.doc);
  const ids = rows.docEntries.map((e) => e.msg.id);
  const from = full ? 0 : askSheetStart(ids, approvalId);
  const pinned = useRef(true);
  const opened = useRef(false);
  /** The held approval's card, kept at the top of what scrolls until the person scrolls themselves. */
  const hold = useRef<HTMLElement | null>(null);
  /** The scroll position this body last set (a scroll event there is its own, not the person's). */
  const expected = useRef(-1);

  // The sheet's scroller is BottomSheet's, this body's parent. Only it moves: never scrollIntoView, which would also
  // scroll the sheet's own clipped frame and push its header out of sight.
  const scroller = () => rootRef.current?.parentElement ?? null;
  const scrollTo = (top: number) => {
    const el = scroller();
    if (!el) return;
    el.scrollTop = top;
    expected.current = el.scrollTop;
  };
  const toEnd = () => {
    const el = scroller();
    if (el) scrollTo(el.scrollHeight);
  };
  const toCard = () => {
    const el = scroller();
    const card = hold.current;
    if (!el || !card || !card.isConnected) return;
    scrollTo(Math.max(0, el.scrollTop + card.getBoundingClientRect().top - el.getBoundingClientRect().top - CARD_TOP_GAP_PX));
  };
  const follow = () => {
    if (hold.current) toCard();
    else if (pinned.current) toEnd();
  };

  // On open: an approval waiting comes into view at the top of what scrolls, with focus on its card (BottomSheet's own
  // focus then stays put); else the latest is in view and focus goes to the messages (never the box: the keyboard would
  // cover what was said).
  // The card takes focus a frame later, not in this layout effect: BottomSheet's focus handling (a passive effect, after
  // this one) first notes what had focus (the dock), so closing the sheet hands focus back there and not to a card that
  // has gone. This frame runs before the sheet's own autofocus frame, which then finds focus inside and stays put.
  useLayoutEffect(() => {
    if (opened.current) return;
    opened.current = true;
    // One approval waits at a time (one gate slot, one plan of work): its card is the newest that says so.
    const cards = approvalId ? rootRef.current?.querySelectorAll<HTMLElement>('[data-approval-open]') : null;
    const card = cards && cards.length ? cards[cards.length - 1] : null;
    if (!card) {
      toEnd();
      return;
    }
    pinned.current = false;
    hold.current = card;
    toCard();
    if (typeof requestAnimationFrame !== 'function') return;
    const frame = requestAnimationFrame(() => {
      // Focus already inside the sheet (the dock's hold put it in the box) stays where it is.
      const sheet = card.closest<HTMLElement>('[data-sheet]');
      if (!card.isConnected || (sheet && sheet.contains(document.activeElement))) return;
      card.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      // A remount of the same sheet (React's strict-mode check) schedules its frame again.
      opened.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the latest in view while it grows (a reply streaming, a picture loading, the sheet settling at its detent),
  // unless the person scrolled back to read; a held approval's card stays at the top until the person scrolls.
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const onScroll = () => {
      if (Math.abs(el.scrollTop - expected.current) < 1) return; // this body's own scroll
      hold.current = null;
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    ro?.observe(el);
    if (rootRef.current) ro?.observe(rootRef.current);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const draftLength = Object.values(studio.drafts).reduce((n, t) => n + t.length, 0);
  const signature = `${ids.length}|${draftLength}|${studio.pendingMessage?.id ?? ''}|${rows.showThinking}|${full}`;
  useLayoutEffect(() => {
    follow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return (
    <MessageIdScope.Provider value="sheet-">
      <div ref={rootRef} data-director-sheet={full ? 'full' : 'half'} className="flex min-w-0 flex-col">
        {from > 0 && (
          <button
            type="button"
            onClick={onFull}
            className={cn('mx-3 mt-1 flex min-h-11 items-center justify-center gap-1.5 px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
          >
            Show the whole chat <span className={MUTED}>· {from} earlier</span>
          </button>
        )}
        <div
          role="log"
          aria-label="Messages"
          aria-live="polite"
          aria-relevant="additions"
          tabIndex={-1}
          data-autofocus
          className="flex min-w-0 flex-col gap-5 px-4 pb-3 pt-2 outline-none"
        >
          {rows.isEmpty ? (
            <p className={cn('py-2 text-[13.5px] leading-relaxed', MUTED)}>Ask the Director anything about this board. It answers here, and the board changes behind it.</p>
          ) : (
            <ConversationRows studio={studio} model={rows} composer={() => composerRef.current} from={from} />
          )}
        </div>
      </div>
    </MessageIdScope.Provider>
  );
};

export interface DirectorSheetProps {
  studio: ComicStudioController;
  open: boolean;
  onClose: () => void;
  /** 0: half, 1: full (controlled). */
  detent: number;
  onDetent: (index: number) => void;
  /** The sheet box's handle (the dock's hold starts its mic; a failed message comes back into it). */
  composerRef: React.MutableRefObject<StudioComposerHandle | null>;
  /** The element that opened it (focus returns there). */
  anchorRef?: React.RefObject<HTMLElement | null>;
}

export const DirectorSheet: React.FC<DirectorSheetProps> = ({ studio, open, onClose, detent, onDetent, composerRef, anchorRef }) => (
  <BottomSheet
    open={open}
    onClose={onClose}
    label="Ask the Director"
    title="Ask the Director"
    detents={ASK_SHEET_DETENTS}
    detent={detent}
    fitHalf
    onDetentChange={onDetent}
    anchorRef={anchorRef}
    footer={
      // The box is the sheet's fixed foot: it never scrolls, and the messages never pass under it.
      <div className="border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-surface-strong)] px-3 pb-3 pt-2" data-director-sheet-composer>
        <StudioComposer studio={studio} variant="sheet" apiRef={composerRef} onSent={onClose} placeholder={ASK_SHEET_PLACEHOLDER} />
      </div>
    }
  >
    <SheetBody studio={studio} full={detent >= 1} onFull={() => onDetent(1)} composerRef={composerRef} />
  </BottomSheet>
);

export default DirectorDock;
