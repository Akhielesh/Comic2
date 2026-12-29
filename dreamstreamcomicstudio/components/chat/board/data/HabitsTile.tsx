// Habits counted by the week, not by a chain of days that one late evening can break, and any number worth following.
import React, { useMemo, useState } from 'react';
import { Check, Repeat } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Select } from '../../../ds';
import { CLIP_TEXT, INK, MUTED, RADIUS_PILL, TRANSITION } from '../../studioDesign';
import type { Habit, HabitsData, Measure } from '../../../../shared/board/data/types';
import { relativeDay, shortDay, weekdayName, addDays, findDate, without } from '../../../../shared/board/data/dates';
import { habitView, parseHabit, pointsOf, tickId, ticked, type HabitView } from '../../../../shared/board/data/life';
import { parseAmount } from '../../../../shared/board/data/money';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { AddBar, EditableRow, Figure, HeadWithAdd, Quiet, ROWS, RowForm, Tick, TileCard, TileEmpty, TileLoading, TileScroll, TileSmall, isTall, usePersonalData, type AddSpec, type PersonalData } from './parts';

type Habits = PersonalData<'habits'> & { data: HabitsData };

const habitAdd = (h: PersonalData<'habits'>): AddSpec => ({
  label: 'Add a habit', placeholder: 'Gym 3x a week', hint: 'Name it, and say how often if it is not every day',
  preview: (text) => { const p = parseHabit(text); return p && (p.perWeek === 7 ? 'Every day' : `${p.perWeek} times a week`); },
  add: (text) => { const p = parseHabit(text); if (p) h.edit((d) => ({ ...d, habits: [...d.habits, { id: newRowId('h'), ...p }] }), `Added ${p.name}`); }
});
const setTick = (h: Habits, habit: Habit, day: string, on: boolean) => h.edit((d) => ({ ...d, ticks: on ? (ticked(d, habit.id, day) ? d.ticks : [...d.ticks, { id: tickId(habit.id, day), habitId: habit.id, date: day }]) : d.ticks.filter((t) => t.id !== tickId(habit.id, day)) }), `${on ? 'Ticked' : 'Unticked'} ${habit.name}`);
const HabitForm: React.FC<{ h: Habits; habit: Habit; close: () => void }> = ({ h, habit, close }) => (
  <RowForm onDone={close} fields={[{ key: 'name', label: 'Habit' }, { key: 'perWeek', label: 'Times a week', type: 'select', options: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: n === 7 ? 'Every day' : String(n) })) }]} values={{ name: habit.name, perWeek: String(habit.perWeek) }}
    onSave={(v) => h.edit((d) => ({ ...d, habits: d.habits.map((x) => (x.id === habit.id ? { ...x, name: v.name.trim(), perWeek: Number(v.perWeek) } : x)) }), `Changed ${habit.name}`)}
    onRemove={() => h.edit((d) => ({ ...d, habits: d.habits.filter((x) => x.id !== habit.id), ticks: d.ticks.filter((t) => t.habitId !== habit.id) }), `Removed ${habit.name}`, { say: `Removed ${habit.name}` })} />
);
const weekLine = (v: HabitView): string => (v.thisWeek >= v.habit.perWeek ? 'Done for the week' : `${v.thisWeek} of ${v.habit.perWeek} this week`);

/** One button for each day, ticked or not. `letters` names the days where no line above them does. */
const Days: React.FC<{ h: Habits; habit: Habit; days: HabitView['last14']; letters?: boolean }> = ({ h, habit, days, letters }) => (
  <>
    {days.map((x) => (
      <button key={x.day} type="button" disabled={x.day > h.today} aria-pressed={x.done} aria-label={`${habit.name}, ${relativeDay(x.day, h.today)}`} title={`${weekdayName(x.day)} ${shortDay(x.day)}`} onClick={() => setTick(h, habit, x.day, !x.done)}
        className={cn(RADIUS_PILL, letters ? 'h-10 flex-col gap-1' : 'h-6 coarse:h-9', 'flex min-w-0 items-center justify-center border text-[11px] leading-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-ring)] disabled:pointer-events-none disabled:border-dashed', TRANSITION, x.done ? 'border-transparent bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : cn(MUTED, 'border-[var(--ds-hairline)] hover:bg-[var(--ds-hover)]'), x.day === h.today && !x.done && 'border-[var(--ds-ink)]')}>{letters && <span aria-hidden="true">{weekdayName(x.day, 'narrow')}</span>}{x.done && <Check aria-hidden="true" className="size-3" />}</button>
    ))}
  </>
);
/** Where every habit fits in one line of a wide tile, the room under it shows its week. */
const WEEK_ROOM: Record<number, string> = {
  1: '[@container(min-width:44rem)]:grid', 2: '[@container(min-width:44rem)]:grid', 3: '[@container(min-width:80rem)]:grid'
};

const Today: React.FC<{ h: Habits; views: HabitView[] }> = ({ h, views }) => {
  const left = views.filter((v) => !v.today && v.thisWeek < v.habit.perWeek);
  if (h.size === 's') return <TileSmall label="Habits" over="Habits today" unsaved={h.unsaved} figure={left.length || 'Done'} line={left.length ? left.map((v) => v.habit.name).join(', ') : 'Nothing left for today'} />;
  return (
    <TileCard label="Habits today" unsaved={h.unsaved}>
      <HeadWithAdd title="Habits today" meta={left.length ? `${left.length} left` : 'All done'} add={isTall(h.size) ? undefined : habitAdd(h)} />
      <TileScroll className={isTall(h.size) ? '' : 'pb-1'}>
        <ul className={ROWS}>
          {views.map((v) => (
            <li key={v.habit.id} className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <Tick on={v.today} label={v.habit.name} onChange={(on) => setTick(h, v.habit, h.today, on)} className="-ml-1.5" />
                <EditableRow label={`${v.habit.name}, ${weekLine(v)}. Edit`} className="flex min-h-7 items-center gap-2 text-[13px] leading-5" form={(close) => <HabitForm h={h} habit={v.habit} close={close} />}><span className={cn(INK, CLIP_TEXT)}>{v.habit.name}</span><Quiet className="ml-auto shrink-0">{weekLine(v)}</Quiet></EditableRow>
              </div>
              {!isTall(h.size) && WEEK_ROOM[views.length] && <div role="group" aria-label={`${v.habit.name}, this week`} className={cn('mt-1.5 hidden grid-cols-7 gap-1', WEEK_ROOM[views.length])}><Days h={h} habit={v.habit} days={v.week} letters /></div>}
            </li>
          ))}
        </ul>
      </TileScroll>
      {isTall(h.size) && <AddBar spec={habitAdd(h)} />}
    </TileCard>
  );
};

const Streaks: React.FC<{ h: Habits; views: HabitView[] }> = ({ h, views }) => {
  const best = [...views].sort((a, b) => b.streakWeeks - a.streakWeeks)[0];
  if (h.size === 's') return <TileSmall label="Streaks" over={best?.habit.name} says unsaved={h.unsaved} figure={best?.streakWeeks ?? 0} line={best?.streakWeeks === 1 ? 'week on track' : 'weeks on track'} />;
  return (
    <TileCard label="Streaks" unsaved={h.unsaved}>
      <HeadWithAdd says title={isTall(h.size) ? 'Last two weeks' : 'Last 7 days'} add={isTall(h.size) ? undefined : habitAdd(h)} />
      <TileScroll className={isTall(h.size) ? '' : 'pb-1.5'}>
        <ul className={cn('m-0 flex list-none flex-col p-0', isTall(h.size) ? 'gap-3' : 'gap-1.5')}>
          {isTall(h.size) && <li aria-hidden="true" className="-mb-2 grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1">{views[0].last14.map((x) => <span key={x.day} className={cn('text-center text-[11px] leading-3', x.day === h.today ? INK : MUTED)}>{weekdayName(x.day, 'narrow')}</span>)}</li>}
          {views.slice(0, isTall(h.size) ? undefined : 3).map((v) => (
            <li key={v.habit.id} className={cn('flex min-w-0 gap-x-3 gap-y-1', isTall(h.size) ? 'flex-col' : 'items-center')}>
              <span className={cn('flex min-w-0 items-baseline gap-2 text-[13px] leading-5', !isTall(h.size) && 'w-32 shrink-0')}><span className={cn(INK, 'truncate')}>{v.habit.name}</span>{isTall(h.size) && <Quiet className="ml-auto shrink-0">{v.streakWeeks ? `${v.streakWeeks} ${v.streakWeeks === 1 ? 'week' : 'weeks'} on track` : weekLine(v)}</Quiet>}</span>
              <span className={cn('grid min-w-0 flex-1 gap-1', isTall(h.size) ? 'grid-cols-[repeat(14,minmax(0,1fr))]' : 'grid-cols-7')}>
                <Days h={h} habit={v.habit} days={isTall(h.size) ? v.last14 : v.last14.slice(-7)} />
              </span>
            </li>
          ))}
        </ul>
      </TileScroll>
      {isTall(h.size) && <AddBar spec={habitAdd(h)} />}
    </TileCard>
  );
};

/** "7.5" against the shown measure, or "Sleep 7.5 h yesterday" to say which. */
const parsePoint = (text: string, d: HabitsData, shown: Measure | undefined, today: string) => {
  const date = findDate(text, { today, lean: 'past' });
  const rest = without(text, [date]);
  const m = /(-?\d+(?:[.,]\d+)?)\s*([a-z%]{1,8})?/i.exec(rest);
  if (!m) return null;
  const name = without(rest, [{ start: m.index, end: m.index + m[0].length }]);
  const measure = name ? d.measures.find((x) => x.name.toLowerCase() === name.toLowerCase()) : shown;
  if (!name && !shown) return null;
  return { value: Number(m[1].replace(',', '.')), date: date && date.day <= today ? date.day : today, measure, name: name ? name[0].toUpperCase() + name.slice(1, 40) : undefined, unit: m[2] ?? '' };
};
const Trend: React.FC<{ h: Habits }> = ({ h }) => {
  const { data: d, today } = h;
  const [id, setId] = useState<string | null>(null);
  const measure = d.measures.find((m) => m.id === id) ?? d.measures[0];
  const points = useMemo(() => (measure ? pointsOf(d, measure.id).slice(-30) : []), [d, measure]);
  const last = points[points.length - 1];
  const add: AddSpec = {
    label: 'Add a number', placeholder: measure ? `7.5${measure.unit ? ` ${measure.unit}` : ''}` : 'Sleep 7.5 h', hint: 'Name what you measure and give a number, like Sleep 7.5 h',
    preview: (text) => { const p = parsePoint(text, d, measure, today); return p && `${p.measure?.name ?? p.name ?? 'New'}, ${relativeDay(p.date, today)}`; },
    add: (text) => {
      const p = parsePoint(text, d, measure, today);
      if (!p) return;
      const made = p.measure ?? { id: newRowId('m'), name: p.name ?? 'Measure', unit: p.unit };
      h.edit((x) => ({ ...x, measures: x.measures.some((m) => m.id === made.id) ? x.measures : [...x.measures, made], points: [...x.points.filter((q) => !(q.measureId === made.id && q.date === p.date)), { id: newRowId('p'), measureId: made.id, date: p.date, value: p.value }] }), `Added ${p.value} to ${made.name}`);
      setId(made.id);
    }
  };
  const unit = measure?.unit ? ` ${measure.unit}` : '';
  const week = points.filter((p) => p.date > addDays(today, -7));
  const avg = week.length ? Math.round((week.reduce((s, p) => s + p.value, 0) / week.length) * 10) / 10 : null;
  const line = [avg !== null && week.length > 1 && `${avg}${unit} on average this week`, measure?.goal && `goal ${measure.goal}${unit}`].filter(Boolean).join(', ') || (last ? relativeDay(last.date, today) : 'Add the first number');
  const lo = Math.min(...points.map((p) => p.value), measure?.goal ?? Infinity);
  const hi = Math.max(...points.map((p) => p.value), measure?.goal ?? -Infinity);
  const y = (v: number) => 36 - ((v - lo) / (hi - lo || 1)) * 32;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * 100 : 50);
  const chart = points.length > 1 && (
    <svg role="img" aria-label={`${measure!.name}, ${points.length} numbers from ${points[0].value} to ${last.value}${unit}`} viewBox="0 0 100 40" preserveAspectRatio="none" className="block h-full min-h-0 w-full overflow-visible">
      {measure!.goal !== undefined && <line x1="0" x2="100" y1={y(measure!.goal)} y2={y(measure!.goal)} className="stroke-[var(--ds-hairline)]" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} className="fill-none stroke-[var(--ds-hue-2)]" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
  if (h.size === 's') return <TileSmall label={measure?.name ?? 'Measure'} over={measure?.name ?? 'Measure'} says={!!measure} unsaved={h.unsaved} figure={last ? `${last.value}${unit}` : 'None yet'} line={line} />;
  const tall = isTall(h.size);
  return (
    <TileCard label={measure?.name ?? 'Measure'} unsaved={h.unsaved}>
      <HeadWithAdd says={!!measure} title={measure?.name ?? 'Measure'} add={tall ? undefined : add}>{d.measures.length > 1 && <Select size="sm" aria-label="Measure" wrapperClassName="w-28" value={measure!.id} onChange={(e) => setId(e.target.value)} options={d.measures.map((m) => ({ value: m.id, label: m.name }))} />}</HeadWithAdd>
      <div className={cn('grid min-h-0 flex-1 gap-3 px-3.5 pb-3', tall ? 'grid-rows-[auto_1fr]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-end')}>
        {last && measure ? (
          <EditableRow label={`${measure.name}, ${last.value}${unit}. Edit`} className="block" form={(close) => <RowForm onDone={close} fields={[{ key: 'name', label: 'What' }, { key: 'last', label: `Latest, ${relativeDay(last.date, today).toLowerCase()}`, type: 'number', half: true }, { key: 'unit', label: 'Unit', half: true, optional: true }, { key: 'goal', label: 'Goal', type: 'number', optional: true }]} values={{ name: measure.name, last: String(last.value), unit: measure.unit, goal: String(measure.goal ?? '') }}
            onSave={(v) => h.edit((x) => ({ ...x, measures: x.measures.map((m) => (m.id === measure.id ? { ...m, name: v.name.trim(), unit: v.unit.trim(), goal: parseAmount(v.goal) ?? undefined } : m)), points: x.points.map((p) => (p.id === last.id ? { ...p, value: parseAmount(v.last) ?? p.value } : p)) }), `Changed ${measure.name}`)}
            onRemove={() => h.edit((x) => ({ ...x, measures: x.measures.filter((m) => m.id !== measure.id), points: x.points.filter((p) => p.measureId !== measure.id) }), `Removed ${measure.name}`, { say: `Removed ${measure.name}` })} />}>
            <Figure>{`${last.value}${unit}`}</Figure><Quiet className="block">{line}</Quiet>
          </EditableRow>
        ) : <Quiet className="leading-5">Follow one number: sleep, weight, pages read. Type it with a name.</Quiet>}
        <div className="h-full min-h-0">{chart}</div>
      </div>
      {tall && <AddBar spec={add} />}
    </TileCard>
  );
};

export const HabitsTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const h = usePersonalData('habits', props);
  const views = useMemo(() => (h.data ? h.data.habits.filter((x) => !x.archived).map((x) => habitView(h.data!, x, h.today)) : []), [h.data, h.today]);
  if (h.status === 'loading') return <TileLoading size={h.size} label="Habits" />;
  if (h.data && props.view === 'trend' && !h.empty) return <Trend h={h as Habits} />;
  if (h.empty || !h.data || !views.length) return <TileEmpty size={h.size} label="Habits" icon={<Repeat />} waiting={h.waiting} unsaved={h.unsaved} title="Pick one small thing" line="Say how often. It counts by the week, so one missed day breaks nothing." add={habitAdd(h)} />;
  return props.view === 'streaks' ? <Streaks h={h as Habits} views={views} /> : <Today h={h as Habits} views={views} />;
};
