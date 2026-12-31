import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GoalMilestone, GoalTrackerArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Checkbox } from '../../ds/Checkbox';
import { IconButton } from '../../ds/IconButton';
import { Input } from '../../ds/Input';
import { Icon } from '../../icons';
import { chartHue, FADE_IN, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE } from '../studioDesign';
import { Expandable, Glance, LinkGroup, PeekLine, Surface, SurfaceBody, useCompact, useLinked, useWidgetView } from './kit';
import { dateText, GoalLine } from './learn/GoalLine';
import { actualOf, amount, dayNumber, daysText, isMoney, loadGoal, localDay, NO_ENTRY, paceOf, planAt, planOf, saveGoal, withReading, withTold, type GoalEntry, type GoalPlan, type Pace } from './learn/goalLogic';
import { AskButton, CardHead, Trail, WordButton } from './learn/parts';
import { useNow } from './liveWords';

// A goal: the plan as a line, what was written down against it, how far ahead or behind that is in days, and what is
// next. What one ticks and writes down stays on this device.

const sentence = (plan: GoalPlan, pace: Pace, unit: string | undefined, today: number): React.ReactNode => {
  if (plan.by === 'steps') {
    const count = `${pace.value} of ${plan.target} steps done`;
    if (pace.state === 'there') return 'All steps are done.';
    if (pace.state === 'behind') return `${count}, the plan had ${pace.planned} by now.`;
    return pace.state === 'ahead' ? `${count}, more than the ${pace.planned} the plan had by now.` : `${count}, as planned.`;
  }
  const have = amount(pace.value, unit);
  if (pace.state === 'there') return `You are at ${have}. That is the goal.`;
  const when = pace.day < today - 9 ? `, last written down ${dateText(pace.day, today)}` : '';
  if (pace.state === 'on') return `${have}, right on the plan${when}.`;
  return `${have}, ${daysText(pace.days)} ${pace.state === 'ahead' ? 'ahead of' : 'behind'} the plan${when}.`;
};
const outlook = (plan: GoalPlan, pace: Pace, unit: string | undefined, today: number): string | null => {
  if (pace.reach === null) return null;
  const off = plan.last - pace.reach;
  const against = Math.abs(off) <= 3 ? 'right on time' : `${daysText(off)} ${off > 0 ? 'early' : 'late'}`;
  return `At this pace you reach ${amount(plan.target, unit)} around ${dateText(pace.reach, today)}, ${against}.`;
};

const StepRow: React.FC<{ m: GoalMilestone; at?: number; today: number; unit?: string; onToggle: (on: boolean) => void }> = ({ m, at, today, unit, onToggle }) => {
  const link = useLinked(m.id);
  const due = dayNumber(m.due);
  const done = at !== undefined;
  const late = !done && due !== null && due < today;
  const when = done ? (at ? `done ${dateText(dayNumber(localDay(at))!, today)}` : 'done') : due === null ? null : late ? `was due ${dateText(due, today)}` : due === today ? 'today' : `by ${dateText(due, today)}`;
  return (
    <li {...link.bind} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-1.5 coarse:items-center transition-opacity duration-[var(--ds-motion-fast)] motion-reduce:transition-none', link.dim && 'opacity-60')}>
      <Checkbox checked={done} onCheckedChange={(on) => onToggle(on === true)} label={<span className={cn('transition-colors duration-[var(--ds-motion-medium)]', done && 'text-[var(--ds-muted)]')}>{m.title}</span>} description={[m.value !== undefined && !m.title.includes(String(m.value)) ? amount(m.value, unit) : null, m.notes].filter(Boolean).join('. ') || undefined} />
      {when ? <span className={cn('pt-px text-right tabular-nums', WIDGET_LABEL_SIZE, late ? STATUS_INK.attention : 'text-[var(--ds-muted)]')}>{when}</span> : null}
    </li>
  );
};

/** A number and a day, written down. Enter saves. */
const Write: React.FC<{ label: string; unit?: string; today: number; onSave: (value: number, day: string) => void; onClose?: () => void }> = ({ label, unit, today, onSave, onClose }) => {
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const todayIso = localDay(Date.now());
  const [day, setDay] = useState(todayIso);
  const value = /\d/.test(text) ? Number(text.replace(/\s/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')) : NaN;
  const bad = text.trim() !== '' && !Number.isFinite(value);
  const late = (dayNumber(day) ?? 0) > today;
  useEffect(() => {
    if (onClose) box.current?.focus();
  }, [onClose]);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!Number.isFinite(value) || late || dayNumber(day) === null) return;
        onSave(value, day);
        setText('');
      }}
    >
      <span className="flex min-w-32 flex-1 items-center gap-2">
        <Input ref={box} inputMode="decimal" autoComplete="off" aria-label={`${label}${unit ? `, in ${unit}` : ''}`} aria-invalid={bad || undefined} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} />
        {unit ? <span className={cn('shrink-0', WIDGET_LABEL)}>{unit}</span> : null}
      </span>
      <Input type="date" className="w-40 shrink-0" aria-label="The day" value={day} max={todayIso} onChange={(e) => setDay(e.target.value)} />
      <Button type="submit" className="shrink-0" disabled={!Number.isFinite(value) || late || dayNumber(day) === null}>Write it down</Button>
      {bad ? <p role="alert" className={cn('m-0 basis-full', WIDGET_CAPTION)}>Only a number, please.</p> : null}
    </form>
  );
};

export const GoalTracker: React.FC<{ data: GoalTrackerArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useNow(60_000);
  const today = dayNumber(localDay(now))!;
  const milestones = useMemo(() => (data?.milestones ?? []).filter((m) => m?.id && m.title), [data?.milestones]);
  const [entry, setEntry] = useWidgetView<GoalEntry>('goal', useMemo(() => (data ? withTold(loadGoal(data.id ?? ''), data) : NO_ENTRY), [data]));
  const [writing, setWriting] = useWidgetView<boolean>('writing', false);
  const plan = useMemo(() => (data ? planOf({ ...data, milestones }) : null), [data, milestones]);
  const actual = useMemo(() => (plan ? actualOf(plan, entry, today) : []), [plan, entry, today]);
  if (!data?.title) return null;

  const unit = data.metric?.unit;
  const change = (next: (e: GoalEntry) => GoalEntry) =>
    setEntry((e) => {
      const after = next(e);
      saveGoal(data.id, after);
      return after;
    });
  const tick = (id: string, on: boolean) =>
    change((e) => {
      const { [id]: _gone, ...rest } = e.done;
      return { ...e, done: on ? { ...rest, [id]: Date.now() } : rest };
    });
  /** A reading also ticks the milestones it has reached. */
  const write = (value: number, day: string) => {
    const { start, target } = data.metric ?? {};
    const down = typeof start === 'number' && typeof target === 'number' && target < start;
    change((e) => {
      const done = { ...e.done };
      for (const m of milestones) if (typeof m.value === 'number' && !(m.id in done) && (down ? value <= m.value : value >= m.value)) done[m.id] = new Date(`${day}T12:00:00`).getTime();
      return { ...e, done, log: withReading(e.log, { day, value }) };
    });
    setWriting(false);
  };

  const pace = plan ? paceOf(plan, entry, today) : null;
  const total = milestones.length;
  const count = milestones.filter((m) => m.id in entry.done).length;
  const next = milestones.find((m) => !(m.id in entry.done));
  const counts = !!data.metric && (data.metric.start !== undefined || data.metric.target !== undefined);
  const due = dayNumber(next?.due);
  const doneIds = new Set(Object.keys(entry.done));
  // Money keeps to the ink: colour never stands beside an amount of it.
  const color = isMoney(unit) ? 'var(--ds-ink)' : chartHue('stroke', 0) ? 'var(--ds-hue-1)' : 'var(--ds-ink)';

  const say = pace && plan
    ? sentence(plan, pace, unit, today)
    : plan?.by === 'metric'
      ? today < plan.first
        ? `It starts ${dateText(plan.first, today)} at ${amount(plan.start, unit)}.`
        : `Nothing written down yet. The plan has ${amount(Math.round(planAt(plan, today) * 10) / 10, unit)} by today.`
      : total
        ? count === total ? 'All steps are done.' : `${count} of ${total} step${total === 1 ? '' : 's'} done.`
        : 'No steps yet.';
  const ahead = pace && plan ? outlook(plan, pace, unit, today) : null;
  const graphic = plan ? (
    <GoalLine plan={plan} actual={actual} today={today} unit={unit} title={data.title} color={color} height={compact ? 76 : 168} doneIds={doneIds} marks={!compact || plan.points.length <= 9} />
  ) : total ? (
    <Trail label={`${count} of ${total} steps done`} stops={milestones.map((m) => ({ id: m.id, label: m.title, state: m.id in entry.done ? 'done' : m === next ? 'next' : 'open' }))} />
  ) : null;
  const nextLine = next ? (
    <p className={cn('m-0', WIDGET_BODY)}>
      <span className="text-[var(--ds-muted)]">Next: </span>{next.title}
      {due !== null ? <span className={due < today ? STATUS_INK.attention : 'text-[var(--ds-muted)]'}>{due < today ? `, was due ${dateText(due, today)}` : due === today ? ', today' : `, by ${dateText(due, today)}`}</span> : null}
    </p>
  ) : null;
  const askCalendar = milestones.some((m) => (dayNumber(m.due) ?? 0) >= today && !(m.id in entry.done))
    ? `Add the dates of my goal “${data.title}” to my calendar:\n${milestones.filter((m) => (dayNumber(m.due) ?? 0) >= today && !(m.id in entry.done)).map((m) => `• ${m.due!.slice(0, 10)}: ${m.title}`).join('\n')}`
    : null;
  const refit = pace && plan && pace.state === 'behind'
    ? `I am behind on “${data.title}”: ${plan.by === 'steps' ? `${pace.value} of ${plan.target} steps are done and the plan had ${pace.planned}` : `I am at ${amount(pace.value, unit)} and the plan had ${amount(Math.round(pace.planned * 10) / 10, unit)}`}. Make me a new plan from where I am now${data.targetDate ? `, and tell me whether ${data.targetDate.slice(0, 10)} still makes sense` : ''}.`
    : null;

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <LinkGroup>
            <div className="grid gap-2">
              <PeekLine><span className="font-semibold">{data.title}.</span> {say}</PeekLine>
              {graphic}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1 basis-52">{nextLine}</div>
                {writing ? null : counts ? <WordButton icon="pencil" onClick={() => setWriting(true)}>Write down where you are</WordButton> : next ? <WordButton icon="check" onClick={() => tick(next.id, true)}>Done with it</WordButton> : null}
              </div>
              {writing && counts ? <div className={FADE_IN}><Write label={data.metric!.label} unit={unit} today={today} onSave={write} onClose={() => setWriting(false)} /></div> : null}
            </div>
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );

  return (
    <Surface>
      <CardHead title={data.title} sub={data.why} right={data.cadence ? <span className={WIDGET_LABEL}>{data.cadence}</span> : undefined} />
      <SurfaceBody>
        <LinkGroup>
          <Glance>
            <div className="grid gap-4">
              <div className="grid gap-2">
                <div>
                  <PeekLine>{say}</PeekLine>
                  {ahead ? <p className={cn('m-0', WIDGET_LABEL)}>{ahead}</p> : null}
                </div>
                {graphic}
              </div>
              {counts ? <Write label={data.metric!.label} unit={unit} today={today} onSave={write} /> : null}
              <div className="grid gap-x-8 gap-y-4 [@container_glance_(min-width:46rem)]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                {total ? <ul aria-label="Steps" className="m-0 list-none p-0">{milestones.map((m) => <StepRow key={m.id} m={m} at={entry.done[m.id]} today={today} unit={unit} onToggle={(on) => tick(m.id, on)} />)}</ul> : null}
                {data.nextActions?.length ? (
                  <div>
                    <p className={cn('m-0', WIDGET_LABEL)}>To start with</p>
                    <ul className="m-0 mt-0.5 list-none p-0">
                      {data.nextActions.map((a, i) => (
                        <li key={i} className="py-1.5"><Checkbox checked={`todo:${i}` in entry.done} onCheckedChange={(on) => tick(`todo:${i}`, on === true)} label={<span className={cn(`todo:${i}` in entry.done && 'text-[var(--ds-muted)]')}>{a}</span>} /></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
              {refit || askCalendar ? (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  {refit ? <AskButton icon="refresh" text={refit}>Make a new plan from here</AskButton> : null}
                  {askCalendar ? <AskButton icon="calendar-add" text={askCalendar}>Add the dates to my calendar</AskButton> : null}
                </div>
              ) : null}
            </div>
          </Glance>
        </LinkGroup>
      </SurfaceBody>
      {entry.log.length ? (
        <Expandable moreLabel={`What you wrote down, ${entry.log.length === 1 ? 'one entry' : `${entry.log.length} entries`}`} lessLabel="Hide what you wrote down">
          <ul className="m-0 max-h-72 list-none overflow-y-auto px-[var(--widget-pad)] pb-[var(--widget-pad)] pt-0">
            {[...entry.log].reverse().map((r) => {
              const n = dayNumber(r.day)!;
              const planned = plan?.by === 'metric' ? amount(Math.round(planAt(plan, n) * 10) / 10, unit) : null;
              return (
                <li key={r.day} className={cn('grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-3 tabular-nums', WIDGET_BODY)}>
                  <span className="text-[var(--ds-muted)]">{dateText(n, today)}</span>
                  <span><span className="font-semibold">{amount(r.value, unit)}</span>{planned ? <span className="text-[var(--ds-muted)]"> plan {planned}</span> : null}</span>
                  <IconButton size="sm" label={`Remove what you wrote down on ${dateText(n, today)}`} onClick={() => change((e) => ({ ...e, log: e.log.filter((l) => l.day !== r.day) }))}><Icon name="trash" size={16} /></IconButton>
                </li>
              );
            })}
          </ul>
        </Expandable>
      ) : null}
    </Surface>
  );
};
