// What the stage strip (SH-A), My comics' cards (SH-B), the side panel (SH-C1) and the stage map (SH-C2) share: where
// each place is, in words (a next step's or a target's description), one stage drawn as a mark, and the five marks as
// one row (the one row every surface draws, so a change to the marks reaches them all). Ink only; the marks are SVG in
// the text colour, so they keep their shapes in forced colours (high contrast).

import React from 'react';
import { Check } from 'lucide-react';
import { COMIC_STAGES, lowerFirst, type StageFacts, type StageNextKey, type StagePlace, type StageStep } from '../../../shared/comic/stage';
import { cn } from '../../../lib/utils';
import { MUTED } from '../../chat/studioDesign';

/** Where each place is, in words: the next step's description (the side panel and the stage map read it too). */
export const PLACE_HINT: Readonly<Record<StagePlace, string>> = {
  story: 'Opens the Story tab',
  style: 'Opens the Look tab',
  pages: 'Opens the Pages tab',
  read: 'Opens the Read tab',
  approval: 'Shows the approval in the conversation',
  draft: 'Shows the Director’s draft in the conversation',
  composer: 'Opens the message box',
  share: 'Opens the Share sheet',
  bench: 'Opens the handmade book'
};

/**
 * The next step is the person's yes on a card in the conversation: the price of a start, or a plan of work. Where that
 * card is on screen, the frame around the chat only points at it (one place to say yes, and one price).
 */
export const waitsForYes = (key: StageNextKey): boolean => key === 'review_estimate' || key === 'review_work_plan';
/** What the frame says then: in the stage strip beside the chat, and in short under the comic's name on a phone. */
export const YES_WAITS_IN_CHAT = 'Waiting for your yes in the chat';
export const YES_WAITS = 'Waiting for your yes';
/** While the pages are being written nothing waits for the person. */
export const PAGES_BEING_WRITTEN = 'Writing your pages';
/** A run is drawing pages: there is nothing to do but watch, so the strip names the run and offers no next step. */
export const isRunning = (key: StageNextKey): boolean => key === 'watch_drawing';

/** The step in the few words a phone's title line has room for (20 letters, the app's larger text included); any other keeps its own words. */
const SHORT_STEP: Readonly<Partial<Record<StageNextKey, string>>> = {
  tell_story: 'Next: your idea',
  answer_director: 'Next: your answer',
  top_up: 'Next: keep drawing',
  resume_work_plan: 'Next: keep going',
  resume_draft: 'Next: keep going',
  follow_planning: 'Next: follow along',
  review_plan: 'Next: check the plan',
  read: 'Next: read it',
  watch_drawing: 'Drawing your pages',
  review_withheld: 'Next: check a page',
  review_failed: 'Next: check a page',
  update_published: 'Next: publish again',
  see_paused: 'Next: why it paused',
  add_photos: 'Next: add the pages',
  see_cast: 'Next: the characters',
  check_words: 'Next: the words',
  make_storyboard: 'Next: the storyboard',
  review_storyboard: 'Next: the storyboard'
};
/** Steps whose key has more than one label: the shorter words go by the label. */
const SHORT_LABEL: Readonly<Record<string, string>> = {
  'Redraw the changed pages': 'Next: redraw pages',
  'Redraw the changed page': 'Next: redraw a page',
  'Read and publish': 'Next: read it',
  'Draw page 1 first': 'Next: draw page 1'
};
/** The line under a phone's comic name. */
export const phoneStep = (next: { key: StageNextKey; label: string }, writing = false): string =>
  writing && next.key === 'follow_planning' ? PAGES_BEING_WRITTEN : waitsForYes(next.key) ? YES_WAITS : (SHORT_LABEL[next.label] ?? SHORT_STEP[next.key] ?? `Next: ${lowerFirst(next.label)}`);

/**
 * The count on the Board tab (a phone's bar and rail, and the board's own Pages tab): pages with a picture, of all, and only
 * while it says something nothing else does: pages are missing, and none is on its way (a run is counted beside Stop, and
 * the phone's tab pulses). Null when there is nothing to count.
 */
export const pagesDrawnBadge = (facts: StageFacts): { drawn: number; pages: number } | null =>
  facts.drawn < facts.pages && !isDrawing(facts) ? { drawn: facts.drawn, pages: facts.pages } : null;
/** Pages are being drawn: some are queued or drawing, or a plan of work is on its way to them. */
export const isDrawing = (facts: StageFacts): boolean => facts.drawing + (facts.redrawing ?? 0) > 0 || isRunning(facts.next);

/** Drawn and published: the five stages have nothing left to say, so nothing on the screen ticks them off again. */
export const bookFinished = (facts: Pick<StageFacts, 'done'>): boolean => facts.done.length === COMIC_STAGES.length;
/**
 * Finished, and nothing asks for the person: "Published" stands once, under the comic's name, and the strip and the side
 * panel give their room back to the book.
 */
export const bookAtRest = (facts: Pick<StageFacts, 'done' | 'next'>): boolean => bookFinished(facts) && facts.next === 'read';

/** One stage as a mark: a check when done, a filled dot when current, a ring otherwise. */
export const StageMark = ({ done, current }: { done: boolean; current: boolean }) =>
  done ? (
    <Check className="h-2.5 w-2.5" strokeWidth={current ? 3.5 : 2.5} />
  ) : (
    <svg viewBox="0 0 8 8" className="h-2 w-2" focusable="false">
      {current ? <circle cx="4" cy="4" r="4" fill="currentColor" /> : <circle cx="4" cy="4" r="3.5" fill="none" stroke="currentColor" strokeWidth="1" />}
    </svg>
  );

/**
 * A comic's five stages as marks: a check when done, a filled dot for the current stage, a ring for the rest. Ink only
 * and decorative: the words beside it carry the meaning. Nothing for a book with every stage done: five ticks beside
 * "Published" only say it again.
 */
export function StageMarks({ steps, className }: { steps: readonly StageStep[]; className?: string }) {
  if (steps.every((s) => s.done)) return null;
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center gap-0.5', className)} data-stage-marks>
      {steps.map((step) => (
        <span
          key={step.stage}
          data-stage-mark={step.done ? 'done' : step.current ? 'current' : 'upcoming'}
          className={cn('flex h-2.5 w-2.5 items-center justify-center', step.done || step.current ? 'text-[var(--ds-ink)]' : MUTED)}
        >
          <StageMark done={step.done} current={step.current} />
        </span>
      ))}
    </span>
  );
}
