import React, { useMemo, useState } from 'react';
import type { LearningPathArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds';
import { Slider } from '../../ds/Slider';
import { Icon } from '../../icons';
import { ChatMarkdown } from '../ChatMarkdown';
import { FOCUS_RING, HOVER_ROW, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { Glance, GlanceMeta, LinkGroup, Surface, SurfaceBody, safeHref, useCardFrame, useCompact, useLinked, useWidgetView } from './kit';
import { AskButton, CardHead, Trail, WordButton, type TrailStop } from './learn/parts';
import { KIND, finishDay, loadDone, loadPace, minutesText, pathState, saveDone, savePace, whyNext, type DoneSteps, type PathStep } from './learn/pathLogic';
import { dayName, midSentence, useNow } from './liveWords';
import './learn/learn.css';

// A study plan someone walks along.
//  - compact: what is next, how long it takes and why, opened or started in place, over the way as a trail.
//  - detailed: the whole way as one rail. Every step opens where it stands: the lesson to read, or the quiz, the cards
//    and the exercise, which the chat makes. The minutes a day set the day it is done.
// What is ticked off stays in this browser (learn/pathLogic.ts).

const partWords = (n: number): string => `${n} part${n === 1 ? '' : 's'}`;

const OpenLink: React.FC<{ href: string }> = ({ href }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={cn('inline-flex min-h-8 items-center gap-1 font-medium underline decoration-[var(--ds-faint)] underline-offset-2 can-hover:hover:decoration-current coarse:min-h-11', WIDGET_BODY, FOCUS_RING)}>
    {new URL(href).hostname.replace(/^www\./, '')}
    <Icon name="arrow-up-right" size={16} />
  </a>
);

/** What one step has: the lesson, a link, and the press that starts it. */
const StepBody: React.FC<{ step: PathStep; done: boolean; onDone: () => void; primary?: boolean; lesson?: boolean }> = ({ step, done, onDone, primary = false, lesson = true }) => {
  const { ask, said } = useAskChat();
  const href = safeHref(step.url);
  return (
    <div className="grid gap-2">
      {lesson && step.content ? <ChatMarkdown text={step.content} className="learn-lesson" /> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {step.prompt ? <Button size="sm" variant={primary || !step.content ? 'default' : 'outline'} onClick={() => ask(step.prompt!)}>{said ?? KIND[step.kind]?.go ?? 'Start it in the chat'}</Button> : null}
        {href ? <OpenLink href={href} /> : null}
        {done || step.prompt ? <WordButton icon={done ? 'undo' : 'check'} onClick={onDone}>{done ? 'Not done after all' : 'I have done it'}</WordButton> : <Button size="sm" variant="outline" onClick={onDone}>{step.kind === 'read' ? 'I have read it' : 'I have done it'}</Button>}
      </div>
    </div>
  );
};

/** One stop on the rail. */
const StepRow: React.FC<{ step: PathStep; doneAt: number | undefined; here: boolean; last: boolean; open: boolean; onOpen: () => void; onDone: () => void; now: number }> = ({ step, doneAt, here, last, open, onOpen, onDone, now }) => {
  const link = useLinked(step.id);
  const done = doneAt !== undefined;
  const kind = KIND[step.kind] ?? KIND.read;
  return (
    <li className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3" {...link.bind}>
      {last ? null : <span aria-hidden="true" className={cn('absolute bottom-[-0.375rem] start-[0.8125rem] top-9 w-0.5 rounded-full transition-colors duration-[var(--ds-motion-slow)] motion-reduce:transition-none', done ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-hairline)]')} />}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${step.title}, done`}
        onClick={onDone}
        className={cn('mt-1.5 flex size-7 items-center justify-center rounded-full border coarse:-m-1 coarse:mt-0.5 coarse:size-9', TRANSITION, FOCUS_RING, done ? 'border-[var(--ds-ink)] bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : here ? 'border-2 border-[var(--ds-ink)] text-[var(--ds-ink)]' : 'border-[var(--ds-hairline)] text-[var(--ds-muted)] can-hover:hover:border-[var(--ds-ink)] can-hover:hover:text-[var(--ds-ink)]')}
      >
        <Icon name={done ? 'check' : kind.icon} size={16} className={done ? 'ds-pop' : undefined} />
      </button>
      <div className="min-w-0">
        <button type="button" aria-expanded={open} onClick={onOpen} className={cn('-mx-2 flex w-[calc(100%+1rem)] flex-col gap-x-3 px-2 py-2 text-left [@container_glance_(min-width:26rem)]:flex-row [@container_glance_(min-width:26rem)]:items-baseline coarse:min-h-11', HOVER_ROW, link.on && 'bg-[var(--ds-hover)]', FOCUS_RING)}>
          <span className={cn('min-w-0 flex-1', WIDGET_BODY, here && 'font-semibold')}>{step.title}</span>
          <span className={cn('shrink-0 tabular-nums', WIDGET_LABEL)}>{[kind.say, done && doneAt ? midSentence(dayName(new Date(doneAt).toISOString(), now)) : step.minutes ? minutesText(step.minutes) : ''].filter(Boolean).join(', ')}</span>
        </button>
        <Collapse open={open}>
          <div className="pb-3 pt-1">
            {step.why ? <p className={cn('m-0 mb-2', WIDGET_LABEL)}>{step.why}</p> : null}
            <StepBody step={step} done={done} onDone={onDone} />
          </div>
        </Collapse>
      </div>
    </li>
  );
};

export const LearningPathCard: React.FC<{ data: LearningPathArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const now = useNow(60_000);
  const modules = useMemo(() => (data.modules ?? []).filter((m) => m?.steps?.length), [data.modules]);
  const [done, setDone] = useWidgetView<DoneSteps>('done', useMemo(() => loadDone(data.id), [data.id]));
  const [pace, setPace] = useWidgetView<number>('pace', useMemo(() => loadPace(data.id), [data.id]));
  const [open, setOpen] = useWidgetView<string | null>('open', null);
  const [reading, setReading] = useState(false);
  const state = pathState(modules, done);
  const { steps, next, doneCount, minutesLeft } = state;
  if (!steps.length) return null;

  const tick = (id: string) => {
    const change = { ...done };
    if (id in change) delete change[id];
    else change[id] = Date.now();
    setDone(change);
    saveDone(data.id, change);
    setReading(false);
    if (open === id) setOpen(null);
  };
  const stops: TrailStop[] = steps.map((s) => ({ id: s.id, label: `${s.title}, ${s.id in done ? 'done' : s === next ? 'next' : 'still to come'}`, state: s.id in done ? 'done' : s === next ? 'next' : 'open', weight: s.minutes ?? 15 }));
  const trail = (onPick?: (i: number) => void) => <Trail stops={stops} onPick={onPick} label={`${doneCount} of ${steps.length} steps done`} />;
  const left = minutesLeft === null ? `${steps.length - doneCount} step${steps.length - doneCount === 1 ? '' : 's'} left` : `${minutesText(minutesLeft)} left`;

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="grid gap-2.5">
              {next ? (
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className={cn('m-0', WIDGET_LEAD)}><span className="font-semibold">{next.title}</span></p>
                    <p className={cn('m-0', WIDGET_LABEL)}>{[`${doneCount ? 'Next' : 'First'}, ${KIND[next.kind]?.say.toLowerCase() ?? 'a step'}`, next.minutes ? minutesText(next.minutes) : ''].filter(Boolean).join(', ')}. {whyNext(next, state)}</p>
                  </div>
                  {next.content ? <Button size="sm" aria-expanded={reading} onClick={() => setReading(!reading)}>{reading ? 'Close' : 'Open the lesson'}</Button> : <StepStart step={next} />}
                </div>
              ) : (
                <p className={cn('m-0 flex items-start gap-2', WIDGET_LEAD)}><Icon name="certificate" size={20} className={STATUS_INK.healthy} />All {steps.length} steps done. That was {data.title}.</p>
              )}
              {next && reading ? <div className={cn('ds-fade-in')}><StepBody step={next} done={false} onDone={() => tick(next.id)} primary /></div> : null}
              {trail()}
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <GlanceMeta items={[next ? data.title : null, next ? `${doneCount} of ${steps.length} steps` : null, next && minutesLeft !== null ? left : null]} />
                {next && !next.content ? <WordButton icon="check" onClick={() => tick(next.id)}>I have done it</WordButton> : showAll && next ? <WordButton onClick={showAll}>See the whole plan</WordButton> : null}
              </div>
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );

  const end = minutesLeft ? finishDay(minutesLeft, pace, now) : null;
  const total = steps.some((s) => s.minutes === null) ? null : steps.reduce((n, s) => n + (s.minutes ?? 0), 0);
  const level = data.level ? data.level.replace(/^./, (c) => c.toUpperCase()) : null;
  return (
    <Surface>
      <CardHead title={data.title} sub={[level, partWords(modules.length), total ? minutesText(total) : `${steps.length} steps`, doneCount ? left : ''].filter(Boolean).join(', ')} />
      <SurfaceBody>
        <LinkGroup>
          <Glance><div className="grid gap-4">
            {data.description ? <p className={cn('m-0', WIDGET_BODY)}>{data.description}</p> : null}
            {trail((i) => {
              setOpen(steps[i].id);
            })}
            {next ? null : (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className={cn('m-0 flex items-start gap-2', WIDGET_LEAD)}><Icon name="certificate" size={20} className={STATUS_INK.healthy} />All {steps.length} steps done.</p>
                <AskButton icon="arrow-right" text={`I finished the study plan “${data.title}”. What should I learn next, and can you test me on all of it once?`}>What comes next?</AskButton>
              </div>
            )}
            {end ? (
              <div className="grid items-center gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <div>
                  <p className={cn('m-0', WIDGET_LEAD)}>With <span className="font-semibold tabular-nums">{pace} minutes a day</span> you finish <span className="font-semibold">{midSentence(dayName(end.at, now))}</span>.</p>
                  <p className={cn('m-0', WIDGET_LABEL)}>{end.days === 1 ? 'That is one sitting.' : `That is ${end.days} days of study, today included.`}</p>
                </div>
                <div className="grid gap-1">
                  <Slider aria-label="Minutes a day" min={10} max={90} step={5} value={pace} onValueChange={(v) => { setPace(v); savePace(data.id, v); }} valueText={(v) => `${v} minutes a day, done ${midSentence(dayName(finishDay(minutesLeft ?? 0, v, now).at, now))}`} />
                  <AskButton icon="calendar-add" text={`Put ${pace} minutes a day for “${data.title}” in my calendar, from today until ${dayName(end.at, now)}. Show me the times first.`}>Put it in my calendar</AskButton>
                </div>
              </div>
            ) : null}
            {modules.map((m) => {
              const own = steps.filter((s) => s.module === m);
              const n = own.filter((s) => s.id in done).length;
              const min = own.some((s) => s.minutes === null) ? null : own.reduce((x, s) => x + (s.minutes ?? 0), 0);
              return (
                <section key={m.id} aria-label={m.title}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <h4 className={cn('m-0', WIDGET_TITLE)}>{m.title}</h4>
                    <span className={cn('tabular-nums', WIDGET_LABEL)}><span className={WIDGET_VALUE}>{n}</span> of {own.length} done{min ? `, ${minutesText(min)}` : ''}</span>
                  </div>
                  {m.summary ? <p className={cn('m-0', WIDGET_LABEL)}>{m.summary}</p> : null}
                  <ol className="m-0 mt-1.5 grid list-none gap-0.5 p-0">
                    {own.map((s, i) => <StepRow key={s.id} step={s} doneAt={done[s.id]} here={s === next} last={i === own.length - 1} open={open === s.id || (open === null && s === next)} onOpen={() => setOpen(open === s.id || (open === null && s === next) ? '' : s.id)} onDone={() => tick(s.id)} now={now} />)}
                  </ol>
                </section>
              );
            })}
            {data.outcomes?.length ? (
              <div className="border-t border-[var(--ds-hairline-soft)] pt-3">
                <p className={cn('m-0', WIDGET_LABEL)}>{next ? 'At the end you can' : 'You can now'}</p>
                <ul className="m-0 mt-1 grid list-none gap-1 p-0">
                  {data.outcomes.map((o) => <li key={o} className={cn('flex items-start gap-2', WIDGET_BODY)}><Icon name={next ? 'target' : 'check'} size={16} className="mt-0.5 text-[var(--ds-muted)]" />{o.charAt(0).toLowerCase() + o.slice(1)}</li>)}
                </ul>
              </div>
            ) : null}
          </div></Glance>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};

/** The next step when there is nothing to read here: the chat makes it, or it opens elsewhere. */
const StepStart: React.FC<{ step: PathStep }> = ({ step }) => {
  const { ask, said } = useAskChat();
  const href = safeHref(step.url);
  if (step.prompt) return <Button size="sm" onClick={() => ask(step.prompt!)}>{said ?? KIND[step.kind]?.go ?? 'Start it'}</Button>;
  if (href) return <OpenLink href={href} />;
  return <AskButton text={`Help me with this step of my study plan: ${step.title}`}>Ask for help with it</AskButton>;
};
