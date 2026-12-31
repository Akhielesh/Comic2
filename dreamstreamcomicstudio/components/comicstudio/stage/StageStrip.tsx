// The stage strip under the studio header (SH-A): the comic's five stages (Story, Look, Pages, Draw, Publish), and one
// line that says where it stands and the next step. Ink only: the current stage is the heavier ink, a done stage gets a
// check, the rest are muted; no hue, no spark, no price. Every stage and the next step only navigate (a board tab, the
// approval or the draft in the conversation, the composer, or the Share sheet), so nothing here can start a paid step.
// The words come from shared/comic/stage.ts, the same ones the lists read from the saved summary.
//
// Two layouts:
//  - from 768 px: the five named stages, then the status and the "Next: …" button, then the stage map's button (SH-C2),
//    in one row under the header;
//  - below (a narrow split, the first screen of a book-posture foldable, and phones): one 44 px row holding a stage
//    button that shows the five stages as marks (a check when done, a heavier ink dot for the current one, a ring for
//    the rest) and the status as one button whose second line is the next step. The marks open the stage map (a bottom
//    sheet on phones): each stage by name, what is left in it, and a way there; choosing one, or Escape, closes it and
//    focus comes back to the marks. One control for the stages, so the row stays one next step. On a phone the shell
//    puts this row at the top of the board's scrolling panel rather than under the header, so it adds no fixed chrome
//    and scrolls away with the work.
// In the one-row layout this strip is the studio's one status surface: an open approval takes the place of the status and
// the next step (`gate`: the board's own banner, so its price, its budget warning and its double-approve guards are the
// same everywhere) while the conversation, where its card is, is out of sight. With the conversation on screen
// (`chatShown`) the card there is the one place to say yes: the next step reads "Waiting for your yes in the chat" and a
// tap brings that card into view. The board puts its own tools in the row (`toolsRef`) instead of a heading above the
// pages.
// Nothing is said twice in the row: the word goes when it is the bold stage's own name ("Look", then only "4 looks to
// compare"). While pages draw there is nothing to do next, so the row names the run alone; its count stands beside it only
// where the chat, whose line above the message box counts the pages, is out of sight.
// A finished book has no stages left to show: at rest (published, nothing to do) there is no strip at all, and the word is
// under the comic's name (ComicStudio.tsx); with something to do (changes to publish, a page drawing again) it is one
// line with that step, no ticks and no map.
// The marks are SVG in the text colour, so they keep their shapes in forced colours (high contrast). Coarse pointers get
// 44 px targets everywhere. The strip hides while the on-screen keyboard is up, like the tab bar.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { lowerFirst, stageFacts, stageView, type StagePlace } from '../../../shared/comic/stage';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT, FOCUS_RING, MUTED } from '../../chat/studioDesign';
import type { FormFactor } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import { liveStep } from './liveStep';
import { StageMapButton } from './StageMap';
import { bookAtRest, bookFinished, isRunning, PLACE_HINT, StageMarks, PAGES_BEING_WRITTEN, waitsForYes, YES_WAITS_IN_CHAT } from './stageMarks';

/** From this width the named stages and the status share one row. */
export const STAGE_STRIP_ONE_ROW_MIN = 768;
/** Under this width an open approval takes the named stages' room: they fold to their marks. */
const GATE_NAMED_STAGES_MIN = 1100;

/** Whether the strip is one row under the header here (the shell then shows the open approval in it). */
export const stageStripOneRow = (ff: Pick<FormFactor, 'layout' | 'width' | 'segments'>): boolean =>
  !(ff.layout === 'dual-screen' && ff.segments.axis === 'horizontal' && ff.segments.hinge) && ff.width >= STAGE_STRIP_ONE_ROW_MIN;

export interface StageStripProps {
  doc: ComicDoc;
  /** The server's own "changes not published" (the owner's publication view), when the studio has it. */
  behind?: boolean;
  /** A young creator is reading (stage.ts StageOptions.young): the credit step reads their words. */
  young?: boolean;
  /** The pages are being written right now (stage.ts StageOptions.planning). */
  planning?: boolean;
  /** Open where a stage, or the next step, is worked. */
  onGo: (place: StagePlace) => void;
  /** The open approval, in the one-row layout and with the conversation hidden: it stands where the next step does. */
  gate?: React.ReactNode;
  /** The conversation is on screen: a card that waits for a yes is there, so the strip only points at it. */
  chatShown?: boolean;
  /** Where the board on screen puts its tools in the row (it portals them in). */
  toolsRef?: React.Ref<HTMLDivElement>;
}

export function StageStrip({ doc, behind, young, planning, onGo, gate, chatShown = false, toolsRef }: StageStripProps) {
  const ff = useFormFactor();
  const facts = useMemo(() => stageFacts(doc, { behind, young, planning }), [doc, behind, young, planning]);
  const view = useMemo(() => stageView(facts), [facts]);
  const live = useMemo(() => liveStep(doc, facts, planning), [doc, facts, planning]);
  const hintId = useId();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const hinge = ff.layout === 'dual-screen' && ff.segments.axis === 'horizontal' ? ff.segments.hinge : undefined;
  const oneRow = stageStripOneRow(ff);
  const finished = bookFinished(facts);
  const marksOnly = !!gate && !finished && ff.width < GATE_NAMED_STAGES_MIN;
  const current = view.steps.find((s) => s.current) ?? view.steps[view.steps.length - 1];
  const running = isRunning(view.next.key) || !!live?.cover;
  // "All pages drawn" is what published means, so beside "publish your changes" the word is enough. A run beside the chat
  // is counted in the chat.
  const wordOnly = (finished && view.next.key === 'update_published') || (running && chatShown);
  const word = running ? 'Drawing' : view.word;
  // The named stages are in the row and the bold one already says the word.
  const wordSaid = oneRow && !marksOnly && !finished && word === current.label;
  /** Where the comic stands, as it shows here. */
  const status = [wordSaid ? '' : word, wordOnly ? '' : view.progress].filter(Boolean).join(' · ');
  // The next step in words, one sentence for the button, its name and the spoken line. None while a run draws.
  const nextText = running ? '' : live?.words ?? (planning && view.next.key === 'follow_planning' ? PAGES_BEING_WRITTEN : chatShown && waitsForYes(view.next.key) ? YES_WAITS_IN_CHAT : `Next: ${lowerFirst(view.next.label)}`);

  // A polite word when the stage itself changes (never on each page drawn: the run's own card speaks for those).
  const stageKey = `${view.stage}:${view.complete}`;
  const lastStage = useRef(stageKey);
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (lastStage.current === stageKey) return;
    lastStage.current = stageKey;
    setSaid(nextText ? `${word}. ${nextText}.` : `${word}.`);
  }, [stageKey, word, nextText]);

  if (!gate && bookAtRest(facts)) return null;

  const move = (event: React.KeyboardEvent) => {
    const at = buttons.current.findIndex((b) => b === event.target);
    if (at < 0) return;
    const last = view.steps.length - 1;
    const to =
      event.key === 'ArrowRight' ? Math.min(last, at + 1)
      : event.key === 'ArrowLeft' ? Math.max(0, at - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (to < 0) return;
    event.preventDefault();
    buttons.current[to]?.focus();
  };

  const target = 'h-8 coarse:h-11';
  const steps = oneRow && (
    <ol className="m-0 flex min-w-0 shrink-0 list-none items-center gap-1 p-0" onKeyDown={move}>
      {view.steps.map((step, i) => (
        <li key={step.stage} className="flex min-w-0 items-center">
          {i > 0 && <span aria-hidden className="h-px w-3 shrink bg-[var(--ds-hairline)]" />}
          <button
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            onClick={() => onGo(step.place)}
            aria-current={step.current ? 'step' : undefined}
            data-stage={step.stage}
            data-stage-state={step.current ? 'current' : step.done ? 'done' : 'upcoming'}
            className={cn(
              'inline-flex min-w-11 shrink-0 items-center justify-center gap-1 rounded-[var(--ds-radius-control)] px-1.5 text-[12px] hover:bg-[var(--ds-hover)]',
              target,
              FOCUS_RING,
              step.current ? 'font-semibold text-[var(--ds-ink)]' : step.done ? 'text-[var(--ds-ink)]' : MUTED
            )}
          >
            {step.done && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            <span>{step.label}</span>
            {step.done && <span className="sr-only">, done</span>}
          </button>
        </li>
      ))}
    </ol>
  );

  // In one row the status may shorten with an ellipsis (it is not a control's label; its title has every word). In the
  // compact row it is the button's label, so it wraps rather than cut a word.
  const summary = (
    <span className={cn('max-w-full tabular-nums', oneRow && CLIP_TEXT)} title={oneRow ? status : undefined}>
      {!wordSaid && <span className="font-medium text-[var(--ds-ink)]">{word}</span>}
      {!wordOnly && (
        <span className={MUTED}>
          {!wordSaid && ' · '}
          {view.progress}
        </span>
      )}
    </span>
  );
  const nextWords = (
    <>
      <span className={oneRow ? CLIP_TEXT : undefined}>{nextText}</span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
    </>
  );
  const hint = (
    <span id={hintId} hidden>
      {PLACE_HINT[view.next.place]}
    </span>
  );
  const doneCount = view.steps.filter((s) => s.done).length;

  const marks = (className?: string) => (
    <StageMapButton facts={facts} onGo={onGo} label={`Stages: ${current.label}, ${doneCount} of ${view.steps.length} done`} align="start" className={className}>
      <StageMarks steps={view.steps} />
    </StageMapButton>
  );

  return (
    <nav
      aria-label="Comic stages"
      data-stage-strip={oneRow ? 'row' : 'compact'}
      // Hidden while the on-screen keyboard is up, like the tab bar, so typing keeps the conversation's room.
      className={cn('shrink-0 border-b border-[var(--ds-hairline-soft)] [html.kb-open_&]:hidden', oneRow ? 'px-3' : 'px-4')}
      style={hinge ? { maxWidth: Math.max(0, hinge.start - 6) } : undefined}
    >
      {oneRow ? (
        <div className="group/strip flex min-w-0 items-center gap-3">
          {marksOnly ? marks('h-8 min-w-8 coarse:h-11 coarse:min-w-11') : !finished && steps}
          {(marksOnly || !finished) && <span aria-hidden className="h-4 w-px shrink-0 bg-[var(--ds-hairline)]" />}
          {gate ? (
            <div className="min-w-0 flex-1" data-stage-gate>
              {gate}
            </div>
          ) : (
          <p className="m-0 flex min-w-0 flex-1 items-center gap-2 text-[12px]" data-stage-status>
            {summary}
            {nextText && (
              <>
                <button
                  type="button"
                  onClick={() => onGo(view.next.place)}
                  aria-describedby={hintId}
                  data-stage-next={view.next.key}
                  className={cn(
                    'inline-flex max-w-full shrink-0 items-center gap-1 rounded-[var(--ds-radius-control)] px-1.5 font-medium text-[var(--ds-ink)] underline-offset-2 hover:underline',
                    // The Pages tab's draw button is in the row: a step worked on that tab is said once, there. Any other
                    // step (a plan of work, a question, a top-up) is somewhere else, so its way there always shows.
                    view.next.place === 'pages' && 'group-has-[[data-draws-next]]/strip:hidden',
                    target,
                    FOCUS_RING
                  )}
                >
                  {nextWords}
                </button>
                {hint}
              </>
            )}
          </p>
          )}
          <div ref={toolsRef} className="flex shrink-0 items-center gap-2 empty:hidden" data-stage-tools />
          {!marksOnly && !finished && <StageMapButton facts={facts} onGo={onGo} />}
        </div>
      ) : (
        <div className="flex min-h-11 min-w-0 items-center gap-2" data-stage-status>
          {/* The marks: where the comic stands at a glance, and the way into the stage map. */}
          {!finished && marks()}
          <button
            type="button"
            onClick={() => onGo(view.next.place)}
            // The two lines it shows, as one sentence (the visible words, in order).
            aria-label={nextText ? `${status} · ${nextText}` : status}
            aria-describedby={hintId}
            data-stage-next={view.next.key}
            className={cn('flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center rounded-[var(--ds-radius-control)] px-1.5 text-left text-[12px] leading-4 hover:bg-[var(--ds-hover)]', FOCUS_RING)}
          >
            {summary}
            {/* A space between the two lines (a flex column draws none), so their words stay apart and the visible
                label stays inside the name (label in name). */}
            {nextText && ' '}
            {nextText && <span className="inline-flex max-w-full items-center gap-1 font-medium text-[var(--ds-ink)]">{nextWords}</span>}
          </button>
          {hint}
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </nav>
  );
}
