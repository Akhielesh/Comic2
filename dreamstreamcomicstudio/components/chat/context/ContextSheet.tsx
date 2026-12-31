// The context view: how full the chat is for the model that answers it, what fills it, the summary that stands for the
// older messages, the messages kept word for word, and the two ways to make room. Opened from the ring beside the
// model's name and from the divider in the thread. It reads what the chat already knows: opening it asks nobody.

import React, { useId, useState } from 'react';
import { FoldVertical, Pencil, Pin, RefreshCw, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { percentFull, pagesOf, type ContextPartId } from '../../../shared/context/budget';
import { MAX_SUMMARY_CHARS } from '../../../shared/context/limits';
import type { ContextSummary } from '../../../shared/context/record';
import { chartHue, INK, MUTED, OVERLINE, RADIUS_PILL, TEXT_2XL, TWO_LINE_TEXT, WRAP_TEXT } from '../studioDesign';
import { useFormFactor } from '../../comicstudio/mobile/useFormFactor';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../ds/AlertDialog';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Textarea } from '../../ds/Input';
import { BottomSheet, SideSheet } from '../../ds/sheet';
import { Switch } from '../../ds/Switch';
import { foldJob } from './contextPlan';
import type { ContextViewValue } from './useContextView';

/** The parts in the order they fill the bar: the conversation first, what goes along with every question last. */
const PARTS: readonly { id: ContextPartId; label: string }[] = [
  { id: 'messages', label: 'Messages, word for word' },
  { id: 'summary', label: 'Summary of earlier messages' },
  { id: 'files', label: 'Pictures' },
  { id: 'instructions', label: 'How to answer' },
  { id: 'tools', label: 'Tools it can use' },
  { id: 'memory', label: 'What it knows about you' }
];

const SECTION = 'border-t border-[var(--ds-hairline)] py-5';
const SMALL = 'm-0 text-[length:var(--ds-text-sm)] leading-5';

const Heading: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => <h3 id={id} className={cn('m-0', OVERLINE)}>{children}</h3>;

const Fullness: React.FC<{ view: ContextViewValue }> = ({ view }) => {
  const { reading, modelName } = view;
  const { budget, room, plan } = reading;
  const shown = PARTS.map((part, i) => ({ ...part, tokens: budget.parts[part.id], hue: chartHue('dot', i) })).filter((p) => p.tokens > 0);
  // Over the top, the bar shows the shares of what there is: a bar cannot be more than full.
  const whole = Math.max(budget.room, budget.used);
  const over = budget.state === 'over';
  return (
    <section aria-label="How full this chat is" className="pb-5">
      {/* The view opens here, not on the switch at its foot: the first thing read out is how full the chat is. */}
      <p data-autofocus tabIndex={-1} className={cn('m-0 font-semibold tabular-nums tracking-[-0.01em] outline-none', TEXT_2XL, INK)}>
        {over ? 'More than full' : `${room.assumed ? 'About ' : ''}${percentFull(budget.fraction)}% full`}
      </p>
      <p className={cn(SMALL, 'mt-1', MUTED, WRAP_TEXT)}>
        {over ? 'The oldest messages will be read as a short record.' : `Room left for ${pagesOf(budget.left)}.`}{' '}
        {room.assumed
          ? `Auto picks a model for each message, so this is measured against one that reads ${pagesOf(budget.room)}.`
          : `${modelName || 'This model'} reads ${pagesOf(budget.room)} at once.`}
      </p>
      <div role="img" aria-label={shown.map((p) => `${p.label} ${percentFull(p.tokens / whole)}%`).join(', ')} className={cn('mt-4 flex h-2.5 gap-px overflow-hidden bg-[var(--ds-hairline)]', RADIUS_PILL)}>
        {shown.map((p) => <span key={p.id} className={cn('h-full min-w-0.5', p.hue)} style={{ width: `${(p.tokens / whole) * 100}%` }} />)}
      </div>
      <ul className="m-0 mt-3 grid list-none gap-0.5 p-0">
        {shown.map((p) => (
          <li key={p.id} className="flex min-w-0 items-center gap-2.5 py-1 text-[length:var(--ds-text-sm)] leading-5">
            <span aria-hidden className={cn('size-2.5 shrink-0', RADIUS_PILL, p.hue)} />
            <span className={cn(WRAP_TEXT, 'flex-1', INK)}>{p.label}</span>
            <span className={cn('shrink-0 tabular-nums', MUTED)}>{percentFull(p.tokens / whole)}%</span>
          </li>
        ))}
      </ul>
      {plan.whole ? <p className={cn(SMALL, 'mt-2', MUTED)}>This model has room for the whole chat, so it reads every message and not the summary.</p> : null}
    </section>
  );
};

const LINK = /(https?:\/\/[^\s)\]}>"]+[^\s)\]}>".,;:!?])/;

const Words: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(LINK).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer" className="underline underline-offset-2">{part}</a> : part))}
  </>
);

/** The summary's own small set of marks: headings, points and plain lines. */
const SummaryText: React.FC<{ text: string }> = ({ text }) => (
  <div className={cn('grid gap-1 text-sm leading-6', INK, WRAP_TEXT)}>
    {text.split('\n').map((raw, i) => {
      const line = raw.trim();
      if (!line) return null;
      const heading = /^#{1,4}\s+(.*)$/.exec(line);
      if (heading) return <h4 key={i} className={cn('m-0 pt-2 text-[length:var(--ds-text-sm)] font-semibold leading-5 first:pt-0', MUTED)}>{heading[1]}</h4>;
      const point = /^[-*]\s+(.*)$/.exec(line);
      return point
        ? <p key={i} className="relative m-0 pl-4 before:absolute before:left-1 before:content-['•']"><Words text={point[1]} /></p>
        : <p key={i} className="m-0"><Words text={line} /></p>;
    })}
  </div>
);

const WRITTEN: Record<ContextSummary['madeBy'], string> = {
  model: 'Written by a small model and checked against your messages.',
  extract: 'Picked out of your messages word for word, without a model.',
  person: 'In your own words.'
};

const Summary: React.FC<{ view: ContextViewValue; summary: ContextSummary }> = ({ view, summary }) => {
  const { controls, chatId, state, busy } = view;
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const label = useId();
  const waiting = state === 'busy' || busy;
  const again = () => void controls.again(chatId);
  return (
    <section aria-labelledby={label} className={SECTION}>
      <Heading id={label}>Summary of the first {summary.turns} messages</Heading>
      {draft === null ? (
        <>
          <div className="mt-3"><SummaryText text={summary.text} /></div>
          <p className={cn(SMALL, 'mt-3', MUTED)}>
            {WRITTEN[summary.madeBy]}{summary.connectorData ? ' It holds something from your connected accounts, so it never goes to a free model.' : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={waiting} onClick={() => setDraft(summary.text)}><Pencil aria-hidden className="size-3.5" />Edit</Button>
            <Button size="sm" variant="outline" loading={state === 'busy'} disabled={waiting} onClick={() => (summary.madeBy === 'person' ? setAsking(true) : again())}>
              <RefreshCw aria-hidden className={cn('size-3.5', state === 'busy' && 'hidden')} />Write it again
            </Button>
          </div>
        </>
      ) : (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            controls.edit(chatId, draft);
            setDraft(null);
          }}
        >
          <Textarea aria-label="Summary of earlier messages" value={draft} maxLength={MAX_SUMMARY_CHARS} rows={14} autoFocus onChange={(e) => setDraft(e.target.value)} className="min-h-60 text-base leading-6 sm:text-sm" />
          <p className={cn(SMALL, MUTED)}>The model relies on this for the older messages. Empty it to have them read whole again.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="submit">Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      )}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Write the summary again?</AlertDialogTitle>
            <AlertDialogDescription>It is written from your messages, and replaces the words you changed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep mine</AlertDialogCancel>
            <AlertDialogAction onClick={again}>Write it again</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

const Kept: React.FC<{ view: ContextViewValue }> = ({ view }) => {
  const { reading, pinned, controls, chatId } = view;
  const label = useId();
  const turns = reading.history.filter((t) => pinned.has(t.id));
  return (
    <section aria-labelledby={label} className={SECTION}>
      <Heading id={label}>Kept word for word</Heading>
      {turns.length ? (
        <ul className="m-0 mt-2 grid list-none gap-1 p-0">
          {turns.map((t) => (
            <li key={t.id} className="flex min-w-0 items-center gap-2 py-1">
              <Pin aria-hidden className={cn('size-3.5 shrink-0', MUTED)} />
              <span className={cn('flex-1 text-sm leading-6', TWO_LINE_TEXT, INK)}>
                <span className={MUTED}>{t.role === 'user' ? 'You: ' : 'Answer: '}</span>{t.content.replace(/\s+/g, ' ').trim().slice(0, 240) || 'A file or a card'}
              </span>
              <IconButton label="Stop keeping this message" size="sm" className="-my-0.5" onClick={() => controls.pin(chatId, t.id, false)}><X className="size-4" /></IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn(SMALL, 'mt-2', MUTED)}>Pin any message in the chat, and it stays exactly as it was written when older ones are summed up.</p>
      )}
    </section>
  );
};

const MakeRoom: React.FC<{ view: ContextViewValue }> = ({ view }) => {
  const { reading, state, busy, auto, controls, chatId } = view;
  const job = foldJob(reading, 'asked');
  const id = useId();
  return (
    <section aria-label="Make room" className={cn(SECTION, 'grid grid-cols-1 gap-4')}>
      <div className="flex items-start gap-3">
        <label htmlFor={id} className={cn('flex-1 cursor-pointer text-sm leading-6', INK)}>
          Compact automatically
          <span className={cn('block text-[length:var(--ds-text-sm)] leading-5', MUTED)}>When the chat is nearly full, older messages are summed up after an answer. Each time counts about as much as a short message.</span>
        </label>
        <Switch id={id} checked={auto} onCheckedChange={(on) => controls.setAuto(chatId, on)} className="mt-1" />
      </div>
      <div className="grid grid-cols-1 justify-items-start gap-2">
        <Button variant="outline" loading={state === 'busy'} disabled={!job || busy || state === 'busy'} onClick={() => void controls.compact(chatId)}>
          <FoldVertical aria-hidden className={cn('size-4', state === 'busy' && 'hidden')} />Compact now
        </Button>
        <p aria-live="polite" className={cn(SMALL, MUTED, WRAP_TEXT)}>
          {state === 'busy' ? 'Summing up the older messages.'
            : state === 'failed' ? 'That did not go through. Nothing changed. Try again in a moment.'
              : !job ? 'Nothing to sum up yet. The newest messages always stay whole.'
                : `Sums up ${job.turns.length} older messages and keeps the newest whole. It counts about as much as a short message.`}
        </p>
      </div>
      <p className={cn(SMALL, MUTED)}>Your messages stay in the chat as they are. Only what the model reads gets shorter.</p>
    </section>
  );
};

export const ContextBody: React.FC<{ view: ContextViewValue }> = ({ view }) => (
  <div className="px-4 pb-6 pt-2 sm:px-5">
    <Fullness view={view} />
    {view.reading.valid ? <Summary key={view.reading.valid.summary.at} view={view} summary={view.reading.valid.summary} /> : null}
    <Kept view={view} />
    <MakeRoom view={view} />
  </div>
);

export const ContextSheet: React.FC<{ view: ContextViewValue }> = ({ view }) => {
  const phone = useFormFactor().width < 640;
  const close = () => view.setOpen(false);
  const body = <ContextBody view={view} />;
  return phone ? (
    <BottomSheet open onClose={close} label="Chat context" title="Chat context" detents={['half', 'full']} initialDetent={1}>{body}</BottomSheet>
  ) : (
    <SideSheet open modal onClose={close} label="Chat context" title="Chat context" width={440}>{body}</SideSheet>
  );
};
