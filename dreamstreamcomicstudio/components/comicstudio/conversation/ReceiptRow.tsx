// Work receipts (docs/features/work-receipts.md): what a Director reply changed, under the reply and its More, never
// inside it. A collapsed row reads "Changed 4 things · Details"; Details lists each change ("Cast · Maya’s jacket is now
// red") with its own Undo, the drawings the turn started (no money Undo: a redraw offers "Keep the previous version"
// once it lands) and the turn's steps, Done or Couldn’t finish. On a phone the row is 44 px and opens a bottom sheet; on
// a tablet or a desktop it opens inline (Collapse, rising in, at once under reduced motion). The reply's rating shares
// the row (`aside`).
//
// One or two changes are the line itself ("Now 8 pages · Undo"): no "Changed 2 things" to open first. More of them, a
// drawing or a step that couldn’t finish keep the row and its Details.
//
// Every state is read from the live doc on each render (shared/comic/receipt.ts receiptItemState) and again at the
// press, so an Undo never lands on something changed since: the item then says so instead. Undo and Redo are free,
// undoable patches (the studio's own Undo takes a press back); "Keep the previous version" is the free restore_render.
// Each press is confirmed to a screen reader through one polite status line per Details ("Undone.", "Brought back.",
// "Couldn’t save that. Try again."); Keep the previous version moves focus to the line that says it is back.
// The labels, targets and step names are the server's words in the turn's voice (the same voice as the reply above
// them), shown as stored; only the row's own words go through plainCopy here.
// No amounts anywhere: the server already wrote governed labels without them, and nothing here prints a price. Ink
// only, no colour; the one warning word ("Couldn’t finish") reads in the readable warning ink with its word.

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ComicDoc, Msg } from '../../../shared/comic/doc';
import {
  receiptHeadline,
  receiptItemState,
  receiptUndoLabel,
  restoreOp,
  type Receipt,
  type ReceiptItem,
  type ReceiptItemState
} from '../../../shared/comic/receipt';
import { plainCopy, type Voice } from '../../../shared/comic/voice';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { DENSITY, FOCUS_RING, MUTED, OVERLINE, RADIUS_CONTROL, RISE_IN, TONE_TEXT, TRANSITION } from '../../chat/studioDesign';
import { BottomSheet } from '../mobile/sheets/BottomSheet';
import type { ComicStudioController } from '../useStudio';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What an item says under its words in this state ('' = nothing to add). */
const STATE_LINE: Partial<Record<ReceiptItemState, string>> = {
  undone: 'Undone.',
  changed: 'Changed since, so it can’t be undone here.',
  waiting: 'Waiting for a drawing to finish.',
  drawing: 'Drawing…',
  failed: 'Couldn’t finish.',
  partial: 'Some couldn’t finish.',
  previous: 'Using the previous version.',
  gone: 'No longer in the comic.'
};

/** A redraw that was drawn again, or switched to another version, since. */
const DRAWING_CHANGED = 'Changed since.';
const SAVE_FAILED = 'Couldn’t save that. Try again.';

type ItemAction = 'undo' | 'redo' | 'previous';

/** The item's one button in this state, if any. */
const ACTION_OF = (state: ReceiptItemState): ItemAction | null =>
  state === 'live' ? 'undo' : state === 'undone' ? 'redo' : state === 'drawn' ? 'previous' : null;

/** The state a press of this action lands on, and what the status line then says. */
const LANDS_ON: Record<ItemAction, [ReceiptItemState, string]> = {
  undo: ['undone', 'Undone.'],
  redo: ['live', 'Brought back.'],
  previous: ['previous', 'Using the previous version.']
};

/** What the row needs from the studio: the live doc, a free patch (Undo, Redo) and an action (Keep the previous version). */
export type ReceiptStudio = Pick<ComicStudioController, 'doc' | 'patch' | 'act'>;
type Studio = ReceiptStudio;

interface ItemProps {
  item: ReceiptItem;
  doc: ComicDoc;
  studio: Studio;
  voice: Voice;
  /** Say this on the Details' polite status line (a press's outcome). */
  announce: (text: string) => void;
  /** On the receipt's own line (one or two changes): the change and its button, without the place it belongs to. */
  inline?: boolean;
}

const ReceiptItemRow: React.FC<ItemProps> = ({ item, doc, studio, voice, announce, inline }) => {
  const say = (text: string) => plainCopy(text, voice);
  const state = receiptItemState(doc, item);
  const action = ACTION_OF(state);
  const [failed, setFailed] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  // The press waiting for its outcome to show in the doc.
  const pressed = useRef<ItemAction | null>(null);
  const line = failed ? SAVE_FAILED : item.draw && state === 'changed' ? DRAWING_CHANGED : STATE_LINE[state] ?? '';

  useEffect(() => {
    const was = pressed.current;
    if (!was || state !== LANDS_ON[was][0]) return;
    pressed.current = null;
    // Keep the previous version takes its button away: focus moves to the line that says the picture is back (read
    // out as it lands). Undo and Redo keep their button, so the status line says what happened.
    if (was === 'previous') statusRef.current?.focus({ preventScroll: true });
    else announce(say(LANDS_ON[was][1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on the state a press lands on, nothing else.
  }, [state]);

  const press = () => {
    const now = studio.doc ? receiptItemState(studio.doc, item) : null;
    // Read again at the press: something may have changed it since this row last drew.
    if (!now || !action || ACTION_OF(now) !== action) return;
    setFailed(false);
    pressed.current = action;
    const onFailed = () => {
      pressed.current = null;
      setFailed(true);
      announce(say(SAVE_FAILED));
    };
    if (action === 'undo' && item.undo) void studio.patch(item.undo, { label: say(receiptUndoLabel(item)), onFailed });
    else if (action === 'redo' && item.check) void studio.patch(item.check, { label: say(receiptUndoLabel(item, true)), onFailed });
    else if (action === 'previous' && item.draw?.prev && restoreOp(item)) void studio.act({ type: 'restore_render', target: item.draw.targets[0], path: item.draw.prev });
  };

  const name = `${item.target} · ${item.label}`;
  const actionLabel = action === 'undo' ? 'Undo' : action === 'redo' ? 'Redo' : 'Keep the previous version';
  return (
    <li className={inline ? 'flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5' : 'min-w-0 py-1.5'} data-receipt-item={item.id} data-state={state}>
      <div className={inline ? 'flex min-w-0 max-w-full items-center gap-x-0.5' : 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'}>
        <p className={cn('m-0 min-w-0 leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]', inline ? 'text-[12.5px]' : 'flex-1 basis-48 text-[13.5px]')}>
          {!inline && (
            <>
              <span className="font-medium">{item.target}</span>
              <span className={MUTED}> · </span>
            </>
          )}
          <span>{item.label}</span>
        </p>
        {action && (
          <Button
            size="sm"
            variant="ghost"
            className={cn('shrink-0', !inline && '-me-2', DENSITY.coarse)}
            aria-label={`${say(actionLabel)}: ${name}`}
            onClick={press}
          >
            {say(actionLabel)}
          </Button>
        )}
      </div>
      {line && (
        <p ref={statusRef} tabIndex={-1} className={cn('m-0 text-[12.5px] leading-snug outline-none', failed || state === 'failed' || state === 'partial' ? TONE_TEXT.warning : MUTED)}>
          {say(line)}
        </p>
      )}
    </li>
  );
};

/** The changes that fit on the line itself: one or two, none of them a drawing, and no step that couldn’t finish. */
const onTheLine = (receipt: Receipt): boolean =>
  receipt.items.length > 0 && receipt.items.length <= 2 && !receipt.more && receipt.items.every((i) => !i.draw) && (receipt.steps || []).every((s) => s.ok);

/** One or two changes, each with its own Undo, sharing the line with the reply's other actions. */
const ReceiptInline: React.FC<{ receipt: Receipt; studio: Studio; voice: Voice; doc: ComicDoc }> = ({ receipt, studio, voice, doc }) => {
  const [said, setSaid] = useState('');
  const announce = (text: string) => setSaid((prev) => (prev === text ? `${text}\u00a0` : text));
  return (
    <>
      <ul aria-label={plainCopy('What changed', voice)} data-receipt-inline="" className="m-0 flex min-w-0 list-none flex-wrap items-center gap-x-3 gap-y-0.5 p-0">
        {receipt.items.map((item) => (
          <ReceiptItemRow key={item.id} item={item} doc={doc} studio={studio} voice={voice} announce={announce} inline />
        ))}
      </ul>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
};

export const ReceiptDetails: React.FC<{ receipt: Receipt; studio: Studio; voice: Voice; doc: ComicDoc }> = ({ receipt, studio, voice, doc }) => {
  const say = (text: string) => plainCopy(text, voice);
  const steps = receipt.steps || [];
  // One polite status line for the whole Details, in the page from the start so a press's outcome is read out.
  const [said, setSaid] = useState('');
  const announce = (text: string) => setSaid((prev) => (prev === text ? `${text}\u00a0` : text));
  return (
    <div className="flex min-w-0 flex-col gap-3" data-receipt-details="">
      <p role="status" className="sr-only">
        {said}
      </p>
      {receipt.items.length > 0 && (
        <ul aria-label={say('What changed')} className="m-0 flex min-w-0 list-none flex-col divide-y divide-[var(--ds-hairline-soft)] p-0">
          {receipt.items.map((item) => (
            <ReceiptItemRow key={item.id} item={item} doc={doc} studio={studio} voice={voice} announce={announce} />
          ))}
        </ul>
      )}
      {!!receipt.more && <p className={cn('m-0 text-[12.5px]', MUTED)}>{say(`And ${plural(receipt.more, 'more change')}.`)}</p>}
      {steps.length > 0 && (
        <div className="min-w-0">
          <p className={cn('m-0 mb-1', OVERLINE)}>{say('Steps')}</p>
          <ul aria-label={say('Steps')} className="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0 text-[12.5px] leading-snug">
            {steps.map((step, i) => (
              <li key={`${i}:${step.label}`} className="min-w-0 [overflow-wrap:anywhere]" data-step-ok={step.ok ? 'true' : 'false'}>
                <span className="text-[var(--ds-ink)]">{step.label}</span>
                <span className={MUTED}> · </span>
                <span className={step.ok ? MUTED : TONE_TEXT.warning}>{say(step.ok ? 'Done' : 'Couldn’t finish')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export interface ReceiptRowProps {
  msg: Pick<Msg, 'id'> & { receipt: Receipt };
  studio: Studio;
  voice: Voice;
  /** A phone: the row is 44 px and opens a bottom sheet. Otherwise Details open inline. */
  phone: boolean;
  /** What shares the row (the reply's rating). */
  aside?: React.ReactNode;
}

export const ReceiptRow: React.FC<ReceiptRowProps> = ({ msg, studio, voice, phone, aside }) => {
  const say = (text: string) => plainCopy(text, voice);
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const detailsId = `receipt-${useId().replace(/:/g, '')}`;
  const { changed, failed } = receiptHeadline(msg.receipt);
  const doc = studio.doc;
  if (!doc || (!changed && !failed)) return aside ? <>{aside}</> : null;
  if (onTheLine(msg.receipt))
    return (
      <div className="min-w-0" data-receipt-row={msg.id}>
        <div data-receipt-line="" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 [&>[data-reply-rating=noting]]:basis-full">
          <ReceiptInline receipt={msg.receipt} studio={studio} voice={voice} doc={doc} />
          {aside}
        </div>
      </div>
    );
  const toggle = say(open && !phone ? 'Hide' : 'Details');
  return (
    <div className="min-w-0" data-receipt-row={msg.id}>
      {/* The rating shares the line; while its note is open it takes a full line of its own (as wide as before). */}
      <div data-receipt-line="" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 [&>[data-reply-rating=noting]]:basis-full">
        <button
          ref={rowRef}
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          aria-haspopup={phone ? 'dialog' : undefined}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'group/receipt -ms-1.5 inline-flex min-w-0 max-w-full items-center gap-1.5 px-1.5 text-start text-[12.5px] leading-snug hover:bg-[var(--ds-hover)]',
            RADIUS_CONTROL,
            TRANSITION,
            FOCUS_RING,
            phone ? DENSITY.touch : cn('min-h-7', DENSITY.coarse)
          )}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {changed && <span className="text-[var(--ds-ink)]">{say(changed)}</span>}
            {changed && failed && <span className={MUTED}> · </span>}
            {failed && <span className={TONE_TEXT.warning}>{say(failed)}</span>}
            <span className={MUTED}> · </span>
            <span className={cn(MUTED, 'underline-offset-2 group-hover/receipt:underline')}>{toggle}</span>
          </span>
          {!phone && (
            <ChevronDown
              aria-hidden
              className={cn('size-3.5 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-fast)] motion-reduce:transition-none', open && 'rotate-180')}
            />
          )}
        </button>
        {aside}
      </div>
      {phone ? (
        <BottomSheet open={open} onClose={() => setOpen(false)} label={say('What changed')} title={say('What changed')} anchorRef={rowRef}>
          <div id={detailsId} className="px-4 pb-4">
            <ReceiptDetails receipt={msg.receipt} studio={studio} voice={voice} doc={doc} />
          </div>
        </BottomSheet>
      ) : (
        <Collapse open={open} id={detailsId}>
          <div className={cn('mt-1 max-w-xl border-s border-[var(--ds-hairline)] ps-3', RISE_IN)}>
            <ReceiptDetails receipt={msg.receipt} studio={studio} voice={voice} doc={doc} />
          </div>
        </Collapse>
      )}
    </div>
  );
};
