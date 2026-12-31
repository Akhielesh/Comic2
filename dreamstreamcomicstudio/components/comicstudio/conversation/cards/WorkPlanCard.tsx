// "work_plan" card (docs/features/live-agent.md § Plan of work): work of two or more steps, offered as one ordered
// stepper the creator approves once. The server then runs every step itself (server/src/comic/workPlan.ts); this card
// follows the LIVE plan (doc.workPlan) while it is this card's plan, and reads its own rows once it is not.
//
//   offered   each row with Free or its price (a governed person reads a share of their usage, never $), a "Show me
//             first" checkpoint under each paid row after the first, the total (and the at-most total when the writer's
//             repair passes could cost more) with what is left, then Approve (ink) and Not now;
//   running   the rows tick off as they finish (the running row is a still ink dot: the ActivityLine above the
//             composer, "Step 2 of 4 · Drawing pages", is the run's one live mark) and its Stop pauses the run;
//   paused    why it paused (Stop, a restart, the budget, a step that failed), then Resume (ink, priced: what is left,
//             sent as its quote) and End plan. The card is the paused plan's one durable home: it stays live under any later message.
//             A checkpoint, a grown plan, moved prices or a short balance close this card as replaced and post a
//             fresh one with the rest, priced now, its headline saying why;
//   closed    one line: done, replaced by a newer price, Not now, or ended.
// While a book is offered it is the Book card instead (simple/BookCard.tsx).
//
// Ink only: Approve spends, so no colour sits on it, on a price, or beside either (the Colour layer rule).
// In this person's voice: a young creator reads the studio's words in everyday words (plainCopy: "pictures", never
// "panels"); prices and the creator's own names stay as they are.

import React, { useState } from 'react';
import { BookOpen, Check, CircleSlash, ListChecks } from 'lucide-react';
import type { WorkPlan, WorkPlanCard as WorkPlanCardData, WorkStep } from '../../../../shared/comic/doc';
import { bookComplete } from '../../../../shared/comic/finish';
import { plainCopy } from '../../../../shared/comic/voice';
import { checkpointLabel, checkpointable, isPaidStep, OFFER_WAIT_WORDS, offerWaits, planMaxUsd, planTotalUsd, remainingSteps, stepDetail, stopHeadline } from '../../../../shared/comic/workPlan';
import { cn } from '../../../../lib/utils';
import { Checkbox } from '../../../ds/Checkbox';
import { FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../../chat/studioDesign';
import type { ComicStudioController } from '../../useStudio';
import { useVoice } from '../../voice/useVoice';
import { BookCard } from '../../simple/BookCard';
import { useCostFormat } from '../cost';
import { CardShell, GhostButton, PrimaryButton } from '../ui';
import { useAction } from './useAction';
import { leftText, spendButtonName, stepPriceText } from './workPlanWords';

// The Book card's pickers patch the comic (Look, Length, Characters), undo a pick and open a page; the stepper only acts.
type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'byok' | 'caps' | 'patch' | 'undo' | 'canUndo' | 'urlFor' | 'openPage' | 'writingPages' | 'setTab'>;

/** The plan this card shows live, or null once it is no longer the comic's plan (or the card is stamped). */
export const livePlanOf = (card: Pick<WorkPlanCardData, 'planId' | 'closed'>, doc: Studio['doc']): WorkPlan | null => {
  const plan = doc?.workPlan;
  return !card.closed && plan && plan.id === card.planId ? plan : null;
};

export { leftText, spendButtonName, stepPriceText };

/** The comic's last offer was answered "Not now", and there is still something to draw: the card can come back. */
export const canShowBookAgain = (card: Pick<WorkPlanCardData, 'planId'>, doc: Studio['doc']): boolean =>
  !!doc && !doc.handmade && doc.workPlan?.id === card.planId && doc.workPlan.status === 'declined' && !bookComplete(doc);

/** "Show my book": the same offer again, priced now, on a card of its own. Free, and nothing is spent by it. */
export const ShowMyBook: React.FC<{ studio: Pick<Studio, 'act'> }> = ({ studio }) => {
  const { run, isPending } = useAction(studio.act);
  return (
    <GhostButton size="sm" className="tap-target" busy={isPending('book')} onClick={() => void run('book', { type: 'offer_book' })}>
      Show my book
    </GhostButton>
  );
};

/** A closed card's one line. */
export const closedText = (closed: NonNullable<WorkPlanCardData['closed']> | 'gone'): string =>
  closed === 'done'
    ? 'Done. Every step ran.'
    : closed === 'declined'
      ? 'Not now. Nothing was spent.'
      : closed === 'ended'
        ? 'Ended. Anything it already made is kept.'
        : 'A newer price replaced this one.';

const RowMark: React.FC<{ step: WorkStep; index: number }> = ({ step, index }) => {
  const base = cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums', HAIRLINE);
  if (step.status === 'done') {
    return (
      <span className={cn(base, 'bg-[var(--ds-surface-strong)]', INK)} aria-hidden>
        <Check className="h-3 w-3" />
      </span>
    );
  }
  if (step.status === 'running') {
    // Still, not spinning: the ActivityLine above the composer is the run's one live mark.
    return (
      <span className={cn(base, INK)} aria-hidden>
        <span className="h-2 w-2 rounded-full bg-[var(--ds-ink)]" />
      </span>
    );
  }
  return (
    <span className={cn(base, MUTED)} aria-hidden>
      {index + 1}
    </span>
  );
};

const STATUS_WORDS: Record<WorkStep['status'], string> = { todo: 'to do', running: 'running now', done: 'done', failed: 'did not finish' };

export const WorkPlanCard: React.FC<{ card: WorkPlanCardData; studio: Studio }> = ({ card, studio }) => {
  const doc = studio.doc;
  const cost = useCostFormat(studio);
  const { voice } = useVoice(studio);
  const say = (text: string) => plainCopy(text, voice);
  const { run, isPending } = useAction(studio.act);
  const plan = livePlanOf(card, doc);
  const steps = plan ? plan.steps : Array.isArray(card.steps) ? card.steps : [];
  const offered = plan?.status === 'proposed';
  // The card waits on the person while it is offered (Approve) or paused (Resume): the strip's next step lands on it.
  const waits = offered || plan?.status === 'paused';
  // The checkpoints the creator ticked on this card (a fresh card carries the ones they kept from the last).
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(steps.filter((s) => s.checkpoint).map((s) => s.id)));
  if (!doc || !card || typeof card.planId !== 'string') return null;

  // The comic's one offer: while it waits it is the Book card (free Look, Length and Characters pickers, what is in the
  // book, one Approve); running, paused and closed it is this stepper, in book words.
  if (plan && offered && plan.kind === 'book') return <BookCard plan={plan} studio={studio} />;

  if (!plan) {
    const closed = card.closed ?? 'gone';
    return (
      <CardShell aria-label={card.kind === 'book' ? 'Your book' : 'What happens next'} className="min-w-0 max-w-full">
        <p className={cn('flex items-center gap-2 text-[13px]', MUTED, WRAP_TEXT)}>
          {closed === 'done' ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : <CircleSlash className="h-4 w-4 shrink-0" aria-hidden />}
          {say(closedText(closed))}
        </p>
        {canShowBookAgain(card, doc) ? (
          <div className="mt-2">
            <ShowMyBook studio={studio} />
          </div>
        ) : null}
      </CardShell>
    );
  }

  const total = planTotalUsd(steps);
  const max = planMaxUsd(steps);
  const left = leftText(plan.left, cost);
  const deciding = isPending('approve') || isPending('decline') || isPending('resume') || isPending('end');
  // What Resume carries on with: the rows not done yet, at their approved quotes. Resume sends it as its quote, so a rest
  // that grew since this card read it keeps the plan paused until the card shows the true one.
  const restUsd = planTotalUsd(remainingSteps({ steps }));
  // New character pictures or the pages are being made: approving now would draw from the old ones, so it waits (the
  // server refuses it too) and is back by itself.
  const wait = offered ? offerWaits(doc, { planning: !!studio.writingPages }) : null;
  const stopLine = plan.stop && (offered || plan.status === 'paused') ? stopHeadline(plan.stop.reason) : null;
  const approveShown = `Approve · ${cost.approx(total)}`;
  const resumeShown = restUsd > 0 ? `Resume · ${cost.approx(restUsd)}` : 'Resume';
  const approve = () =>
    void run('approve', {
      type: 'approve_work_plan',
      planId: plan.id,
      quotedUsd: total,
      ...(ticked.size ? { checkpoints: steps.filter((s) => ticked.has(s.id)).map((s) => s.id) } : {})
    });
  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <CardShell
      title={plan.kind === 'book' ? 'Your book' : 'What happens next'}
      icon={plan.kind === 'book' ? <BookOpen className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
      aria-label={plan.kind === 'book' ? 'Your book' : 'What happens next'}
      tabIndex={waits ? -1 : undefined}
      data-approval-open={waits}
      className={waits ? cn('min-w-0 max-w-full', FOCUS_RING) : 'min-w-0 max-w-full'}
    >
      {stopLine && <p className={cn('mb-2 text-[12.5px] font-semibold leading-snug', INK, WRAP_TEXT)}>{say(stopLine)}</p>}
      {offered && <p className={cn('mb-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('Approve once and I do every step in order. Nothing starts until you approve.')}</p>}

      <ol className="min-w-0 space-y-2.5" aria-label="Steps">
        {steps.map((step, i) => {
          const detail = stepDetail(step);
          const canCheck = offered && checkpointable({ steps }, step);
          return (
            <li key={step.id} className="min-w-0" aria-current={step.status === 'running' ? 'step' : undefined}>
              <div className="flex min-w-0 items-start gap-2.5">
                <RowMark step={step} index={i} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className={cn('text-[13px] font-medium leading-5', INK, WRAP_TEXT)}>
                      {say(step.label)}
                      <span className="sr-only">{`, ${STATUS_WORDS[step.status] ?? 'to do'}`}</span>
                    </span>
                    {/* Never narrower than its words beside the label, never wider than the row: a share of the usage with
                        its at-most ("≈0.4% of your usage, up to ≈1.3% of your usage") wraps on its own line on a phone. */}
                    <span className={cn('max-w-full shrink-0 text-[12.5px] tabular-nums leading-5', isPaidStep(step) ? INK : MUTED)} data-testid="work-step-price">
                      {stepPriceText(step, cost)}
                    </span>
                  </div>
                  {detail && <p className={cn('text-[11.5px] leading-4', MUTED, WRAP_TEXT)}>{say(detail)}</p>}
                  {canCheck && (
                    <div className="mt-1.5">
                      <Checkbox
                        label={say(checkpointLabel({ steps }, step))}
                        checked={ticked.has(step.id)}
                        disabled={deciding}
                        onCheckedChange={(on) => toggle(step.id, on)}
                        className="text-[12.5px]"
                      />
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className={cn('mt-3.5 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t pt-3', 'border-[var(--ds-hairline)]')}>
        <span className={OVERLINE}>Total</span>
        <span className={cn('text-right text-[14px] font-semibold tabular-nums', INK)} data-testid="work-plan-total">
          {cost.approx(total)}
          {max > total && <span className={cn('ml-1 text-[12px] font-normal', MUTED)}>{`(at most ${cost.exact(max)})`}</span>}
        </span>
        {left && (
          <span className={cn('basis-full text-right text-[12px]', MUTED)} data-testid="work-plan-left">
            {left}
          </span>
        )}
      </div>

      {wait ? (
        <p className={cn('mt-3 text-[12.5px] leading-snug', INK, WRAP_TEXT)} data-book-waits={wait}>
          {say(OFFER_WAIT_WORDS[wait])}
        </p>
      ) : offered ? (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <PrimaryButton
            className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
            busy={isPending('approve')}
            disabled={deciding}
            aria-label={spendButtonName(approveShown, 'every step')}
            data-book-approve
            onClick={approve}
          >
            {approveShown}
          </PrimaryButton>
          <GhostButton className="tap-target" busy={isPending('decline')} disabled={deciding} onClick={() => void run('decline', { type: 'decline_work_plan', planId: plan.id })}>
            Not now
          </GhostButton>
        </div>
      ) : plan.status === 'running' ? (
        <p className={cn('mt-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('One step after another. Stop pauses it.')}</p>
      ) : plan.status === 'paused' ? (
        <>
          <p className={cn('mt-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('Resume carries on from here. End plan stops and keeps what is drawn.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
              busy={isPending('resume')}
              // While the pages are written again, what is left of this plan is for the old ones (the server refuses it too).
              disabled={deciding || !!studio.writingPages}
              aria-label={spendButtonName(resumeShown, restUsd > 0 ? 'what is left' : 'every step')}
              onClick={() => void run('resume', { type: 'resume_work_plan', planId: plan.id, quotedUsd: restUsd })}
            >
              {resumeShown}
            </PrimaryButton>
            <GhostButton className="tap-target" busy={isPending('end')} disabled={deciding} onClick={() => void run('end', { type: 'decline_work_plan', planId: plan.id })}>
              End plan
            </GhostButton>
          </div>
        </>
      ) : null}
    </CardShell>
  );
};
