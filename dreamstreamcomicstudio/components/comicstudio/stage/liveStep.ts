// What the next step says while the studio itself is what the comic waits for (shared/comic/workPlan.ts): the offered Book
// card that has no Approve yet, and the cover being drawn. The strip and the line under a phone's comic name say it as the
// card and the board do, never "Waiting for your yes" or "Read and publish". Words only: no stored key or count changes.
// A file of its own: My comics reads stageMarks.tsx and never loads the plan of work.

import type { ComicDoc } from '../../../shared/comic/doc';
import { isBusyLook } from '../../../shared/comic/keptLook';
import { pagesChanged, type StageFacts } from '../../../shared/comic/stage';
import { offerOpen, offerWaits, remainingSteps, type OfferWait } from '../../../shared/comic/workPlan';
import { PAGES_BEING_WRITTEN } from './stageMarks';

const WAIT_STEP: Readonly<Record<OfferWait, string>> = {
  writing: PAGES_BEING_WRITTEN,
  looks: 'Next: pick a look',
  question: 'Next: your answer',
  sheets: 'Drawing characters',
  drawing: 'Drawing a picture'
};

export interface LiveStep {
  /** In the few words a phone's title line has room for. */
  words: string;
  /** The cover is being drawn: the strip says "Drawing", with no next step, as it does for the pages. */
  cover?: boolean;
}

/** The cover is on its way: being drawn, or the last thing left of a run that is going. */
const coverComing = (doc: ComicDoc): boolean => {
  const { status } = doc.cover.render;
  if (status === 'queued' || status === 'rendering') return true;
  const left = doc.workPlan?.status === 'running' ? remainingSteps(doc.workPlan) : [];
  return left.some((s) => s.kind === 'cover') && !left.some((s) => s.kind === 'pages');
};

export const liveStep = (doc: ComicDoc | null | undefined, facts: StageFacts | null, planning = false): LiveStep | null => {
  // An open approval is its own next step ("Check the price").
  if (!doc || doc.gate?.status === 'open') return null;
  if (facts?.next === 'publish' && !pagesChanged(facts) && coverComing(doc)) return { words: 'Drawing your cover', cover: true };
  if (!offerOpen(doc)) return null;
  const wait = offerWaits(doc, { planning });
  if (!wait) return null;
  return { words: wait === 'looks' && doc.style.options.some(isBusyLook) ? 'Drawing your looks' : WAIT_STEP[wait] };
};
