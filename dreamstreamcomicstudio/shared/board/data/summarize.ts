// One view of a dataset in one line, for the board's brief and suggestions. Always private: never sent anywhere.
import type { TileSummary } from '../types.js';
import { clock, dayOf, daysBetween, dayWords, inDays, monthOf, relativeDay, shortDay } from './dates.js';
import { missingFor } from './kitchen.js';
import { shelfLine } from './reading.js';
import { watchLine } from '../../recalls/things.js';
import { isMet } from '../../games/wishes.js';
import { countdownLeft, habitView } from './life.js';
import { monthView, money, nearLimit, upcomingCharges } from './money.js';
import { isEmptyDataset } from './shapes.js';
import { minutesWords, nextUp, studyWeek } from './study.js';
import { planDates, researchOf, tripLine } from './tripBoard.js';
import { bySchedule, nextBooking, nextStop, stopsOn, tripDay, tripLength, tripPhase } from './trip.js';
import type { Dataset, DatasetShapes } from './types.js';

type Line = Omit<TileSummary, 'private' | 'state'>;
const hhmm = (now: Date) => `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const read: { [K in keyof DatasetShapes]: (d: DatasetShapes[K], view: string | undefined, now: Date, today: string) => Line } = {
  ledger: (d, view, _now, today) => {
    const soon = upcomingCharges(d, today, 7);
    const dates = soon.map((r) => ({ at: r.next, label: `${r.payee} ${money(r.amount, d.currency)}`, kind: 'bill' as const }));
    if (view === 'upcoming' || view === 'recurring') {
      const total = soon.reduce((s, r) => s + r.amount, 0);
      return { headline: soon.length ? `${plural(soon.length, 'charge')} in 7 days, ${money(total, d.currency)}` : 'No charges in the next 7 days', value: total, unit: d.currency, dates, urgency: soon.some((r) => r.next <= today) ? 2 : soon.length ? 1 : 0 };
    }
    const v = monthView(d, monthOf(today), today);
    const over = nearLimit(v)[0];
    const lines = [`${money(v.spent, d.currency)} spent this month`];
    if (v.left !== undefined) lines.push(v.left >= 0 ? `${money(v.left, d.currency)} left` : `${money(-v.left, d.currency)} over the limit`);
    if (over?.limit) lines.push(`${over.category} at ${Math.round((over.spent / over.limit) * 100)}% of its limit`);
    return { headline: lines.join(', '), value: v.spent, ...(v.limit ? { limit: v.limit } : {}), unit: d.currency, dates, urgency: (v.left ?? 0) < 0 ? 2 : over ? 1 : 0 };
  },
  trip: (d, view, now, today) => {
    const phase = tripPhase(d, today);
    const time = hhmm(now);
    const name = d.destination || 'Your trip';
    const where = d.destination ? { subject: d.destination } : {};
    // The first and last day come first, so other tiles can be read against the trip; then what is still to come.
    const span = d.start ? [{ at: d.start, label: `${name} starts`, kind: 'start' as const }, { at: d.end || d.start, label: `${name} ends`, kind: 'end' as const }] : [];
    const dates = [
      ...span,
      ...d.stops.filter((s) => s.date >= today && s.kind !== 'stay').sort(bySchedule).slice(0, 14).map((s) => ({
        at: s.time ? `${s.date}T${s.time}` : s.date, label: s.title, kind: s.kind === 'flight' || s.kind === 'train' ? 'departure' as const : 'stop' as const, ...(s.outdoors ? { outdoors: true } : {}), ...(s.place ? { subject: [s.place, d.destination].filter(Boolean).join(', ') } : {})
      }))
    ];
    if (view === 'packing') {
      const left = d.packing.filter((p) => !p.done).length;
      return { headline: d.packing.length ? (left ? `${left} left to pack` : 'Everything is packed') : 'No packing list yet', value: left, ...where, dates, urgency: left && phase === 'before' && daysBetween(today, d.start) <= 2 ? 2 : 0 };
    }
    if (phase === 'before') {
      const next = nextBooking(d, today, time);
      const days = daysBetween(today, d.start);
      return { headline: `${name} ${inDays(d.start, today)}${next && next.date !== d.start ? `, ${next.title} ${relativeDay(next.date, today)}` : ''}`, value: days, unit: 'days', ...where, dates, urgency: days <= 2 ? 2 : days <= 7 ? 1 : 0 };
    }
    if (phase === 'during') {
      const next = nextStop(d, today, time);
      return { headline: `Day ${tripDay(d, today)} of ${tripLength(d)} in ${name}. ${next && next.date === today ? `Next: ${next.title}${next.time ? ` at ${clock(next.time)}` : ''}` : stopsOn(d, today).length ? 'Nothing more today' : 'Nothing planned today'}`, ...where, dates, urgency: next && next.date === today ? 2 : 1 };
    }
    return { headline: phase === 'after' ? `${name} ended ${shortDay(d.end)}` : `${name}, no dates yet`, ...where, dates, urgency: 0 };
  },
  holdings: (d) => ({ headline: `${plural(new Set(d.lots.map((l) => l.symbol)).size, 'holding')}: ${[...new Set(d.lots.map((l) => l.symbol))].slice(0, 5).join(', ')}`, urgency: 0 }),
  kitchen: (d, view, _now, today) => {
    const left = d.shopping.filter((s) => !s.done).length;
    if (view === 'shopping') return { headline: left ? `${plural(left, 'thing')} to buy` : 'Nothing to buy', value: left, urgency: 0 };
    const tonight = d.plan.find((p) => p.date === today && p.meal === 'dinner');
    const recipe = d.recipes.find((r) => r.id === tonight?.recipeId);
    const name = recipe?.title ?? tonight?.text;
    const need = recipe ? missingFor(recipe, { ...d, shopping: d.shopping.filter((s) => !s.done) }).length : 0;
    return { headline: name ? `Tonight: ${name}${recipe?.minutes ? `, ${recipe.minutes} min` : ''}` : 'Nothing planned for dinner', urgency: name && need === 0 && left ? 1 : 0 };
  },
  study: (d, view, _now, today) => {
    if (view === 'week') {
      const w = studyWeek(d.sessions, today);
      return { headline: `${minutesWords(w.total)} this week${d.weeklyGoalMinutes ? ` of ${minutesWords(d.weeklyGoalMinutes)}` : ''}`, value: w.total, unit: 'min', urgency: 0 };
    }
    const list = nextUp(d, today);
    const dates = [
      ...d.courses.filter((c) => c.exam && c.exam >= today).map((c) => ({ at: c.exam!, label: `${c.name} exam`, kind: 'exam' as const })),
      ...d.deadlines.filter((x) => !x.done && x.due >= today).map((x) => ({ at: x.time ? `${x.due}T${x.time}` : x.due, label: x.title, kind: 'deadline' as const }))
    ].sort((a, b) => a.at.localeCompare(b.at));
    const first = list[0];
    if (!first) return { headline: 'Nothing due', dates, urgency: 0 };
    if (first.kind === 'cards') return { headline: `${plural(first.count, 'card')} to review`, value: first.count, dates, urgency: 1 };
    const name = first.kind === 'deadline' ? first.deadline.title : `${first.course.name} exam`;
    const day = first.kind === 'deadline' ? first.deadline.due : first.course.exam!;
    return { headline: first.days < 0 ? `${name} was due ${relativeDay(day, today)}` : `${name} ${dayWords(day, today)}`, dates, urgency: first.days <= 1 ? 3 : first.days <= 3 ? 2 : 1 };
  },
  habits: (d, _view, _now, today) => {
    const views = d.habits.filter((h) => !h.archived).map((h) => habitView(d, h, today));
    const left = views.filter((v) => !v.today && v.thisWeek < v.habit.perWeek);
    return { headline: left.length ? `${plural(left.length, 'habit')} left today: ${left.slice(0, 3).map((v) => v.habit.name).join(', ')}` : 'All done today', value: left.length, urgency: 0 };
  },
  pad: (d, view, now, today) => {
    if (view === 'countdown') {
      const next = [...d.countdowns].filter((c) => c.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
      if (!next) return { headline: 'No countdown', urgency: 0 };
      const left = countdownLeft(next, now, today);
      return { headline: `${next.title}: ${left.big}${left.unit ? ` ${left.unit}` : ''}`, value: left.days, unit: 'days', dates: [{ at: next.time ? `${next.date}T${next.time}` : next.date, label: next.title }], urgency: left.days <= 1 ? 2 : 0 };
    }
    if (view === 'note') return { headline: d.notes[0]?.text.split('\n').find((l) => l.trim())?.slice(0, 80) ?? 'No note', urgency: 0 };
    const open = d.checklist.filter((c) => !c.done);
    const due = open.filter((c) => c.due && c.due <= today).length;
    return { headline: open.length ? `${plural(open.length, 'thing')} to do: ${open.slice(0, 2).map((c) => c.text).join(', ')}` : 'Everything is done', value: open.length, dates: open.filter((c) => c.due).map((c) => ({ at: c.due!, label: c.text, kind: 'deadline' as const })), urgency: due ? 2 : 0 };
  },
  tripboard: (d, _view, _now, today) => {
    const board = researchOf(d);
    if (!board) return { headline: '', urgency: 0 };
    const trip = tripLine(d, board, today);
    const span = trip.span ? [{ at: trip.span.start, label: `${trip.subject} starts`, kind: 'start' as const, subject: board.brief.stops[0]?.name }, { at: trip.span.end, label: `${trip.subject} ends`, kind: 'end' as const }] : [];
    const plan = planDates(d, board, today).map((x) => ({ at: x.at, label: x.label, kind: x.travel ? 'departure' as const : 'stop' as const, ...(x.place ? { subject: x.place } : {}) }));
    const soon = trip.phase === 'before' ? (trip.daysLeft! <= 2 ? 2 : trip.daysLeft! <= 7 ? 1 : 0) : trip.phase === 'during' ? 1 : 0;
    return { headline: trip.headline, subject: trip.subject, dates: [...span, ...plan], ...(trip.also ? { also: trip.also } : {}), ...(trip.daysLeft !== undefined ? { value: trip.daysLeft, unit: 'days' } : {}), urgency: soon };
  },
  reading: (d, _view, _now, today) => ({ ...shelfLine(d, today), urgency: 0 }),
  belongings: (d) => {
    const line = watchLine(d);
    return { headline: line.say, value: line.open, urgency: line.fresh ? 2 : line.open ? 1 : 0 };
  },
  driving: (d) => ({ headline: d.cars.length ? `${plural(d.cars.length, 'car')} with your own figures` : 'Your driving is set', value: d.cars.length, urgency: 0 }),
  // How many, and never which.
  medicines: (d) => ({ headline: `${plural(d.medicines.length, 'medicine')} on your list`, value: d.medicines.length, urgency: 0 }),
  games: (d) => {
    const met = d.wishes.filter(isMet);
    return met.length
      ? { headline: met.length === 1 ? `${met[0].title} is at your price` : `${met.length} games are at your price`, value: met.length, urgency: 1 }
      : { headline: `${plural(d.wishes.length, 'game')} on your list`, value: d.wishes.length, urgency: 0 };
  }
};

export const summarizeDataset = (dataset: Dataset | null, view: string | undefined, now: Date): TileSummary => {
  if (!dataset || isEmptyDataset(dataset)) return { headline: '', state: 'empty', urgency: 0, private: true };
  try {
    const line = (read[dataset.kind] as (d: unknown, v: string | undefined, n: Date, t: string) => Line)(dataset.data, view, now, dayOf(now));
    return { ...line, headline: line.headline.slice(0, 200), state: 'ok', private: true };
  } catch {
    return { headline: '', state: 'error', urgency: 0, private: true };
  }
};
