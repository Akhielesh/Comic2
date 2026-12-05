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
//   closed    one line: done, replaced by a fresh card (the rest, priced now), Not now, or ended.
//
// Ink only: Approve spends, so no colour sits on it, on a price, or beside either (the Colour layer rule).
// In this person's voice: a young creator reads the studio's words in everyday words (plainCopy: "pictures", never
// "panels"); prices and the creator's own names stay as they are.

import React, { useState } from 'react';
import { Check, CircleSlash, ListChecks } from 'lucide-react';
import type { WorkPlan, WorkPlanCard as WorkPlanCardData, WorkStep } from '../../../../shared/comic/doc';
import { plainCopy } from '../../../../shared/comic/voice';
import { checkpointLabel, checkpointable, isPaidStep, planMaxUsd, planTotalUsd, remainingSteps, stepDetail, stopHeadline } from '../../../../shared/comic/workPlan';
import { cn } from '../../../../lib/utils';
import { Checkbox } from '../../../ds/Checkbox';
import { FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../../chat/studioDesign';
import type { ComicStudioController } from '../../useStudio';
import { useVoice } from '../../voice/useVoice';
import { useCostFormat, type CostFormat } from '../cost';
import { CardShell, GhostButton, PrimaryButton } from '../ui';
import { useAction } from './useAction';

type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'byok' | 'caps'>;

/** The plan this card shows live, or null once it is no longer the comic's plan (or the card is stamped). */
export const livePlanOf = (card: Pick<WorkPlanCardData, 'planId' | 'closed'>, doc: Studio['doc']): WorkPlan | null => {
  const plan = doc?.workPlan;
  return !card.closed && plan && plan.id === card.planId ? plan : null;
};

/** A row's price in this person's terms: "Free", "≈ $0.48" (or "≈2% of your usage"), and the at-most when higher. */
export const stepPriceText = (step: Pick<WorkStep, 'usd' | 'maxUsd'>, cost: CostFormat): string => {
  if (!isPaidStep(step)) return 'Free';
  const max = step.maxUsd && step.maxUsd > step.usd ? step.maxUsd : 0;
  return max ? `${cost.approx(step.usd)}, up to ${cost.exact(max)}` : cost.approx(step.usd);
};

/**
 * A spend button's accessible name: exactly what it shows first, so a voice-control user can say what they see
 * (WCAG 2.5.3 label in name), then what the press covers.
 */
export const spendButtonName = (shown: string, covers: string): string => `${shown}, ${covers}`;

/** The footer's "left": a share for a governed person, an own key's dollars, nothing when nothing reports it. */
export const leftText = (left: WorkPlan['left'] | undefined, cost: CostFormat): string | null => {
  if (!left) return null;
  if (typeof left.pct === 'number' && Number.isFinite(left.pct)) return `${Math.max(0, Math.round(left.pct * 10) / 10)}% of your usage left`;
  if (!cost.governed && typeof left.usd === 'number' && Number.isFinite(left.usd)) return `${cost.exact(left.usd)} left on your key`;
  return null;
};

/** A closed card's one line. */
export const closedText = (closed: NonNullable<WorkPlanCardData['closed']> | 'gone'): string =>
  closed === 'done'
    ? 'Done: every step of this plan ran.'
    : closed === 'declined'
      ? 'Not now. Nothing was spent.'
      : closed === 'ended'
        ? 'Ended. Anything it already made is kept.'
        : 'Replaced by a fresh plan with the rest, priced now.';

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

  if (!plan) {
    const closed = card.closed ?? 'gone';
    return (
      <CardShell aria-label="Plan of work" className="min-w-0 max-w-full">
        <p className={cn('flex items-center gap-2 text-[13px]', MUTED, WRAP_TEXT)}>
          {closed === 'done' ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : <CircleSlash className="h-4 w-4 shrink-0" aria-hidden />}
          {say(closedText(closed))}
        </p>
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
      title="Plan of work"
      icon={<ListChecks className="h-4 w-4" />}
      aria-label="Plan of work"
      tabIndex={waits ? -1 : undefined}
      data-approval-open={waits}
      className={waits ? cn('min-w-0 max-w-full', FOCUS_RING) : 'min-w-0 max-w-full'}
    >
      {stopLine && <p className={cn('mb-2 text-[12.5px] font-semibold leading-snug', INK, WRAP_TEXT)}>{say(stopLine)}</p>}
      {offered && <p className={cn('mb-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('One Approve runs every step in order. Nothing starts until you approve.')}</p>}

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

      {offered ? (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <PrimaryButton
            className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
            busy={isPending('approve')}
            disabled={deciding}
            aria-label={spendButtonName(approveShown, 'the whole plan of work')}
            onClick={approve}
          >
            {approveShown}
          </PrimaryButton>
          <GhostButton className="tap-target" busy={isPending('decline')} disabled={deciding} onClick={() => void run('decline', { type: 'decline_work_plan', planId: plan.id })}>
            Not now
          </GhostButton>
        </div>
      ) : plan.status === 'running' ? (
        <p className={cn('mt-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('Approved and running, one step after another. Stop pauses it.')}</p>
      ) : plan.status === 'paused' ? (
        <>
          <p className={cn('mt-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{say('Resume carries on under the same approval. End plan stops here and keeps what it made.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
              busy={isPending('resume')}
              disabled={deciding}
              aria-label={spendButtonName(resumeShown, restUsd > 0 ? 'what is left of the plan of work' : 'the plan of work')}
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
