// "Up next" (agent-editor plan §3 A1; ag-queue): the notes the creator wrote while the director works.
//
// Docked under the live activity line. Each note can be edited inline, moved up or down (dragged with a mouse),
// removed, and the first one sent at once. That first note's pill reads **Add to this** exactly when pressing it adds
// the note to the step the Director is on: one rule, messageQueue.sendNowAction, read here for the words and by
// useStudio.sendNow for what happens (steering on, a director turn running, a text note short enough for a step, the
// device online). Otherwise it reads Send now (Stop the director, then send it — D2 — or simply send it on a free turn).
// The header says, in words, what the queue is waiting for: the director finishing this step, an unanswered question or
// an open spend gate ("or Send anyway"), a message that didn't go ("Try again or dismiss it first, or Send anyway"), Stop
// ("Send now" · "Clear"), a reload ("Send" · "Clear"), a plan_pages run, another tab or device holding the turn ("Try
// again"), or the device being offline (the notes go by themselves once it is back). Never silent: an edit too long to
// wait keeps its editor open and says so.
//
// On a phone (single / single-rail) it is a compact stack docked above the message box, never a sheet. Folded it is ONE
// row, the height the old "Up next · 2" chip was (44 px on touch), so the message list keeps its room: "Up next · N",
// what holds the queue (or else the first note's words) on one line, and the first note's Add to this / Send now pill.
// A tap on the row opens every note with its edit, move and Remove controls; while the on-screen keyboard is up
// (html.kb-open) and the person is typing elsewhere, the open part folds away again, leaving the one row. On a touch
// pointer the folded row and every open row can be swiped sideways to remove that note (vertical scrolling stays the
// browser's); Remove stays as a button for keyboards and screen readers. Every removal offers Undo in the app toast,
// which puts the note back where it was. Targets are 44 px on touch. Renders nothing while the queue is off (the
// controller has no `queue`) or empty. No price, money word or colour anywhere in it: a note never spends on its own.

import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, CornerDownRight, Loader2, Pencil, Send, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { enterAction, isImeComposing } from '../../ds/enterKey';
import { toast } from '../../ds/Toast';
import { FOCUS_RING, MUTED, OVERLINE, PRESS, RADIUS_CONTROL, RADIUS_PANEL, RADIUS_PILL, STATUS_DOT, STATUS_INK, TRANSITION, type StatusState } from '../../chat/studioDesign';
import { holdLine, noteFocusLabel, QUEUE_NOTE_MAX_CHARS, sendNowAction, type QueueHold, type QueuedNote, type SendNowAction } from '../messageQueue';
import type { ComicStudioController } from '../useStudio';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import { feel } from '../mobile/feedback';
import { capturePointer } from '../mobile/touch/pointerPolicy';

export interface QueuedMessagesProps {
  studio: ComicStudioController;
  className?: string;
  /** 'auto' (default): the one-row stack on phones, the list elsewhere. 'inline': always the list (the phone ask sheet). */
  variant?: 'auto' | 'inline' | 'stack';
}

/** The tone of the dot beside the queue's line (always paired with its words). */
const holdState = (hold: QueueHold | null, working: boolean): StatusState => {
  if (hold === 'elsewhere' || hold === 'gate' || hold === 'question' || hold === 'failed') return 'attention';
  if (hold === 'stopped' || hold === 'restored' || hold === 'offline') return 'waiting';
  return working ? 'active' : 'waiting';
};

const ACTION_LABEL = { send_anyway: 'Send anyway', retry: 'Try again' } as const;

type StudioView = Pick<ComicStudioController, 'messageBusy' | 'turnLocked' | 'queueSteers' | 'queueOffline'>;

/** What pressing the first note's button does right now: the same rule useStudio.sendNow follows, so the words never drift. */
export const sendNowActionOf = (studio: StudioView, note: Pick<QueuedNote, 'text' | 'inboxPaths'>): SendNowAction =>
  sendNowAction(note, {
    offline: !!studio.queueOffline,
    locked: !!studio.messageBusy || !!studio.turnLocked,
    busy: !!studio.messageBusy,
    steer: !!studio.queueSteers
  });

/** Pressing the first note's button adds it to the Director's running step ("Add to this"). */
export const addsToStep = (studio: StudioView, note: Pick<QueuedNote, 'text' | 'inboxPaths'>): boolean => sendNowActionOf(studio, note) === 'steer';

/** What "Send now" / "Add to this" does for this note right now, in words (its tooltip). */
const SEND_NOW_TITLE: Record<SendNowAction, string> = {
  wait_online: 'Goes first when you’re back online',
  send: 'Send this note now',
  steer: 'Adds it to what the director is doing now',
  next: 'Too long to add to this step — it goes first, as its own message, when the director finishes',
  // A steer carries text only: a note with photos stops the director instead.
  stop_then_send: 'Send this note now — the director stops its current step first',
  after_plan: 'Sends it as soon as the plan is in'
};

/** Small text buttons: 32 px with a mouse, 44 px on touch. */
const TEXT_BTN = cn(
  'inline-flex min-h-8 shrink-0 items-center justify-center gap-1 px-2.5 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50 coarse:min-h-11 coarse:px-3',
  RADIUS_CONTROL,
  TRANSITION,
  FOCUS_RING,
  PRESS
);
const OUTLINE_BTN = cn(TEXT_BTN, 'border border-[var(--ds-control-border)]');
/** The first note's Add to this / Send now: a pill in ink on a hairline (it spends nothing of its own; no colour). */
const PILL_BTN = cn(
  'inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 border border-[var(--ds-control-border)] px-3 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50 coarse:min-h-11 coarse:px-3.5',
  RADIUS_PILL,
  TRANSITION,
  FOCUS_RING,
  PRESS
);
/** Icon buttons: 32 px with a mouse, 44 px on touch. */
const ICON_BTN = cn(
  'inline-grid h-8 w-8 shrink-0 place-items-center text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] disabled:cursor-not-allowed disabled:opacity-40 coarse:h-11 coarse:w-11',
  RADIUS_CONTROL,
  TRANSITION,
  FOCUS_RING
);

/** A sideways swipe removes a note: at least 80 px (or a third of the row) and clearly more across than down. */
export const SWIPE_REMOVE_MIN_PX = 80;
export const swipeRemoves = (dx: number, dy: number, width: number): boolean =>
  Math.abs(dx) >= Math.max(SWIPE_REMOVE_MIN_PX, width / 3) && Math.abs(dx) > Math.abs(dy) * 1.5;

/**
 * Remove a note, with Undo in the app toast (it goes back where it was). A Stop or reload hold travels with it, so an
 * Undo of the last waiting note never sends what the person held.
 */
const removeWithUndo = (studio: ComicStudioController, note: QueuedNote, index: number) => {
  if (!studio.removeQueued) return;
  const held = studio.queueHold === 'stopped' || studio.queueHold === 'restored' ? studio.queueHold : null;
  studio.removeQueued(note.id);
  const restore = studio.restoreQueued;
  if (!restore) return;
  toast({
    title: 'Removed from Up next',
    action: {
      label: 'Undo',
      onClick: () => {
        restore(note, index, held);
        feel('undo');
      }
    }
  });
};

/**
 * Swipe to remove (touch and pen; a mouse drags to reorder instead). Only a mostly sideways move is ours: a vertical one
 * is the browser's scroll (touch-action: pan-y), and a press that starts on a control stays that control's, except one
 * marked `data-swipe-through` (the folded stack's row, which is one big disclosure). A swipe that moved never also
 * counts as a tap on what it started on. Returns the handlers, the class and the style for the swiped element.
 */
const useSwipeRemove = (on: boolean, onRemove: () => void) => {
  // The element follows the finger while it swipes (0 = at rest).
  const [dx, setDx] = useState(0);
  const gesture = useRef<{ x: number; y: number; id: number; w: number; moving: boolean } | null>(null);
  const swallowClick = useRef(false);
  const handlers: React.HTMLAttributes<HTMLElement> = on
    ? {
        onPointerDown: (e) => {
          swallowClick.current = false;
          if (e.pointerType === 'mouse' || e.button !== 0) return;
          const control = (e.target as Element).closest('button, textarea, input, a');
          if (control && !control.hasAttribute('data-swipe-through')) return;
          gesture.current = { x: e.clientX, y: e.clientY, id: e.pointerId, w: e.currentTarget.getBoundingClientRect().width || 0, moving: false };
        },
        onPointerMove: (e) => {
          const g = gesture.current;
          if (!g || g.id !== e.pointerId) return;
          const mx = e.clientX - g.x;
          const my = e.clientY - g.y;
          if (!g.moving) {
            if (Math.abs(mx) < 10) return;
            if (Math.abs(my) > Math.abs(mx)) {
              gesture.current = null;
              return;
            }
            g.moving = true;
            swallowClick.current = true;
            capturePointer(e.currentTarget, e.pointerId);
          }
          setDx(mx);
        },
        onPointerUp: (e) => {
          const g = gesture.current;
          gesture.current = null;
          setDx(0);
          if (!g || g.id !== e.pointerId) return;
          if (swipeRemoves(e.clientX - g.x, e.clientY - g.y, g.w)) {
            feel('commit');
            onRemove();
          }
        },
        onPointerCancel: () => {
          gesture.current = null;
          setDx(0);
        },
        onClickCapture: (e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }
    : {};
  const width = gesture.current?.w || 320;
  return {
    handlers,
    className: on
      ? // Springs back (or settles) when the finger lifts; follows it exactly while it moves.
        'touch-pan-y transition-[transform,opacity] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none'
      : undefined,
    style: dx ? ({ transform: `translateX(${dx}px)`, opacity: Math.max(0.35, 1 - Math.abs(dx) / width), transition: 'none' } as React.CSSProperties) : undefined
  };
};

/** The first note's Add to this / Send now pill (and, while it waits to go first, what it is waiting for). */
const SendNowPill: React.FC<{ studio: ComicStudioController; note: QueuedNote; className?: string }> = ({ studio, note, className }) => {
  const [sending, setSending] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!studio.sendNow) return null;
  const stopping = studio.queueSendingNow === note.id;
  const action = sendNowActionOf(studio, note);
  const adds = action === 'steer';
  // What the button says while this note waits to go first. The director stops for it only when Stop is really under
  // way (steering off, or a steer that fell back to D2); a steer refused NOT_RUNNING / BUSY / LIMIT keeps it working
  // and the note simply goes when this step ends — never "Stopping" while nothing stops. A plan_pages run is never
  // stopped: the note goes once the plan is in (as the tooltip says), which can take a while — not "Sending next…".
  // Offline it goes once the device is back.
  const waitingWords = studio.queueOffline
    ? 'Goes when you’re back online'
    : studio.messageBusy
      ? studio.cancelling
        ? 'Stopping, then sending…'
        : 'Goes next, after this step'
      : studio.turnLocked
        ? 'Goes once the plan is in'
        : 'Sending next…';
  const press = async () => {
    if (!studio.sendNow || sending) return;
    setSending(true);
    try {
      await studio.sendNow(note.id);
    } finally {
      if (mounted.current) setSending(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void press()}
      disabled={sending || stopping}
      aria-busy={sending || stopping || undefined}
      title={SEND_NOW_TITLE[action]}
      data-adds-to-step={adds || undefined}
      className={cn(PILL_BTN, className)}
    >
      {sending || stopping ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : adds ? (
        <CornerDownRight className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Send className="h-3.5 w-3.5" aria-hidden />
      )}
      <span className="min-w-0 truncate">{stopping ? waitingWords : adds ? 'Add to this' : 'Send now'}</span>
    </button>
  );
};

interface RowProps {
  note: QueuedNote;
  index: number;
  count: number;
  studio: ComicStudioController;
  draggable: boolean;
  dragging: boolean;
  onDragStart: (id: string) => void;
  onDropAt: (index: number) => void;
  onDragEnd: () => void;
  /** Touch: a sideways swipe removes the note. */
  swipe: boolean;
  /** The first note carries its Add to this / Send now pill (the phone stack shows it on its own row instead). */
  pill: boolean;
}

const QueuedRow: React.FC<RowProps> = ({ note, index, count, studio, draggable, dragging, onDragStart, onDropAt, onDragEnd, swipe, pill }) => {
  const { coarse } = useFormFactor();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const editRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing]);

  const n = index + 1;
  const focus = noteFocusLabel(studio.doc, note.focus);
  const photos = note.inboxPaths?.length ?? 0;
  const meta = [focus, photos ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : null].filter(Boolean).join(' · ');
  // Up next would refuse it (it must still fit one message once drained): the editor stays open and says so.
  const tooLong = draft.trim().length > QUEUE_NOTE_MAX_CHARS;

  const save = () => {
    const text = draft.trim();
    if (!text || text.length > QUEUE_NOTE_MAX_CHARS) return;
    if (text !== note.text) studio.editQueued?.(note.id, text);
    setEditing(false);
  };
  const cancelEdit = () => {
    setDraft(note.text);
    setEditing(false);
  };
  const remove = () => removeWithUndo(studio, note, index);
  const swipeOn = swipe && !editing;
  const swiper = useSwipeRemove(swipeOn, remove);

  return (
    <li
      className={cn('min-w-0 px-1.5 py-1.5', RADIUS_CONTROL, dragging && 'opacity-50', swiper.className)}
      style={swiper.style}
      draggable={draggable && !editing}
      onDragStart={(e) => {
        e.dataTransfer?.setData('text/plain', note.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        onDragStart(note.id);
      }}
      onDragOver={(e) => {
        if (draggable) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDropAt(index);
      }}
      onDragEnd={onDragEnd}
      data-queued-note={note.id}
      data-swipe={swipeOn || undefined}
      {...swiper.handlers}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span className={cn('w-5 shrink-0 pt-px text-right text-[12px] tabular-nums', MUTED)} aria-hidden>
          {n}.
        </span>
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="min-w-0">
              <textarea
                ref={editRef}
                value={draft}
                rows={2}
                aria-label={`Edit note ${n}`}
                onChange={(e) => setDraft(e.target.value)}
                aria-invalid={tooLong || undefined}
                aria-describedby={tooLong ? `queued-too-long-${note.id}` : undefined}
                onKeyDown={(e) => {
                  // An open IME composition owns Enter (pick a candidate) and Escape (cancel the composition), Safari's
                  // keyCode 229 included (components/ds/enterKey.ts).
                  if (isImeComposing(e)) return;
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEdit();
                  } else if (enterAction(e, coarse) === 'send') {
                    // As in the composer: Enter saves with a mouse; on touch it is a newline and ⌘/Ctrl+Enter saves.
                    e.preventDefault();
                    save();
                  }
                }}
                className={cn(
                  'block w-full resize-y border border-[var(--ds-control-border)] bg-[var(--ds-canvas)] px-2 py-1.5 text-base leading-snug text-[var(--ds-ink)] sm:text-[13px]',
                  RADIUS_CONTROL,
                  FOCUS_RING
                )}
              />
              <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
                {tooLong && (
                  <p id={`queued-too-long-${note.id}`} role="alert" className={cn('mr-auto min-w-0 text-[12px] [overflow-wrap:anywhere]', STATUS_INK.attention)}>
                    Too long to wait in Up next. Shorten it, or send it once the director finishes this step.
                  </p>
                )}
                <button type="button" onClick={cancelEdit} className={TEXT_BTN}>
                  Cancel
                </button>
                <button type="button" onClick={save} disabled={!draft.trim() || tooLong} className={OUTLINE_BTN}>
                  Save
                </button>
              </div>
            </div>
          ) : (
            <p className="line-clamp-3 min-w-0 whitespace-pre-line text-[13px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" title={note.text}>
              {note.text || (photos ? 'Photos' : '')}
            </p>
          )}
          {meta && !editing && <p className={cn('mt-0.5 min-w-0 truncate text-[11.5px]', MUTED)}>{meta}</p>}
        </div>
      </div>
      {!editing && (
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center justify-end gap-0.5 pl-7">
          {index === 0 && pill && <SendNowPill studio={studio} note={note} className="mr-auto" />}
          <button type="button" onClick={() => setEditing(true)} aria-label={`Edit note ${n}`} title="Edit" className={ICON_BTN}>
            <Pencil className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button type="button" onClick={() => studio.moveQueued?.(note.id, -1)} disabled={index === 0} aria-label={`Move note ${n} up`} title="Move up" className={ICON_BTN}>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button type="button" onClick={() => studio.moveQueued?.(note.id, 1)} disabled={index === count - 1} aria-label={`Move note ${n} down`} title="Move down" className={ICON_BTN}>
            <ArrowDown className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button type="button" onClick={remove} aria-label={`Remove note ${n}`} title={swipeOn ? 'Remove (or swipe it away)' : 'Remove'} className={ICON_BTN}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
    </li>
  );
};

/** The hold's one tap out: Send / Send now / Send anyway / Try again, and Clear. */
const HoldActions: React.FC<{ studio: ComicStudioController; hold: QueueHold | null; line: ReturnType<typeof holdLine> }> = ({ studio, hold, line }) => {
  const actionLabel = line.action === 'send' ? (hold === 'stopped' ? 'Send now' : 'Send') : line.action ? ACTION_LABEL[line.action] : null;
  if (!actionLabel && !line.clear) return null;
  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1">
      {actionLabel && (
        <button type="button" onClick={() => studio.releaseQueue?.()} className={OUTLINE_BTN}>
          {actionLabel}
        </button>
      )}
      {line.clear && (
        <button type="button" onClick={() => studio.clearQueue?.()} aria-label="Clear Up next" className={TEXT_BTN}>
          Clear
        </button>
      )}
    </span>
  );
};

/**
 * The header line: the title (optional), what the queue waits for, and its one tap out. `live`: the line is the
 * block's status region (the phone stack keeps its own, always mounted, and shows this one only while open).
 */
const QueuedHeader: React.FC<{ studio: ComicStudioController; count: number; showTitle: boolean; live?: boolean }> = ({ studio, count, showTitle, live = true }) => {
  const hold = studio.queueHold ?? null;
  const line = holdLine(hold, count, { retriesLeft: studio.queueRetriesLeft !== false });
  const tone = holdState(hold, !!studio.turnLocked);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {showTitle && <h3 className={cn(OVERLINE, 'shrink-0')}>Up next · {count}</h3>}
      <p {...(live ? { role: 'status', 'aria-live': 'polite' as const } : {})} className={cn('flex min-w-0 flex-1 basis-[12rem] items-center gap-1.5 text-[12px]', STATUS_INK[tone])}>
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[tone])} aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">{line.text}</span>
      </p>
      <HoldActions studio={studio} hold={hold} line={line} />
    </div>
  );
};

/** The notes, in order. */
const QueuedRows: React.FC<{ studio: ComicStudioController; notes: QueuedNote[]; pillOnFirst?: boolean }> = ({ studio, notes, pillOnFirst = true }) => {
  const ff = useFormFactor();
  const [dragId, setDragId] = useState<string | null>(null);
  return (
    <ol className="min-w-0 space-y-0.5" aria-label="Queued notes">
      {notes.map((note, i) => (
        <QueuedRow
          key={note.id}
          note={note}
          index={i}
          count={notes.length}
          studio={studio}
          draggable={!ff.coarse && notes.length > 1}
          dragging={dragId === note.id}
          onDragStart={setDragId}
          onDropAt={(index) => {
            if (dragId && studio.moveQueuedTo) studio.moveQueuedTo(dragId, index);
            setDragId(null);
          }}
          onDragEnd={() => setDragId(null)}
          swipe={ff.coarse}
          pill={pillOnFirst}
        />
      ))}
    </ol>
  );
};

/** A note's words for the one-line row: its text (cut, the row truncates anyway), or its photos. */
const noteLine = (note: QueuedNote): string => {
  const text = note.text.replace(/\s+/g, ' ').trim();
  if (text) return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;
  const photos = note.inboxPaths?.length ?? 0;
  return photos ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : '';
};

/**
 * The phone's compact stack. Folded it is one row, the height the old "Up next · 2" chip was (44 px on touch; the frame
 * is a ring, which takes no room): "Up next · N", what holds the queue or else the first note's words, and the first
 * note's pill. A tap on the row opens every note; under the on-screen keyboard (html.kb-open) the open part folds away
 * unless the person is editing in it, so the box and the message list keep the screen.
 */
const QueuedStack: React.FC<{ studio: ComicStudioController; notes: QueuedNote[]; className?: string }> = ({ studio, notes, className }) => {
  const ff = useFormFactor();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const count = notes.length;
  const first = notes[0];
  const hold = studio.queueHold ?? null;
  const line = holdLine(hold, count, { retriesLeft: studio.queueRetriesLeft !== false });
  const tone = holdState(hold, !!studio.turnLocked);
  // Folded, a hold is what the person needs to read (it may ask for a tap); otherwise the note that goes next. Open, the
  // full line and every note sit below.
  const summary = open ? null : hold ? line.text : noteLine(first);
  // Swiping the folded row removes the first note (open, each row swipes on its own).
  const swiper = useSwipeRemove(ff.coarse && !open, () => removeWithUndo(studio, first, 0));
  return (
    <section
      aria-label={`Up next, ${count} ${count === 1 ? 'note' : 'notes'}`}
      className={cn('min-w-0 bg-[var(--ds-surface-soft)] ring-1 ring-[var(--ds-hairline)]', RADIUS_PANEL, className)}
      data-up-next="stack"
      data-open={open || undefined}
    >
      {/* The one live line (the row below is a button, and the open header is not a second region). */}
      <p role="status" aria-live="polite" className="sr-only">
        {line.text}
      </p>
      <div className={cn('flex min-w-0 items-center gap-1 px-1', RADIUS_PANEL, swiper.className)} style={swiper.style} data-swipe={(ff.coarse && !open) || undefined} {...swiper.handlers}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          title={open ? 'Show less' : `Show all ${count}`}
          data-swipe-through=""
          className={cn(
            'flex min-h-8 min-w-0 flex-1 items-center gap-1.5 px-1.5 text-start text-[12px] hover:bg-[var(--ds-hover)] coarse:min-h-11',
            RADIUS_CONTROL,
            TRANSITION,
            FOCUS_RING
          )}
        >
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[tone])} aria-hidden />
          <span className="shrink-0 font-semibold text-[var(--ds-ink)]">Up next · {count}</span>
          {summary && <span className={cn('min-w-0 flex-1 truncate', hold ? STATUS_INK[tone] : 'text-[var(--ds-ink)]')}>{summary}</span>}
          <span className="sr-only">{open ? ', showing every note' : ', show every note'}</span>
          {open ? <ChevronUp className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden /> : <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />}
        </button>
        {/* It may say what it waits for ("Goes next, after this step"): on the narrowest phone it shortens, never the row. */}
        <SendNowPill studio={studio} note={first} className="min-w-0 max-w-[60%] shrink" />
      </div>
      {open && (
        <div id={bodyId} className="min-w-0 border-t border-[var(--ds-hairline-soft)] px-1.5 pb-1.5 pt-1.5 [html.kb-open_&:not(:focus-within)]:hidden" data-up-next-body>
          <div className="px-1">
            <QueuedHeader studio={studio} count={count} showTitle={false} live={false} />
          </div>
          <div className="mt-1 max-h-[min(40vh,320px)] overflow-y-auto overscroll-contain">
            <QueuedRows studio={studio} notes={notes} pillOnFirst={false} />
          </div>
        </div>
      )}
    </section>
  );
};

export const QueuedMessages: React.FC<QueuedMessagesProps> = ({ studio, className, variant = 'auto' }) => {
  const ff = useFormFactor();
  const notes = studio.queue;
  const count = notes?.length ?? 0;
  if (!notes || !count) return null;

  const mode = variant === 'auto' ? (isPhoneLayout(ff.layout) ? 'stack' : 'inline') : variant;
  if (mode === 'stack') return <QueuedStack studio={studio} notes={notes} className={className} />;

  return (
    <section
      aria-label={`Up next, ${count} ${count === 1 ? 'note' : 'notes'}`}
      className={cn('min-w-0 border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2.5 py-2', RADIUS_PANEL, className)}
      data-up-next
    >
      <div className="max-h-[min(40vh,320px)] overflow-y-auto overscroll-contain">
        <div className="min-w-0">
          <QueuedHeader studio={studio} count={count} showTitle />
          <div className="mt-1">
            <QueuedRows studio={studio} notes={notes} />
          </div>
        </div>
      </div>
    </section>
  );
};
