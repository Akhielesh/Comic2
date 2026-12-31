// Two choices of dates, said as the differences a person would weigh. The figures are shared/trip/when.ts compareViews;
// here they become the numbers a table shows and one sentence that leads it. A change is taken between the numbers as
// they are written, so the row always adds up on screen.
import type { TripBoardData, TripMonthMood } from '../../../shared/trip/types';
import { compareViews, type EventView, type TripDiff, type TripView } from '../../../shared/trip/when';
import { BASIS_WORDS, formatMinutes, formatMoney, formatMonth, formatSpan, isQuoted, PER_WORDS } from './format';
import { nightsWords, sameMonth, sameWhen, wetWords } from './railModel';
import { inUnit, type TempUnit } from './temperature';

export interface CompareRow {
  key: TripDiff['what'] | 'crowds';
  label: string;
  a: string;
  b: string;
  /** "$210 more", "4° warmer". */
  change: string;
  /** Said when the two are known in different ways, so the change is only a hint. */
  caution?: string;
}

const LABEL: Record<TripDiff['what'], string> = {
  flight: 'Flight', stay: 'Room', total: 'Whole trip, low end', high: 'Usual day high', low: 'Usual night low', rain: 'Days with rain', daylight: 'Daylight', nights: 'Nights'
};
/** Up, then down. */
const WAY: Record<TripDiff['what'], [string, string]> = {
  flight: ['more', 'less'], stay: ['more', 'less'], total: ['more', 'less'], high: ['warmer', 'cooler'], low: ['warmer', 'cooler'], rain: ['more', 'fewer'], daylight: ['longer', 'shorter'], nights: ['more', 'fewer']
};
const ORDER: readonly TripDiff['what'][] = ['total', 'flight', 'stay', 'high', 'low', 'rain', 'daylight', 'nights'];

/** The two values and their difference as they are written, in the reader's units. */
const written = (d: TripDiff, unit: TempUnit): { a: number; b: number; change: number; say(n: number): string } => {
  if (d.unit === 'money') {
    const [a, b] = [Math.round(d.a), Math.round(d.b)];
    return { a, b, change: b - a, say: (n) => formatMoney(n, d.currency ?? '') };
  }
  if (d.unit === 'celsius') {
    const [a, b] = [Math.round(inUnit(d.a, unit)), Math.round(inUnit(d.b, unit))];
    return { a, b, change: b - a, say: (n) => `${n}°` };
  }
  if (d.unit === 'hours') {
    const [a, b] = [Math.round(d.a * 60), Math.round(d.b * 60)];
    return { a, b, change: b - a, say: formatMinutes };
  }
  return { a: d.a, b: d.b, change: d.b - d.a, say: String };
};

const cautionFor = (d: TripDiff, a: TripView, b: TripView): string | undefined => {
  if (d.like) return undefined;
  if (d.what === 'flight' || d.what === 'stay') {
    const [pa, pb] = d.what === 'flight' ? [a.fare, b.fare] : [a.stay, b.stay];
    if (pa?.stale || pb?.stale) return pa?.stale && pb?.stale ? 'Both were seen for other dates' : 'One was seen for other dates';
    return pa && pb && pa.basis !== pb.basis ? `One is ${asKnown(pa.basis)}, the other ${asKnown(pb.basis)}` : 'The two do not cover the same thing';
  }
  if (d.what === 'total') return [a, b].some((v) => v.budget?.lines.some((l) => l.seenFor)) ? 'Some prices were seen for other dates' : 'Some lines are known in different ways';
  if (a.climate[0]?.from !== b.climate[0]?.from) return 'One is a forecast, the other what is usual';
  return `Counted over ${a.climate[0]?.days ?? a.when.nights + 1} and ${b.climate[0]?.days ?? b.when.nights + 1} days`;
};
const asKnown = (basis: keyof typeof BASIS_WORDS): string => (isQuoted(basis) ? `a ${BASIS_WORDS[basis]}` : basis === 'estimate' ? 'an estimate' : BASIS_WORDS[basis]);

const wetIn = (v: TripView): string => (v.climate[0] ? wetWords(v.climate[0].wetDays, v.climate[0].days).replace(/your (\d+) days$/, '$1') : '');

const CROWDS: Record<TripMonthMood['crowds'], string> = { quiet: 'quiet', normal: 'normal', busy: 'busy' };

export const compareRows = (board: TripBoardData, a: TripView, b: TripView, unit: TempUnit): CompareRow[] => {
  const diffs = compareViews(board, a, b);
  const rows = ORDER.flatMap((what): CompareRow[] => {
    const d = diffs.find((x) => x.what === what);
    if (!d) return [];
    const w = written(d, unit);
    if (!w.change) return [];
    const per = what === 'flight' ? a.fare : what === 'stay' ? a.stay : null;
    const caution = cautionFor(d, a, b);
    return [{
      key: what,
      label: per ? `${LABEL[what]} ${PER_WORDS[per.per]}, from` : LABEL[what],
      a: what === 'rain' ? wetIn(a) : w.say(w.a),
      b: what === 'rain' ? wetIn(b) : w.say(w.b),
      change: `${w.say(Math.abs(w.change))} ${WAY[what][w.change > 0 ? 0 : 1]}`,
      ...(caution ? { caution } : {})
    }];
  });
  if (a.mood && b.mood && a.mood.crowds !== b.mood.crowds) {
    const rank = { quiet: 0, normal: 1, busy: 2 };
    rows.push({ key: 'crowds', label: 'Crowds', a: CROWDS[a.mood.crowds], b: CROWDS[b.mood.crowds], change: rank[b.mood.crowds] > rank[a.mood.crowds] ? 'busier' : 'quieter' });
  }
  return rows;
};

/** What moved, in the words that stand beside each figure while the dates are being changed. */
export type Since = Partial<Record<CompareRow['key'], string>>;
/** Nothing to say while the dates are the ones it is measured against. Money that is not quite like for like is "about". */
export const sinceThen = (board: TripBoardData, then: TripView, now: TripView, unit: TempUnit): Since => {
  if (sameWhen(then.when, now.when)) return {};
  return Object.fromEntries(compareRows(board, then, now, unit).map((r) => {
    if (r.key === 'rain') return [r.key, `${r.change} ${/^1 /.test(r.change) ? 'day' : 'days'}`];
    return [r.key, r.caution && (r.key === 'total' || r.key === 'flight' || r.key === 'stay') ? `about ${r.change}` : r.change];
  }));
};

/** The short name of a choice in a sentence: its month, or its days when both are in the same one. */
export const nameOf = (view: TripView, other: TripView): string =>
  sameMonth(view.when.start, other.when.start) ? formatSpan(view.when.start, view.end) : `${formatMonth(view.month)}${view.month.slice(0, 4) === other.month.slice(0, 4) ? '' : ` ${view.month.slice(0, 4)}`}`;

/** "June costs $420 more in all and is 4° warmer, with 3 fewer rainy days." */
export const compareSentence = (board: TripBoardData, a: TripView, b: TripView, unit: TempUnit): string => {
  const rows = compareRows(board, a, b, unit);
  const of = (key: CompareRow['key']) => rows.find((r) => r.key === key)?.change;
  const name = nameOf(b, a);
  const total = of('total');
  const flight = of('flight');
  const cost = total ? `costs ${total} in all` : flight ? `costs ${flight} for ${a.fare?.per === 'person' ? 'each flight ticket' : 'the flights'}` : null;
  const warm = of('high') ? `is ${of('high')}` : null;
  const rain = of('rain') ? `${of('rain')} rainy ${/^1 /.test(of('rain')!) ? 'day' : 'days'}` : null;
  const parts = [cost, warm].filter(Boolean);
  const longer = b.when.nights - a.when.nights;
  const length = longer ? `${nightsWords(Math.abs(longer))} ${longer > 0 ? 'longer' : 'shorter'}` : null;
  if (parts.length) return `${name} ${parts.join(' and ')}${rain ? `, with ${rain}` : ''}.${length ? ` It is ${length}${total ? ', which is part of the difference' : ''}.` : ''}`;
  if (rain) return `${name} has ${rain}.${length ? ` It is ${length}.` : ''}`;
  if (length) return `${name} is ${length}.`;
  return a.climate[0] && b.climate[0] ? `${name} is much the same.` : 'Nothing is known for both dates that could be compared.';
};

/** What could not be compared, and why. */
export const compareGaps = (a: TripView, b: TripView): string | null => {
  const none = [a, b].filter((v) => !v.fare).map((v) => formatMonth(v.month));
  if (!none.length) return null;
  return `No fare was found for ${[...new Set(none)].join(' or ')}, so flights are not compared.`;
};

export const onlyOn = (a: TripView, b: TripView): { kept: EventView[]; now: EventView[] } => {
  const key = (e: EventView) => `${e.key}|${e.on.from}`;
  return { kept: a.events.filter((e) => !b.events.some((x) => key(x) === key(e))), now: b.events.filter((e) => !a.events.some((x) => key(x) === key(e))) };
};
