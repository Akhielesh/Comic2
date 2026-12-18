// The `model_outage` conversation card (reliability.md §3; models.md §3.6 G/H wording). A provider outage the
// money-safe preflight caught, or a run that failed part-way on an upstream outage, becomes this calm card instead
// of a red error: who isn't serving the model, what wasn't drawn, that the comic stays on its model, a live status
// line with source and time, and the real ways out as buttons (OptionButtons.tsx). Money is mentioned only when
// known: a preflight card ran nothing ("nothing was charged"); a mid-run card says "you weren't charged for it"
// only when the provider reported $0; a card without an origin makes no money claim (options.ts outageFacts).
//
// Live state: the status comes from useModelStatus (one read, a re-read on return while in trouble, Check now), the
// "Wait and retry" from the card itself (card.wait, stamped by the server, so every tab, device and reload agree):
//   ok       → "{Model} is answering again" + Try again now
//   degraded → "{Model} is unsteady" (maybe a half-open probe): the options + Try again now
//   unknown  → "{Model}: no live status right now" (never "answering again"): the options + Try again now
//   down     → "{Model} is paused": the options
// Wait and retry (`outage_wait`, free) asks the server to start the blocked action ONCE, by itself, on the next request
// for this comic that finds the model back (opening it, a message, a paid step), even after this page is closed; a wait
// ends after a day. Nothing here runs on a clock: Check now reads the status once and, when a wait is armed and the model
// reads fine, reads the comic once (that read is the request that starts it). Switching models only ever opens the
// picker (its confirm says consistency can be affected); this card never changes the model.

import React, { useState } from 'react';
import { CheckCircle2, HelpCircle, PauseCircle, RefreshCw } from 'lucide-react';
import type { StudioAction } from '../../../shared/comic/ops';
import type { CardProps } from '../extensions';
import { useCostFormat } from '../conversation/cost';
import { CardShell, GhostButton, cx } from '../conversation/ui';
import { ModelHealthDot } from './ModelHealthDot';
import { OptionButton, type OptionHandlers } from './OptionButtons';
import { blockedWhat, clockTime, modelName, noLiveStatusSentence, outageSentence, recoveredSentence, sourceLine } from './copy';
import { cleanOptions, hiddenWhileWaiting, outageFacts, type OutageCardData, type SwitchOption } from './options';
import { isTrouble, readStatus } from './statusStore';
import { isBack, useModelStatus } from './useModelStatus';

export const OutageCard: React.FC<CardProps<OutageCardData>> = ({ card, studio }) => {
  const status = useModelStatus([card?.modelId]);
  const cost = useCostFormat(studio);
  const [sending, setSending] = useState<'wait' | 'stop' | null>(null);
  const doc = studio.doc;
  if (!card?.modelId) return null;

  const now = Date.now();
  const health = status.byId[card.modelId];
  const name = modelName(card.modelId);
  const wait = card.wait;
  const action = card.blockedAction;
  const facts = outageFacts(card);
  const pageNumber = (id: string) => doc?.pages.find((p) => p.id === id)?.n;
  const what = blockedWhat(action, pageNumber);
  const lowerWhat = what.label.charAt(0).toLowerCase() + what.label.slice(1);
  const waiting = wait?.state === 'waiting';
  const started = wait?.state === 'started';
  // Wait / other route re-send the blocked action: without one there is nothing to re-send, so they are left out; while a
  // wait is armed they are hidden (the same work twice).
  const options = cleanOptions(card.options).filter((o) => (o.kind === 'wait_and_retry' || o.kind === 'other_route' ? !!action && !(waiting && hiddenWhileWaiting(o.kind)) : true));
  const state = health?.state;
  const back = isBack(state);
  const noLive = state === 'unknown';
  const unsteady = state === 'degraded';

  const send = async (next: StudioAction, which: 'wait' | 'stop') => {
    setSending(which);
    try {
      await studio.act(next);
    } finally {
      setSending(null);
    }
  };

  const handlers: OptionHandlers = {
    blockedAction: action,
    onWait: action ? () => void send({ type: 'outage_wait', cardId: card.id }, 'wait') : undefined,
    onRetryNow: action ? () => void studio.act(action) : undefined,
    onSwitch: (option: SwitchOption) => studio.runClientAction({ type: 'open_model_picker', suggest: option.modelId })
  };

  // Check now: one status read; with a wait armed and the model no longer reading as trouble, one comic read too (the
  // request that lets the server start it).
  const checkNow = async () => {
    await status.refresh();
    if (waiting && !isTrouble(readStatus(card.modelId)?.health.state)) await studio.refresh();
  };

  let live: React.ReactNode = null;
  if (started) {
    live = (
      <p className="flex items-start gap-1.5 text-[12.5px] leading-snug text-[var(--ds-ink)]">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-success-text)]" aria-hidden />
        <span>
          {name} answered again, so {lowerWhat} started once{wait?.at ? ` at ${clockTime(wait.at, now)}` : ''}.
        </span>
      </p>
    );
  } else if (wait?.state === 'refused') {
    live = (
      <p className="text-[12.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {what.label} didn&apos;t start by itself.{wait.note ? ` ${wait.note}` : ''}
      </p>
    );
  } else if (wait?.state === 'expired') {
    live = <p className="text-[12.5px] leading-snug text-[var(--ds-ink)]">Stopped waiting after a day, so {lowerWhat} didn&apos;t start. You can try again below.</p>;
  } else if (waiting) {
    live = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-[14rem] text-[12.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          Waiting for {name}. {what.label} will start once, by itself, the next time you open or use this comic after it&apos;s back. You can close this
          page.
        </p>
        <GhostButton size="sm" busy={sending === 'stop'} keepFocusWhileBusy onClick={() => void send({ type: 'outage_wait', cardId: card.id, stop: true }, 'stop')} className="coarse:min-h-11">
          Don&apos;t retry
        </GhostButton>
      </div>
    );
  }

  const title = back ? `${name} is answering again` : noLive ? `${name}: no live status right now` : unsteady ? `${name} is unsteady` : `${name} is paused`;
  const icon = back ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : noLive ? <HelpCircle className="h-4 w-4" aria-hidden /> : <PauseCircle className="h-4 w-4" aria-hidden />;
  const sentence = back
    ? recoveredSentence({ modelId: card.modelId, action, pageNumber, ...facts })
    : noLive
      ? noLiveStatusSentence({ modelId: card.modelId, action, pageNumber, ...facts })
      : outageSentence({ modelId: card.modelId, health, action, pageNumber, doc, ...facts });
  // A run may go now when the model is ok, unsteady (the server lets it through, one probe at a time) or there is
  // no data; never offered while it is paused (the preflight would refuse it again), while a wait is armed, or once it ran.
  const canTryNow = !!action && !!state && state !== 'down' && !waiting && !started;
  const canCheck = !started && (!back || waiting);

  return (
    <CardShell title={title} icon={icon} right={health ? <ModelHealthDot health={health} label={name} now={now} /> : undefined} aria-label={`${name} status`} className="min-w-0">
      <div className="min-w-0 space-y-3" data-card="model_outage">
        <p className="text-[13.5px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">{sentence}</p>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="min-w-0 flex-1 text-[11.5px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">
            Status: {sourceLine(health, now)}
            {waiting ? ' · waits up to a day' : ''}
          </p>
          {canCheck && (
            <GhostButton size="sm" busy={status.checking} keepFocusWhileBusy onClick={() => void checkNow()} className="coarse:min-h-11" data-action="check-now">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Check now
            </GhostButton>
          )}
        </div>

        <div role="status" aria-live="polite" className="min-w-0">
          {live}
        </div>

        {canTryNow && (
          <GhostButton size="sm" onClick={() => void studio.act(action!)} className="coarse:min-h-11">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Try again now
          </GhostButton>
        )}

        {!back && options.length > 0 && !started && (
          <div className={cx('flex min-w-0 flex-wrap gap-2')} role="group" aria-label="Ways to continue">
            {options.map((option, i) => (
              <OptionButton key={`${option.kind}-${i}`} option={option} cost={cost} handlers={handlers} disabled={sending === 'wait' && option.kind === 'wait_and_retry'} />
            ))}
          </div>
        )}
      </div>
    </CardShell>
  );
};

export default OutageCard;
