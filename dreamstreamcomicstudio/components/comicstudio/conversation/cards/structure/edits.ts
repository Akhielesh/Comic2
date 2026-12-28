// What the three structure cards share: the edits planned again on the comic as it is now, what they cost to draw, and
// making them. Free edits save with Undo; a change to a drawn page is made only from a button that shows its price.

import { useMemo } from 'react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { newId } from '../../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../../shared/comic/ops';
import { inverseOps } from '../../../../../shared/comic/undo';
import { composedPagesOn } from '../../../../../shared/comic/composition/family';
import { cellsOn } from '../../../../../shared/comic/composition/cells';
import { layoutAudienceOf } from '../../../../../shared/comic/composition/audience';
import { planPlaced, type PlacedEdit, type StructureOptions, type StructureResult } from '../../../../../shared/comic/structure/edit';
import type { StudioController } from '../../../extensions';
import { actOutcomeOf } from '../../../actOutcome';
import { useStudioPrices } from '../../../usage/useStudioPrices';
import { pageDrawUsd, studioByok } from '../../../board/boardModel';
import { useCostFormat } from '../../cost';

/** The planner's options for this person, the same as the server's (server/src/comic/tools/structure.ts). */
export const structureOptionsFor = (doc: ComicDoc, caps: StudioController['caps']): StructureOptions => ({
  composed: composedPagesOn(caps),
  cells: cellsOn(doc, caps),
  kids: layoutAudienceOf(doc, caps),
  ...(caps?.maxPages ? { maxPages: caps.maxPages } : {}),
  now: Date.now(),
  newId
});

/** Make a change, then draw its pages again at the quoted price; a drawing that is refused puts the pages back. */
export async function changeThenDraw(studio: StudioController, doc: ComicDoc, ops: DocOp[], draw: readonly string[], usd: number, label: string): Promise<'done' | 'gated' | 'unsaved' | 'refused'> {
  const back = inverseOps(doc, ops);
  let saved = true;
  await studio.patch(ops, { label, onFailed: () => (saved = false) });
  // It draws only what saved: a lost save never pays for the old pages.
  if (!saved) return 'unsaved';
  if (!draw.length) return 'done';
  const out = actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [...draw], force: true, quotedUsd: usd }));
  if (out?.gated) return 'gated';
  if (out && !out.ok) {
    await studio.patch(back, { undo: false });
    return 'refused';
  }
  return 'done';
}

/** What to say when a change and its drawing ended ('done' needs no words: the pages show it). */
export const DRAW_WORDS: Record<'done' | 'gated' | 'unsaved' | 'refused', string> = {
  done: '',
  gated: 'The pages are changed. The drawing waits for your Approve in the chat.',
  unsaved: 'That didn’t save, so nothing changed and nothing was drawn. Try again.',
  refused: 'The drawing didn’t start, so the pages are back as they were.'
};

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
