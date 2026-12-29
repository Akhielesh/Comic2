// What the three structure cards share: the edits planned again on the comic as it is now, what they cost to draw, and
// making them. Free edits save with Undo; a change to a drawn page is made only from a button that shows its price.
// An Undo here is proven like a receipt's: it is offered only while it takes back the change and nothing newer.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { newId } from '../../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../../shared/comic/ops';
import { buildReceipt, receiptItemState, type ReceiptCommit, type ReceiptEditState, type ReceiptItem } from '../../../../../shared/comic/receipt';
import { youngCreatorOf } from '../../../../../shared/comic/capabilities';
import { composedLayoutsOn } from '../../../../../shared/comic/composition/family';
import { cellsOn } from '../../../../../shared/comic/composition/cells';
import { layoutAudienceOf } from '../../../../../shared/comic/composition/audience';
import { planPlaced, type PlacedEdit, type StructureOptions, type StructureResult } from '../../../../../shared/comic/structure/edit';
import type { StudioController } from '../../../types';
import { actOutcomeOf, mayBeDrawing, unsureWhy, whyNotDrawn } from '../../../actOutcome';
import { useStudioPrices } from '../../../usage/useStudioPrices';
import { estimateDraw, pagesForIds, studioByok } from '../../../board/boardModel';
import { useCostFormat } from '../../cost';

/** The planner's options for this person, the same as the server's (server/src/comic/tools/structure.ts). */
export const structureOptionsFor = (doc: ComicDoc, caps: StudioController['caps']): StructureOptions => ({
  composed: composedLayoutsOn(caps),
  cells: cellsOn(doc, caps),
  kids: layoutAudienceOf(doc, caps),
  ...(caps?.maxPages ? { maxPages: caps.maxPages } : {}),
  now: Date.now(),
  newId
});

/** Why a change that is still in place has no Undo right now. */
export const UNDO_WORDS = {
  changed: 'You changed these pages since, so this can’t be undone on its own.',
  waiting: 'One of these pages is drawing. You can undo this when it lands.'
} as const;

type Step = Pick<ReceiptCommit, 'before' | 'ops'>;

/** What a card changed, in one or more steps, as the one receipt item that takes all of it back. None when there is
 *  nothing to take back. */
export const changeItem = (steps: readonly Step[]): ReceiptItem | undefined => {
  const last = steps[steps.length - 1];
  const item = last && buildReceipt({ commits: steps.map((s) => ({ ...s, structure: 'The change' })), doc: applyOps(last.before, last.ops), unsaved: true })?.items[0];
  return item?.undoable ? item : undefined;
};

export interface MadeChange {
  /** 'live': Undo takes back this card's change and nothing else. Null: there is nothing of it to undo. */
  state: Extract<ReceiptEditState, 'live' | 'changed' | 'waiting'> | null;
  /** A change was made here. It joins the one before it while that one can still be undone. */
  made: (step: Step) => void;
  /** Takes it back. False when that didn't save. */
  undo: (label: string) => Promise<boolean>;
}

/** The Undo of what a card itself changed, read against the comic as it is now. `onBack`: it was taken back, from here
 *  or with the studio's own Undo. */
export function useMadeChange(studio: StudioController, doc: ComicDoc, onBack?: () => void): MadeChange {
  const [steps, setSteps] = useState<readonly Step[]>([]);
  const pressing = useRef(false);
  const item = useMemo(() => changeItem(steps), [steps]);
  const state = useMemo(() => (item ? receiptItemState(doc, item) : null), [doc, item]);
  const gone = () => {
    setSteps([]);
    onBack?.();
  };
  useEffect(() => {
    if (state === 'undone' && !pressing.current) gone();
    // Only when the state turns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return {
    state: state === 'live' || state === 'changed' || state === 'waiting' ? state : null,
    made: (step) => setSteps((was) => (state === 'live' ? [...was, step] : [step])),
    undo: async (label) => {
      // Read again at the press: something may have changed since it last drew.
      if (!item?.undo || !studio.doc || receiptItemState(studio.doc, item) !== 'live') return true;
      let saved = true;
      pressing.current = true;
      try {
        await studio.patch(item.undo, { label, onFailed: () => (saved = false) });
      } finally {
        pressing.current = false;
      }
      if (saved) gone();
      return saved;
    }
  };
}

/** How a change and its drawing ended. 'unknown': no answer came, so the drawing may be running and the change stays. */
export type DrawEnd = 'done' | 'gated' | 'unsaved' | 'refused' | 'unknown';

/** What to say when a change and its drawing ended ('done' needs no words: the pages show it). */
export const DRAW_WORDS: Record<DrawEnd, string> = {
  done: '',
  gated: 'The pages are changed. The drawing waits for your Approve in the chat.',
  unsaved: 'That didn’t save, so nothing changed and nothing was drawn. Try again.',
  refused: 'The drawing didn’t start, so the pages are back as they were.',
  unknown: 'The drawing may still be running. It shows here when it lands.'
};

/** The change is made and its drawing is approved: the card asks for nothing more. */
export const drawAnswered = (end: DrawEnd): boolean => end === 'done' || end === 'gated' || end === 'unknown';

/**
 * Make a change, then draw its pages again at the quoted price. The pages go back only when the server said no to the
 * drawing: with no answer it may be running, and its picture belongs to the changed pages. `latest` reads the comic at
 * that moment: pages the person has changed again meanwhile keep what they have.
 */
export async function changeThenDraw(studio: StudioController, doc: ComicDoc, ops: DocOp[], draw: readonly string[], usd: number, label: string, latest?: () => ComicDoc): Promise<{ end: DrawEnd; words: string }> {
  const ended = (end: DrawEnd, words = DRAW_WORDS[end]) => ({ end, words });
  const change = changeItem([{ before: doc, ops }]);
  let saved = true;
  await studio.patch(ops, { label, onFailed: () => (saved = false) });
  // It draws only what saved: a lost save never pays for the old pages.
  if (!saved) return ended('unsaved');
  if (!draw.length) return ended('done');
  const out = actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [...draw], force: true, quotedUsd: usd }));
  if (!out || out.gated || out.ok) return ended(out?.gated ? 'gated' : 'done');
  if (mayBeDrawing(out)) return ended('unknown', `${unsureWhy(out)} ${DRAW_WORDS.unknown}`);
  const why = whyNotDrawn(out, youngCreatorOf(studio.caps));
  const state = change ? receiptItemState(latest?.() ?? applyOps(doc, ops), change) : 'changed';
  if (!change?.undo || state === 'changed' || state === 'waiting')
    return ended('refused', `${why || 'The drawing didn’t start.'} ${state === 'waiting' ? 'One of these pages is drawing' : 'You changed these pages meanwhile'}, so they keep the change.`);
  let putBack = true;
  await studio.patch(change.undo, { undo: false, onFailed: () => (putBack = false) });
  if (!putBack) return ended('refused', `${why || 'The drawing didn’t start.'} The pages kept the change. Undo puts them back.`);
  return ended('refused', why ? `${why} The pages are back as they were.` : undefined);
}

export interface EditsNow {
  /** The edits on the comic as it is now; null when they no longer apply. */
  plan: StructureResult | null;
  /** What drawing the changed pages again costs (0: free). */
  usd: number;
  /** "≈$0.04" or a share of the usage; empty when free. */
  price: string;
  spoken: string;
  /** The comic at this moment, for a step that waited for the server (changeThenDraw). */
  latest: () => ComicDoc;
}

export function useEdits(studio: StudioController, doc: ComicDoc, edits: readonly PlacedEdit[] | undefined): EditsNow {
  const byok = studioByok(studio, doc);
  const prices = useStudioPrices(studio);
  const cost = useCostFormat(studio);
  const live = useRef(doc);
  live.current = doc;
  const latest = useCallback(() => live.current, []);
  const plan = useMemo(() => (edits?.length ? planPlaced(doc, edits, structureOptionsFor(doc, studio.caps)) : null), [doc, edits, studio.caps]);
  const usd = useMemo(() => {
    if (!plan || plan.ok === false || !plan.draw.length) return 0;
    const after = applyOps(doc, plan.ops);
    // One quote for the whole drawing, as the server prices and runs it: a character sheet two pages share counts once.
    return estimateDraw(after, pagesForIds(after, plan.draw), byok, prices).estimate.usd;
  }, [plan, doc, byok, prices]);
  return { plan, usd, price: usd > 0 ? cost.approx(usd) : '', spoken: usd > 0 ? cost.spoken(usd) : '', latest };
}
