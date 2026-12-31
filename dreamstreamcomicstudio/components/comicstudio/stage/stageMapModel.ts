// The stage map's words (SH-C2): the five SH-A stages as rows, each done, current (now), next or later, with what is
// left in it and one target that goes there. Pure, from the same StageFacts the strip and the lists read, so the map
// never says something the strip does not (the ticks and the current stage are the view's, so a look that waits to be
// picked is not ticked here either). Targets only navigate: the current stage's is its next step (the label and
// place of "Next: …"), every other stage's opens the tab it is worked in. No price, no action.

import { COMIC_STAGES, STAGE_LABEL, STAGE_PLACE, notCurrentWords, stageView, type ComicStage, type StageFacts, type StagePlace } from '../../../shared/comic/stage';

export type StageMapState = 'done' | 'current' | 'next' | 'later';

export interface StageMapRow {
  stage: ComicStage;
  label: string;
  state: StageMapState;
  /** "Done", "Now", "Next", "Later" (the published comic's last stage reads "Published"). */
  stateWord: string;
  /** What is left in the stage: "6 pages to draw · 2 drawing now", "Nothing left". */
  left: string;
  target: { label: string; place: StagePlace };
  /**
   * The row whose target is the comic's next step: the current stage's, or the published comic's Publish ("Read your
   * comic", "Publish your changes"). The map opens with focus on it.
   */
  leads: boolean;
  /** The row as one sentence, for a screen reader: "Draw, now. 6 pages to draw, 2 drawing now." */
  sentence: string;
}

const STATE_WORD: Readonly<Record<StageMapState, string>> = { done: 'Done', current: 'Now', next: 'Next', later: 'Later' };

const OPEN_TAB: Readonly<Record<(typeof STAGE_PLACE)[ComicStage], string>> = {
  story: 'Open Story',
  style: 'Open Look',
  pages: 'Open Pages',
  read: 'Open Read'
};

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const NOTHING_LEFT = 'Nothing left';

const leftIn = (stage: ComicStage, done: boolean, at: ComicStage, complete: boolean, facts: StageFacts): string => {
  switch (stage) {
    case 'story':
      return done ? NOTHING_LEFT : 'No story yet';
    case 'style':
      if (done) return NOTHING_LEFT;
      return facts.looks > 0 ? `${plural(facts.looks, 'look')} to compare` : 'No look chosen yet';
    case 'plan':
      if (done) return NOTHING_LEFT;
      if (!facts.pages) return 'No pages planned yet';
      return facts.planned < facts.pages ? `${plural(facts.pages - facts.planned, 'page')} to plan` : 'The plan is ready to review';
    case 'draw': {
      // Every page drawn, but not all of them current: a changed page, a redraw running or failed (the strip's words).
      if (done) {
        const notCurrent = notCurrentWords(facts);
        if (!notCurrent.length) return NOTHING_LEFT;
        return notCurrent.length === 1 && facts.outOfDate ? `${plural(facts.outOfDate, 'page')} changed` : notCurrent.join(' · ');
      }
      if (!facts.pages) return 'Nothing to draw yet';
      const parts = [
        `${plural(facts.pages - facts.drawn, 'page')} to draw`,
        facts.drawing ? `${facts.drawing} drawing now` : '',
        facts.withheld ? `${facts.withheld} withheld` : '',
        facts.failed ? `${facts.failed} failed` : '',
        ...notCurrentWords(facts)
      ];
      return parts.filter(Boolean).join(' · ');
    }
    default:
      if (complete) return facts.next === 'update_published' ? 'Changes not published yet' : NOTHING_LEFT;
      // Live, with a stage before it open again (a page added after publishing): the new work is not out yet.
      if (done) return 'Live · new pages not published yet';
      if (at !== 'publish') return facts.stage === 'publish' ? 'Publish once the look is picked' : 'Publish once the pages are drawn';
      if (facts.paused) return 'Paused for review';
      // In the order it is done: the run, the changed pages, the cover, then publishing.
      if (facts.next === 'watch_drawing') return 'Publish once the pages are drawn';
      if (facts.outOfDate > 0) return 'Publish once the changed pages are redrawn';
      return facts.cover === 'todo' ? 'The cover is left to make' : 'Ready to publish';
  }
};

/** The five rows, in stage order. */
export function stageMapRows(facts: StageFacts): StageMapRow[] {
  const view = stageView(facts);
  const done = new Set(view.steps.filter((s) => s.done).map((s) => s.stage));
  const at = COMIC_STAGES.indexOf(view.stage);
  const next = view.complete ? undefined : COMIC_STAGES.slice(at + 1).find((s) => !done.has(s));
  return COMIC_STAGES.map((stage) => {
    const isDone = done.has(stage);
    const state: StageMapState = isDone ? 'done' : stage === view.stage ? 'current' : stage === next ? 'next' : 'later';
    // The current stage goes to its next step; so does the published comic's last one ("Read your comic", "Publish your
    // changes"). Every other stage opens its tab.
    const leads = state === 'current' || (view.complete && stage === 'publish');
    const target = leads ? { label: view.next.label, place: view.next.place } : { label: OPEN_TAB[STAGE_PLACE[stage]], place: STAGE_PLACE[stage] as StagePlace };
    const stateWord = view.complete && stage === 'publish' ? 'Published' : STATE_WORD[state];
    // A handmade book's story is on its Book bench: the current Story or Style row says where its words are (the strip's
    // own words, "Words to check"), never "No story yet".
    const benchWords = state === 'current' && view.next.place === 'bench' && (stage === 'story' || stage === 'style');
    const left = benchWords ? view.progress : leftIn(stage, isDone, view.stage, view.complete, facts);
    const label = STAGE_LABEL[stage];
    return { stage, label, state, stateWord, left, target, leads, sentence: `${label}, ${stateWord.toLowerCase()}. ${left.split(' · ').join(', ')}.` };
  });
}
