// What the three structure cards share: the edits planned again on the comic as it is now, what they cost to draw, and
// making them. Free edits save with Undo; a change to a drawn page is made only from a button that shows its price.

import { useMemo } from 'react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { newId } from '../../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../../shared/comic/ops';
import { inverseOps } from '../../../../../shared/comic/undo';
import { youngCreatorOf } from '../../../../../shared/comic/capabilities';
import { composedLayoutsOn } from '../../../../../shared/comic/composition/family';
import { cellsOn } from '../../../../../shared/comic/composition/cells';
import { layoutAudienceOf } from '../../../../../shared/comic/composition/audience';
import { planPlaced, type PlacedEdit, type StructureOptions, type StructureResult } from '../../../../../shared/comic/structure/edit';
import type { StudioController } from '../../../types';
import { actOutcomeOf, mayBeDrawing, unsureWhy, whyNotDrawn } from '../../../actOutcome';
import { useStudioPrices } from '../../../usage/useStudioPrices';
import { pageDrawUsd, studioByok } from '../../../board/boardModel';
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
 * drawing: with no answer it may be running, and its picture belongs to the changed pages.
 */
export async function changeThenDraw(studio: StudioController, doc: ComicDoc, ops: DocOp[], draw: readonly string[], usd: number, label: string): Promise<{ end: DrawEnd; words: string }> {
  const ended = (end: DrawEnd, words = DRAW_WORDS[end]) => ({ end, words });
  const back = inverseOps(doc, ops);
  let saved = true;
  await studio.patch(ops, { label, onFailed: () => (saved = false) });
  // It draws only what saved: a lost save never pays for the old pages.
  if (!saved) return ended('unsaved');
  if (!draw.length) return ended('done');
  const out = actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [...draw], force: true, quotedUsd: usd }));
  if (!out || out.gated || out.ok) return ended(out?.gated ? 'gated' : 'done');
  if (mayBeDrawing(out)) return ended('unknown', `${unsureWhy(out)} ${DRAW_WORDS.unknown}`);
  let putBack = true;
  await studio.patch(back, { undo: false, onFailed: () => (putBack = false) });
  const why = whyNotDrawn(out, youngCreatorOf(studio.caps));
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
}

export function useEdits(studio: StudioController, doc: ComicDoc, edits: readonly PlacedEdit[] | undefined): EditsNow {
  const byok = studioByok(studio, doc);
  const prices = useStudioPrices(studio);
  const cost = useCostFormat(studio);
  const plan = useMemo(() => (edits?.length ? planPlaced(doc, edits, structureOptionsFor(doc, studio.caps)) : null), [doc, edits, studio.caps]);
  const usd = useMemo(() => {
    if (!plan || plan.ok === false || !plan.draw.length) return 0;
    const after = applyOps(doc, plan.ops);
    return plan.draw.reduce((sum, id) => sum + pageDrawUsd(after, id, byok, prices), 0);
  }, [plan, doc, byok, prices]);
  return { plan, usd, price: usd > 0 ? cost.approx(usd) : '', spoken: usd > 0 ? cost.spoken(usd) : '' };
}
