// The person's own calendar. In the answer it says what is next, where, and when to leave, over the day as one line of
// time. Opened, a day, a week as seven lines on one scale, or a month; each plan opens in its place with who comes, what
// to have looked at before and the way there; free time is found here, and with the right to write it is filled from here.
// Every button that writes to the calendar says what it does and who hears of it.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { CalendarAgendaArtifact, CalendarEventView } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { findFreeSlots, subtractBusy } from '../../../shared/freeTime';
import { Button, Collapse, IconButton, Segmented, toast } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { CalendarLine } from './calendar/CalendarLine';
import { EventForm } from './calendar/EventForm';
import { PlanDetails } from './calendar/PlanDetails';
import { addDays, barsOn, busyMinutes, clashesIn, clock, counts, dayName, farPlace, guestWords, hoursFor, leavingFor, longestFree, minuteOn, named, onDay, placeOf, plansOn, readPlans, span, startOfDay, timesOf, upcoming, videoOf, type Leaving, type Plan } from './calendar/model';
import { useCalendar, type CalendarState } from './calendar/useCalendar';
import { useWays } from './calendar/useWays';
import { useMinute } from './clocks/useMinute';
import { formatClock } from '../trip/format';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLinked, useWidgetView } from './kit';
import './calendar/calendar.css';

type View = 'agenda' | 'week' | 'month';
interface Slot {
  start: string;
  end: string;
}
const ms = (iso?: string | null): number => Date.parse(iso ?? '');
const here = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};
const slotWords = (s: Slot): string => `${clock(ms(s.start))} to ${clock(ms(s.end))}`;
const slotsOn = (slots: readonly Slot[], day: number): Slot[] => slots.filter((s) => ms(s.start) < addDays(day, 1) && ms(s.end) > day);
const weekday = (day: number, style: 'short' | 'long'): string => new Date(day).toLocaleDateString(undefined, { weekday: style });

const wordsFor = (plans: readonly Plan[], now: number) => (id: string): string => {
  const p = plans.find((x) => x.id === id);
  if (!p) return '';
  const where = placeOf(p.ev);
  return `${p.title}, ${startOfDay(p.start) === startOfDay(now) ? '' : `${weekday(p.start, 'long')} `}${timesOf(p)}${where ? `, ${where}` : ''}${p.no ? ', turned down' : p.open ? ', not answered with yes' : ''}`;
};

/** How long until then; the last half minute is now. */
const untilWords = (t: number): string => (t < 30_000 ? 'starting now' : `in ${span(t / 60_000)}`);

/** What there is to say first: what is on, what comes, and when to go. */
const leadOf = (plans: readonly Plan[], now: number, knownTo: number, leaving: Leaving | null): string => {
  const { running, next, then } = upcoming(plans, now);
  const soon = next && startOfDay(next.start) === startOfDay(now);
  if (running) return `${named(running.title)} is on until ${clock(running.end)}.${soon ? ` Then ${named(next.title)} at ${clock(next.start)}.` : ' Nothing after it today.'}`;
  if (soon) {
    const until = next.start - now;
    const go = leaving ? (leaving.at <= now ? ' It is time to leave.' : ` Leave by ${clock(leaving.at)}.`) : '';
    return `${named(next.title)} at ${clock(next.start)}, ${untilWords(until)}.${go}${!go && then && startOfDay(then.start) === startOfDay(now) ? ` Then ${named(then.title)} at ${clock(then.start)}.` : ''}`;
  }
  const had = plansOn(plans, startOfDay(now)).timed.some(counts);
  if (next) return `Nothing ${had ? 'else ' : ''}today. Next is ${named(next.title)}, ${onDay(next.start, now)} at ${clock(next.start)}.`;
  return `Nothing in your calendar up to ${new Date(knownTo - 1).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}.`;
};

const Warnings: React.FC<{ plans: readonly Plan[]; day: number; now: number; ways: Readonly<Record<string, number>>; most?: number }> = ({ plans, day, now, ways, most = 4 }) => {
  const { timed } = plansOn(plans, day);
  const said = [
    ...clashesIn(timed).filter((c) => c.b.end > now).map((c) => `${named(c.a.title)} and ${named(c.b.title)} overlap by ${span(c.minutes)}.`),
    ...timed.filter((p) => p.start > now && counts(p)).flatMap((p) => {
      const l = leavingFor(p, plans, ways);
      return l?.late ? [`For ${named(p.title)} you leave at ${clock(l.at)}, and ${named(l.late.plan.title)} ends at ${clock(l.late.plan.end)}.`] : [];
    })
  ];
  return (
    <>
      {said.slice(0, most).map((w) => (
        <p key={w} className={cn('m-0 flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name="warning" size={20} className={STATUS_INK.attention} /><span className="min-w-0">{w}</span></p>
      ))}
    </>
  );
};

const Glimpse: React.FC<{ data: CalendarAgendaArtifact; plans: readonly Plan[]; free: readonly Slot[]; now: number; knownTo: number }> = ({ data, plans, free, now, knownTo }) => {
  const ways = useWays();
  const { showAll, expand } = useCardFrame();
  const open = showAll ?? expand;
  const [, setOpen] = useWidgetView<string | null>('cal-open', null);
  const { running, next, then } = upcoming(plans, now);
  const asked = Boolean(data.freeSlots);
  const main = running ?? next;
  const day = startOfDay(asked && free[0] ? ms(free[0].start) : main && main !== running ? main.start : now);
  const isToday = day === startOfDay(now);
  const bars = barsOn(plans, day, ways);
  const minute = isToday ? minuteOn(now, day) : null;
  const leave = main && main !== running ? leavingFor(main, plans, ways) : null;
  // Somewhere to go, and nobody has said yet how long that takes: the full card asks.
  const ask = main && main !== running && !leave && farPlace(main.ev) && open ? () => { setOpen(main.id); open(); } : null;
  const mine = slotsOn(free, day);
  const words = useCallback((id: string) => wordsFor(plans, now)(id), [plans, now]);
  const whole = plansOn(plans, day).whole.filter((p) => !p.no);

  let title: React.ReactNode;
  let meta: React.ReactNode[] = [];
  if (asked) {
    title = free[0] ? `Free ${onDay(day, now)}, ${mine.slice(0, 2).map(slotWords).join(' and ')}` : 'No free time of that length was found';
    const days = new Set(free.slice(mine.length).map((s) => startOfDay(ms(s.start))));
    meta = [mine.length > 2 ? `${mine.length - 2} more that day` : null, days.size ? `${free.length - mine.length} more on ${days.size === 1 ? 'one other day' : `${days.size} other days`}` : null];
  } else if (main) {
    title = main === running ? `${named(main.title)}, until ${clock(main.end)}` : `${named(main.title)} ${isToday ? '' : `${onDay(main.start, now)} `}at ${clock(main.start)}`;
    meta = [
      main !== running && isToday ? <span className="text-[var(--ds-ink)]">{untilWords(main.start - now)}</span> : null,
      leave ? <span className="font-semibold text-[var(--ds-ink)]">{leave.at <= now ? 'Time to leave' : `Leave by ${clock(leave.at)}`}</span> : null,
      placeOf(main.ev), guestWords(main.ev) || null,
      ask ? <button type="button" onClick={ask} className={cn('rounded-[2px] text-[var(--ds-ink)] underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current', FOCUS_RING)}>How long is the way?</button> : null
    ];
  } else {
    title = plansOn(plans, startOfDay(now)).timed.some(counts) ? 'Nothing else is planned' : 'Nothing is planned';
    meta = [`Read up to ${new Date(knownTo - 1).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}`];
  }
  const after = running ? next : then;
  const gap = data.query ? null : longestFree(plans, day, now);
  const clash = clashesIn(plansOn(plans, day).timed).find((c) => c.b.end > now);
  return (
    <LinkGroup className="grid min-w-0 gap-1">
      <h3 className={WIDGET_TITLE}>{title}</h3>
      {meta.some(Boolean) ? <GlanceMeta items={meta} /> : null}
      {bars.length || (asked && mine.length) ? (
        <div className="mb-0.5 mt-1.5">
          <CalendarLine bars={bars} range={hoursFor(bars, minute)} minute={minute} free={asked ? mine.map((s) => ({ from: minuteOn(ms(s.start), day), to: minuteOn(ms(s.end), day) })) : []} words={words} label={`${dayName(day, now, true)}, plan by plan`} names={clashesIn(plansOn(plans, day).timed).length ? 2 : 1} />
        </div>
      ) : null}
      {clash ? <p className={cn('m-0 flex items-start gap-1.5', WIDGET_LABEL_SIZE, STATUS_INK.attention)}><Icon name="warning" size={16} className="mt-px" /><span className="min-w-0">{named(clash.a.title)} and {named(clash.b.title)} overlap by {span(clash.minutes)}</span></p> : null}
      <GlanceMeta items={[
        !asked && after ? `Then ${named(after.title)}${startOfDay(after.start) === day ? '' : `, ${onDay(after.start, now)}`} at ${clock(after.start)}` : null,
        !asked && gap && bars.length ? `Free ${formatClock(gap[0])} to ${formatClock(gap[1])}` : null,
        whole.length ? `All day: ${whole.map((p) => named(p.title)).slice(0, 2).join(', ')}` : null,
        data.query ? `Only what matches “${data.query}”` : null
      ]} />
    </LinkGroup>
  );
};

const PlanRow: React.FC<{ plan: Plan; now: number; on: boolean; onPress(): void }> = ({ plan, now, on, onPress }) => {
  const { bind, on: lit } = useLinked(plan.id);
  const past = plan.end < now;
  const about = [placeOf(plan.ev) ?? (videoOf(plan.ev) ? 'Video call' : null), guestWords(plan.ev)].filter(Boolean).join(', ');
  return (
    <button type="button" {...bind} onClick={onPress} aria-expanded={on} data-on={lit || undefined} className={cn('cal-row', RADIUS_CONTROL, FOCUS_RING)}>
      <span className={cn('cal-time tabular-nums', WIDGET_LABEL)}>{timesOf(plan)}</span>
      <span className={cn('cal-what', 'text-[length:var(--ds-text-base)] leading-5', WRAP_TEXT, past || plan.no ? MUTED : INK)}>
        <span className={cn(plan.no ? 'line-through' : !past && 'font-semibold')} dir="auto">{plan.title}</span>
        {about ? <span className={cn('ms-2', MUTED)} dir="auto">{about}</span> : null}
      </span>
      <span className={cn('cal-note', WIDGET_LABEL)}>{plan.no ? 'Turned down' : plan.open && !past ? (plan.ev.responseStatus === 'tentative' ? 'Maybe' : 'Not answered') : plan.free ? 'Free' : ''}</span>
    </button>
  );
};

const byDay = (plans: readonly Plan[]): [number, Plan[]][] => {
  const out = new Map<number, Plan[]>();
  for (const p of plans) out.set(startOfDay(p.start), [...(out.get(startOfDay(p.start)) ?? []), p]);
  return [...out];
};

/** So many of the plans after the day stand at once. */
const LATER = 6;
/** Free times shown to press under the week. */
const WEEK_SLOTS = 6;

const Desk: React.FC<{ data: CalendarAgendaArtifact; cal: CalendarState; plans: readonly Plan[]; free: readonly Slot[]; canFree: boolean; showFree: boolean; setShowFree(v: boolean): void; now: number; initialView: View }> = ({ data, cal, plans, free, canFree, showFree, setShowFree, now, initialView }) => {
  const ways = useWays();
  const today = startOfDay(now);
  const canWrite = Boolean(data.canWrite && data.connectionId);
  const { next, running } = upcoming(plans, now);
  // The day to open on: the first free time that was asked for, today while something is still to come, else the next one.
  const firstDay = data.freeSlots?.length && free[0] ? startOfDay(ms(free[0].start)) : running || plansOn(plans, today).timed.some((p) => p.end > now) || !next ? today : startOfDay(next.start);
  const [view, setView] = useWidgetView<View>('cal-view', initialView);
  const [picked, setDay] = useWidgetView<number | null>('cal-day', null);
  const [first] = useState(firstDay);
  const day = picked ?? first;
  const [anchor, setAnchor] = useWidgetView<number | null>('cal-anchor', null);
  const [open, setOpen] = useWidgetView<string | null>('cal-open', null);
  const [form, setForm] = useState<{ kind: 'new'; slot?: Slot } | { kind: 'edit'; id: string } | null>(null);
  const [allLater, setAllLater] = useState(false);

  // The seven days on show: from today on, or around the day that was picked further away.
  const week = anchor ?? (day >= today && day < addDays(today, 7) ? today : day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const month = new Date(new Date(anchor ?? day).getFullYear(), new Date(anchor ?? day).getMonth(), 1).getTime();
  const { need } = cal;
  const [from, to] = view === 'month' ? [month, new Date(new Date(month).getFullYear(), new Date(month).getMonth() + 1, 1).getTime()] : [week, addDays(week, 7)];
  useEffect(() => need(Math.max(from, Math.min(from, today)), to), [need, from, to, today]);

  const goTo = (d: number, id: string | null = null) => {
    setDay(d);
    setView('agenda');
    setOpen(id);
    if (d < week || d >= addDays(week, 7) || view === 'month') setAnchor(d >= today && d < addDays(today, 7) ? null : d);
  };
  const step = (n: number) => {
    if (view === 'month') return setAnchor(new Date(new Date(month).getFullYear(), new Date(month).getMonth() + n, 1).getTime());
    const to = addDays(week, 7 * n);
    setAnchor(to === today ? null : to);
    if (view === 'agenda') setDay(to);
  };
  const toToday = () => {
    setAnchor(null);
    setDay(today);
  };

  const write = async (action: Parameters<CalendarState['save']>[0], params: Record<string, unknown>, said: string) => {
    if (!(await cal.save(action, params))) return;
    setForm(null);
    if (action === 'delete') setOpen(null);
    if (action === 'create' && typeof params.start === 'string') goTo(startOfDay(new Date(params.allDay ? `${params.start.slice(0, 10)}T12:00:00` : params.start).getTime()));
    toast({ title: said });
  };
  const planPanel = (plan: Plan) =>
    form?.kind === 'edit' && form.id === plan.id ? (
      <div className="cal-inside"><EventForm edit initial={plan.ev} busy={cal.busy} error={cal.error} onCancel={() => { setForm(null); cal.clearError(); }} onSubmit={(p) => void write('update', { ...p, eventId: plan.id }, 'Saved in your calendar')} /></div>
    ) : (
      <PlanDetails
        plan={plan} plans={plans} ways={ways} now={now} canWrite={canWrite} busy={cal.busy} error={open === plan.id && !form ? cal.error : undefined}
        onEdit={() => { cal.clearError(); setForm({ kind: 'edit', id: plan.id }); }}
        onDelete={() => void write('delete', { eventId: plan.id }, 'Deleted from your calendar')}
        onAnswer={(response) => void write('rsvp', { eventId: plan.id, response }, response === 'accepted' ? 'You said yes' : response === 'tentative' ? 'You said maybe' : 'You said no')}
      />
    );
  const rows = (list: readonly Plan[]) => (
    <ul className="cal-list">
      {list.map((p) => (
        <li key={p.id} className="min-w-0">
          <PlanRow plan={p} now={now} on={open === p.id} onPress={() => { setForm(null); cal.clearError(); setOpen(open === p.id ? null : p.id); }} />
          <Collapse open={open === p.id}>{planPanel(p)}</Collapse>
        </li>
      ))}
    </ul>
  );

  const words = useCallback((id: string) => wordsFor(plans, now)(id), [plans, now]);
  const lead = data.freeSlots
    ? data.freeSlots.length && free.length ? `You have ${span(free.reduce((n, s) => n + (ms(s.end) - ms(s.start)) / 60_000, 0))} free, the first ${onDay(ms(free[0].start), now)} from ${slotWords(free[0])}.` : 'No free time of that length was found.'
    : leadOf(plans, now, cal.knownTo, next ? leavingFor(next, plans, ways) : null);

  // ── The day ──
  const { timed, whole } = plansOn(plans, day);
  const bars = barsOn(plans, day, ways);
  const minute = day === today ? minuteOn(now, day) : null;
  const mine = showFree ? slotsOn(free, day) : [];
  const known = cal.isKnown(day);
  const taken = busyMinutes(plans, day);
  const later = plans.filter((p) => p.start >= addDays(day, 1) && p.end > now);
  const freeBars = mine.map((s) => ({ from: minuteOn(ms(s.start), day), to: minuteOn(ms(s.end), day) }));
  const fullest = Math.max(60, ...days.map((d) => busyMinutes(plans, d)));

  const strip = (
    <div role="group" aria-label="Pick a day" className="cal-days">
      {days.map((d) => {
        const busy = busyMinutes(plans, d);
        const n = plansOn(plans, d).timed.filter((p) => !p.no).length + plansOn(plans, d).whole.filter((p) => !p.no).length;
        return (
          <button key={d} type="button" aria-pressed={d === day} onClick={() => goTo(d)} aria-label={`${dayName(d, now, true)}, ${cal.isKnown(d) ? (n ? `${n} ${n === 1 ? 'plan' : 'plans'}` : 'nothing planned') : 'not read yet'}`} className={cn('cal-day', RADIUS_CONTROL, FOCUS_RING)}>
            <span className={cn('max-w-full truncate', d === today ? WIDGET_VALUE : WIDGET_LABEL, 'text-[13px] leading-[18px]')}>{weekday(d, 'short')}</span>
            <span className={cn('tabular-nums', WIDGET_BODY, d === today && 'font-semibold')}>{new Date(d).getDate()}</span>
            <span aria-hidden="true" className="cal-full"><span style={{ width: `${Math.round((busy / fullest) * 100)}%` }} /></span>
          </button>
        );
      })}
    </div>
  );

  /** Free times to press: each opens a plan in that time. */
  const freeRow = (slots: readonly Slot[], say: (s: Slot) => string, more?: number) => (
    <div role="group" aria-label="Free time" className="flex min-w-0 flex-wrap items-center gap-2">
      <span className={WIDGET_LABEL}>Free</span>
      {slots.map((s) => canWrite
        ? <Button key={s.start} size="sm" variant="outline" title="Book something in this free time" onClick={() => { cal.clearError(); setForm({ kind: 'new', slot: s }); }}><Icon name="plus" size={16} />{say(s)}</Button>
        : <span key={s.start} className={cn('tabular-nums', WIDGET_BODY)}>{say(s)}</span>)}
      {more ? <span className={WIDGET_LABEL}>{more} more: open a day</span> : null}
    </div>
  );

  const dayView = (
    <LinkGroup className="grid min-w-0 gap-3">
      {strip}
      <div className="grid min-w-0 gap-1">
        <h3 className={WIDGET_TITLE}>{dayName(day, now, true)}{/^(Today|Tomorrow|Yesterday)$/.test(dayName(day, now, true)) ? <span className={cn('font-normal', MUTED)}>, {new Date(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span> : null}</h3>
        <GlanceMeta items={[
          !known ? (cal.reading === 'reading' ? 'Reading this day' : 'This day was not read') : taken ? `${span(taken)} planned` : timed.some((p) => !p.no) || whole.length ? null : 'Nothing planned',
          whole.length ? <span dir="auto">All day: {whole.map((p) => p.title).join(', ')}</span> : null
        ]} />
      </div>
      {bars.length || freeBars.length ? <CalendarLine bars={bars} range={hoursFor(bars, minute)} minute={minute} free={freeBars} words={words} label={`${dayName(day, now, true)}, plan by plan`} names={2} onPick={(id) => setOpen(open === id ? null : id)} /> : null}
      <Warnings plans={plans} day={day} now={now} ways={ways} />
      {timed.length || whole.length ? rows([...whole, ...timed]) : null}
      {mine.length ? freeRow(mine, slotWords) : showFree && known && canFree ? <p className={cn('m-0', WIDGET_LABEL)}>{[0, 6].includes(new Date(day).getDay()) ? 'Free time is looked for on working days, 9 to 18.' : 'No free half hour between 9 and 18.'}</p> : null}
      {later.length ? (
        <section className="mt-2 min-w-0">
          <h3 className={cn(WIDGET_TITLE, 'mb-2')}>After that</h3>
          <div className="grid min-w-0 gap-2">
            {byDay(allLater ? later : later.slice(0, LATER)).map(([d, list]) => (
              <div key={d} className="min-w-0"><h4 className={cn('m-0', WIDGET_LABEL)}>{dayName(d, now, true)}</h4>{rows(list)}</div>
            ))}
          </div>
          {later.length > LATER ? <Button size="sm" variant="ghost" className="-ms-2.5 mt-1" aria-expanded={allLater} onClick={() => setAllLater((v) => !v)}>{allLater ? `Only the next ${LATER}` : `All ${later.length} plans`}</Button> : null}
        </section>
      ) : null}
    </LinkGroup>
  );

  // ── The week: seven lines on one scale ──
  const weekBars = days.map((d) => barsOn(plans, d, ways));
  const hours = hoursFor(weekBars.flat(), week <= today && today < addDays(week, 7) ? minuteOn(now, today) : null);
  const sum = days.reduce((n, d) => n + busyMinutes(plans, d), 0);
  const weekFree = showFree ? free.filter((s) => ms(s.start) >= week && ms(s.start) < addDays(week, 7)) : [];
  const most = [...days].sort((a, b) => busyMinutes(plans, b) - busyMinutes(plans, a))[0];
  const weekView = (
    <LinkGroup className="grid min-w-0 gap-2">
      <PeekLine>{sum ? `${span(sum)} planned in these seven days, most of it ${onDay(most, now)}.` : days.every(cal.isKnown) ? 'Nothing planned in these seven days.' : cal.reading === 'reading' ? 'Reading these days.' : 'These days were not read.'}</PeekLine>
      <ul className="cal-week">
        {days.map((d, i) => {
          const { whole } = plansOn(plans, d);
          const busy = busyMinutes(plans, d);
          return (
            <li key={d} className="cal-week-row">
              <button type="button" onClick={() => goTo(d)} aria-label={`Open ${dayName(d, now, true)}`} className={cn('-ms-2 justify-self-start px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING, d === today ? WIDGET_VALUE : WIDGET_BODY)}>
                {weekday(d, 'short')} <span className="tabular-nums">{new Date(d).getDate()}</span>
              </button>
              <div className="min-w-0">
                <CalendarLine
                  thin names={0} axis={i === 6} bars={weekBars[i]} range={hours} minute={d === today ? minuteOn(now, d) : null} words={words} label={`${dayName(d, now, true)}, plan by plan`}
                  free={showFree ? slotsOn(free, d).map((s) => ({ from: minuteOn(ms(s.start), d), to: minuteOn(ms(s.end), d) })) : []} onPick={(id) => goTo(d, id)}
                />
              </div>
              <span className={cn('cal-week-sum tabular-nums', WIDGET_LABEL)}>{!cal.isKnown(d) ? 'Not read' : busy ? span(busy) : whole.length ? <span className="block truncate" dir="auto" title={whole.map((p) => p.title).join(', ')}>{whole[0].title}</span> : 'Free'}</span>
            </li>
          );
        })}
      </ul>
      {weekFree.length ? freeRow(weekFree.slice(0, WEEK_SLOTS), (s) => `${dayName(startOfDay(ms(s.start)), now)} ${slotWords(s)}`, weekFree.length - WEEK_SLOTS > 0 ? weekFree.length - WEEK_SLOTS : undefined) : null}
    </LinkGroup>
  );

  // ── The month ──
  const firstWeekday = firstDayOfWeek();
  const lead0 = (new Date(month).getDay() - firstWeekday + 7) % 7;
  const cells = Array.from({ length: Math.ceil((lead0 + new Date(new Date(month).getFullYear(), new Date(month).getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, i) => addDays(month, i - lead0));
  const monthView = (
    <div className="grid min-w-0 gap-2">
      <h3 className={WIDGET_TITLE}>{new Date(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
      <div>
        <div aria-hidden="true" className="cal-month mb-1">{cells.slice(0, 7).map((d) => <span key={d} className={cn('truncate px-1.5', WIDGET_LABEL)}>{weekday(d, 'short')}</span>)}</div>
        <div className="cal-month">
          {cells.map((d) => {
            if (new Date(d).getMonth() !== new Date(month).getMonth()) return <span key={d} />;
            const on = plansOn(plans, d);
            const list = [...on.whole, ...on.timed].filter((p) => !p.no);
            const read = cal.isKnown(d);
            return (
              <button key={d} type="button" data-today={d === today || undefined} onClick={() => goTo(d)} aria-label={`${dayName(d, now, true)}, ${read ? (list.length ? `${list.length} ${list.length === 1 ? 'plan' : 'plans'}` : 'nothing planned') : 'not read'}`} className={cn('cal-cell', RADIUS_CONTROL, FOCUS_RING)}>
                <span className={cn('tabular-nums', d === today ? WIDGET_VALUE : WIDGET_BODY, !read && MUTED)}>{new Date(d).getDate()}</span>
                <span className="cal-cell-dots">{list.slice(0, 5).map((p) => <span key={p.id} />)}</span>
                {list.slice(0, 2).map((p) => <span key={p.id} className={cn('cal-cell-name truncate', WIDGET_CAPTION_SIZE, d >= today ? INK : MUTED)} dir="auto">{p.allDay ? '' : `${clock(p.start)} `}{p.title}</span>)}
                {list.length > 2 ? <span className={cn('cal-cell-name', WIDGET_CAPTION)}>{list.length - 2} more</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const zone = here();
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SurfaceTitle>{data.query ? <>Plans with “{data.query}”</> : 'Your calendar'}</SurfaceTitle>
          {canWrite ? <Button size="sm" variant="outline" aria-expanded={form?.kind === 'new'} onClick={() => { cal.clearError(); setForm(form?.kind === 'new' ? null : { kind: 'new' }); }}><Icon name="calendar-add" size={16} />New</Button> : null}
        </div>
        <p className={WIDGET_LEAD}>{lead}</p>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Segmented<View> size="sm" label="How much to see" value={view} onChange={(v) => { setView(v); if (v !== 'month') setAnchor(null); }} options={[{ value: 'agenda', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          <div className="flex min-w-0 items-center gap-1">
            {canFree && view !== 'month' ? <Button size="sm" variant={showFree ? 'secondary' : 'ghost'} aria-pressed={showFree} onClick={() => setShowFree(!showFree)}>Free time</Button> : null}
            {data.query ? null : (
              <>
                <IconButton size="sm" label={view === 'month' ? 'The month before' : 'Seven days back'} onClick={() => step(-1)}><Icon name="chevron-left" size={16} className="rtl:-scale-x-100" /></IconButton>
                <Button size="sm" variant="ghost" onClick={toToday}>Today</Button>
                <IconButton size="sm" label={view === 'month' ? 'The month after' : 'Seven days on'} onClick={() => step(1)}><Icon name="chevron-right" size={16} className="rtl:-scale-x-100" /></IconButton>
              </>
            )}
          </div>
        </div>
      </div>
      <Collapse open={form?.kind === 'new'}>
        {form?.kind === 'new' ? (
          <EventForm
            key={form.slot?.start ?? 'new'} busy={cal.busy} error={cal.error} onCancel={() => { setForm(null); cal.clearError(); }}
            initial={form.slot ? { start: form.slot.start, end: new Date(Math.min(ms(form.slot.end), ms(form.slot.start) + 3_600_000)).toISOString() } : { start: new Date(day + (day === today ? Math.ceil((now + 1 - day) / 3_600_000) : 10) * 3_600_000).toISOString() }}
            onSubmit={(p) => void write('create', p, 'Added to your calendar')}
          />
        ) : null}
      </Collapse>
      {view === 'agenda' ? dayView : view === 'week' ? weekView : monthView}
      {cal.reading === 'failed' ? <p className={cn('m-0', WIDGET_LABEL)}>Your calendar did not answer for these days. <button type="button" onClick={() => need(from, to)} className={cn('rounded-[2px] text-[var(--ds-ink)] underline underline-offset-2', FOCUS_RING)}>Try again</button></p> : null}
      <p className={cn('m-0', WIDGET_CAPTION)}>
        {data.fetchedAt ? `Read ${startOfDay(ms(data.fetchedAt)) === today ? '' : `${onDay(ms(data.fetchedAt), now)} `}at ${clock(ms(data.fetchedAt))} from ` : 'From '}
        {data.accountLabel || data.account || 'your Google Calendar'}. Times in your time zone, {zone.replace(/_/g, ' ')}{data.timezone && data.timezone !== zone ? `; the calendar itself is set to ${data.timezone.replace(/_/g, ' ')}` : ''}.
        {canWrite ? '' : ' DreamStream can only read this calendar.'}{plans.some((p) => leavingFor(p, plans, ways)) ? ' How long a way takes is what you set, kept on this device.' : ''}
      </p>
    </div>
  );
};

/** 0 for Sunday, 1 for Monday, as the reader's own calendar has it. */
const firstDayOfWeek = (): number => {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
    return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay! % 7 || 0;
  } catch {
    return 1;
  }
};

export const CalendarAgenda: React.FC<{ data: CalendarAgendaArtifact; initialView?: View }> = ({ data, initialView }) => {
  const compact = useCompact();
  const now = useMinute();
  const cal = useCalendar(data, now);
  const plans = useMemo(() => readPlans(cal.events), [cal.events]);
  // A list that was narrowed down to some words says nothing about the time between them.
  const canFree = !data.query;
  const [showFree, setShowFree] = useWidgetView<boolean>('cal-free', Boolean(data.freeSlots?.length));
  const wanted = canFree && (showFree || (compact && Boolean(data.freeSlots)));
  const { events, knownTo } = cal;
  // The slots the answer brought, or found here by the same rules. Both are held against the calendar as it is now, so a
  // time that was just booked is not offered again.
  const free = useMemo<Slot[]>(() => {
    if (!wanted) return [];
    const timeZone = data.timezone || here();
    if (data.freeSlots && (data.freeSlots.length || compact)) return subtractBusy(data.freeSlots.filter((f) => ms(f.end) > now), events.map((e) => (e.free ? { ...e, status: 'cancelled' } : e)), { timeZone });
    return findFreeSlots(events.filter((e: CalendarEventView) => !e.free), { timeZone, from: now, to: knownTo });
  }, [wanted, compact, data.freeSlots, data.timezone, events, knownTo, now]);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          {compact
            ? <Glimpse data={data} plans={plans} free={free} now={now} knownTo={knownTo} />
            : <Desk data={data} cal={cal} plans={plans} free={free} canFree={canFree} showFree={showFree} setShowFree={setShowFree} now={now} initialView={initialView ?? data.view ?? 'agenda'} />}
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
