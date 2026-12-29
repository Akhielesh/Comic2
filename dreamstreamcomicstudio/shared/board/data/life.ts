// Habits and measures, holdings, notes and countdowns.
import { addDays, atNoon, daysBetween, findDate, findTime, weekOf, weekStart, without } from './dates.js';
import type { CheckItem, Countdown, Habit, HabitsData, HoldingsData, Measure, MeasurePoint } from './types.js';

// --------------------------------------------------------------- habits ------

export const tickId = (habitId: string, day: string): string => `${habitId}@${day}`;
export const ticked = (d: HabitsData, habitId: string, day: string): boolean => d.ticks.some((t) => t.habitId === habitId && t.date === day);
export interface HabitView { habit: Habit; today: boolean; thisWeek: number; /** Weeks in a row that met the goal; this week counts once it is met. */ streakWeeks: number; last14: { day: string; done: boolean }[]; /** This week, Monday to Sunday: the days `thisWeek` counts. */ week: { day: string; done: boolean }[] }
export const habitView = (d: HabitsData, habit: Habit, today: string): HabitView => {
  const days = new Set(d.ticks.filter((t) => t.habitId === habit.id).map((t) => t.date));
  const inWeek = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((x) => days.has(x)).length;
  const start = weekStart(today);
  const thisWeek = inWeek(start);
  let streakWeeks = thisWeek >= habit.perWeek ? 1 : 0;
  for (let w = addDays(start, -7); inWeek(w) >= habit.perWeek && streakWeeks < 520; w = addDays(w, -7)) streakWeeks++;
  return { habit, today: days.has(today), thisWeek, streakWeeks, last14: Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((day) => ({ day, done: days.has(day) })), week: weekOf(today).map((day) => ({ day, done: days.has(day) })) };
};
/** "Read 5x a week", "gym three times a week", "walk daily". */
export const parseHabit = (text: string): { name: string; perWeek: number } | null => {
  let s = text.trim();
  if (!s) return null;
  let perWeek = 7;
  const words: Record<string, number> = { once: 1, twice: 2, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  const m = /\b(\d|once|twice|one|two|three|four|five|six|seven)\s*(?:x|times?)?\s*(?:a|per|\/)\s*week\b|\bweekly\b|\b(?:every ?day|daily|each day)\b|\bweekdays\b/i.exec(s);
  if (m) {
    perWeek = m[1] ? (words[m[1].toLowerCase()] ?? Number(m[1])) : /weekly/i.test(m[0]) ? 1 : /weekdays/i.test(m[0]) ? 5 : 7;
    s = without(s, [{ start: m.index, end: m.index + m[0].length }]);
  }
  return s ? { name: s[0].toUpperCase() + s.slice(1, 60), perWeek: Math.min(7, Math.max(1, perWeek)) } : null;
};
export interface QuickPoint { value: number; date: string; measure?: Measure; name?: string; unit: string }
/** "7.5", "Sleep 7.5 h yesterday". Without a name it is about the measure on show. */
export const parsePoint = (text: string, d: HabitsData, shown: Measure | undefined, today: string): QuickPoint | null => {
  const date = findDate(text, { today, lean: 'past' });
  const rest = without(text, [date]);
  const m = /(-?\d+(?:[.,]\d+)?)\s*([a-z%]{1,8})?/i.exec(rest);
  if (!m) return null;
  const name = without(rest, [{ start: m.index, end: m.index + m[0].length }]);
  const measure = name ? d.measures.find((x) => x.name.toLowerCase() === name.toLowerCase()) : shown;
  if (!name && !shown) return null;
  return { value: Number(m[1].replace(',', '.')), date: date && date.day <= today ? date.day : today, measure, name: name ? name[0].toUpperCase() + name.slice(1, 40) : undefined, unit: m[2] ?? '' };
};
const UNIT_NAMES: [string, RegExp][] = [['h', /^(?:h|hr|hrs|hours?)$/i], ['min', /^(?:m|mins?|minutes?)$/i], ['kg', /^(?:kg|kgs|kilos?)$/i], ['lb', /^(?:lbs?|pounds?)$/i], ['st', /^(?:st|stones?)$/i], ['km', /^(?:km|kms)$/i], ['mi', /^(?:mi|miles?)$/i]];
const unitKey = (u: string) => UNIT_NAMES.find(([, re]) => re.test(u))?.[0] ?? u.toLowerCase();
/** The unit a measure is kept in, when a number was given in another one: 180 lb is not 180 kg. */
export const otherUnit = (p: QuickPoint): string | null => (p.measure?.unit && p.unit && unitKey(p.unit) !== unitKey(p.measure.unit) ? p.measure.unit : null);
/** One number a day for each measure: a second one the same day takes the first one's place. */
export const withPoint = (d: HabitsData, made: Measure, p: Omit<MeasurePoint, 'measureId'>): HabitsData => ({
  ...d,
  measures: d.measures.some((m) => m.id === made.id) ? d.measures : [...d.measures, made],
  points: [...d.points.filter((q) => !(q.measureId === made.id && q.date === p.date)), { ...p, measureId: made.id }]
});
export const pointsOf = (d: HabitsData, measureId: string): MeasurePoint[] => d.points.filter((p) => p.measureId === measureId).sort((a, b) => a.date.localeCompare(b.date));

// ------------------------------------------------------------- holdings ------

export interface Quote { price: number; currency?: string; changePct?: number; name?: string }
export interface Position { symbol: string; name?: string; shares: number; cost?: number; price?: number; value?: number; dayChange?: number; gain?: number; gainPct?: number; share?: number }
/** Added up on this device: only the symbols are ever sent to look up a price. */
export const positions = (h: HoldingsData, quotes: Readonly<Record<string, Quote>>): Position[] => {
  const by = new Map<string, Position & { costed: number }>();
  for (const l of h.lots) {
    const p = by.get(l.symbol) ?? { symbol: l.symbol, name: l.name, shares: 0, cost: 0, costed: 0 };
    p.shares += l.shares;
    if (l.costPerShare !== undefined) {
      p.cost = (p.cost ?? 0) + l.costPerShare * l.shares;
      p.costed += l.shares;
    }
    p.name ??= l.name;
    by.set(l.symbol, p);
  }
  const list = [...by.values()].map(({ costed, ...p }): Position => {
    const q = quotes[p.symbol];
    // A gain needs a cost for every share; part of one would be a wrong number.
    const full = costed > 0 && Math.abs(costed - p.shares) < 1e-6;
    const value = q ? q.price * p.shares : undefined;
    const cost = full ? p.cost : undefined;
    return {
      ...p, cost, name: p.name ?? q?.name, price: q?.price, value,
      dayChange: q && q.changePct !== undefined && value !== undefined ? value - value / (1 + q.changePct / 100) : undefined,
      gain: value !== undefined && cost !== undefined ? value - cost : undefined,
      gainPct: value !== undefined && cost ? ((value - cost) / cost) * 100 : undefined
    };
  });
  const total = list.reduce((s, p) => s + (p.value ?? 0), 0);
  return list.map((p) => ({ ...p, share: total && p.value !== undefined ? p.value / total : undefined })).sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.symbol.localeCompare(b.symbol));
};
/** "10 AAPL @ 150", "AAPL 10 150". */
export const parseLot = (text: string): { symbol: string; shares: number; costPerShare?: number } | null => {
  const s = text.trim().replace(/shares?\s+(?:of\s+)?/i, ' ').replace(/,(?=\d{3}\b)/g, '');
  const sym = /(?:^|\s)([A-Za-z][A-Za-z0-9.^-]{0,9})(?=\s|$)/.exec(s.replace(/\s(?:at|@)\s?/gi, ' '));
  const nums = [...s.matchAll(/(?:^|[\s@$\u20ac\u00a3\u00a5\u20b9\u20a9])(\d+(?:\.\d+)?)(?=\s|$|@)/g)].map((m) => Number(m[1]));
  if (!sym || !nums.length || !(nums[0] > 0)) return null;
  return { symbol: sym[1].toUpperCase(), shares: nums[0], ...(nums[1] ? { costPerShare: nums[1] } : {}) };
};

// ------------------------------------------------------------------ pad ------

export interface Left { past: boolean; big: string; unit: string; days: number }
/** Days while it is far, hours and minutes inside two days, and how long ago once it is past. */
export const countdownLeft = (c: Pick<Countdown, 'date' | 'time'>, now: Date, today: string): Left => {
  const days = daysBetween(today, c.date);
  if (c.time) {
    const at = atNoon(c.date);
    const [h, m] = c.time.split(':').map(Number);
    at.setHours(h, m, 0, 0);
    const mins = Math.round((at.getTime() - now.getTime()) / 60_000);
    if (mins > 0 && mins < 48 * 60) return mins < 60 ? { past: false, big: String(mins), unit: mins === 1 ? 'minute' : 'minutes', days } : { past: false, big: `${Math.floor(mins / 60)}h ${mins % 60}m`, unit: 'to go', days };
    if (mins <= 0 && days === 0) return { past: true, big: 'Now', unit: '', days };
  }
  if (days === 0) return { past: false, big: 'Today', unit: '', days };
  const n = Math.abs(days);
  return { past: days < 0, big: String(n), unit: n === 1 ? 'day' : 'days', days };
};
/** "Call the plumber tomorrow". */
export const parseItem = (text: string, today: string): Pick<CheckItem, 'text' | 'due'> | null => {
  const date = findDate(text, { today, lean: 'future' });
  const words = without(text, [date]) || text.trim();
  return words ? { text: words[0].toUpperCase() + words.slice(1, 600), ...(date ? { due: date.day } : {}) } : null;
};
const FEASTS: [RegExp, string][] = [
  [/\bchristmas\s+eve\b/i, '12-24'], [/\bchristmas\b/i, '12-25'], [/\bnew\s+year'?s'?\s+eve\b/i, '12-31'], [/\bnew\s+year(?:'?s)?(?:'?\s+day)?\b/i, '01-01'], [/\bvalentine'?s(?:'?\s+day)?\b/i, '02-14'], [/\bhalloween\b/i, '10-31']
];
/** The next time a day everybody knows by name comes round. It keeps its name in the title. */
const feastDay = (text: string, today: string): string | null => {
  const day = FEASTS.find(([re]) => re.test(text))?.[1];
  const year = Number(today.slice(0, 4));
  return day ? (`${year}-${day}` >= today ? `${year}-${day}` : `${year + 1}-${day}`) : null;
};
/** "Mum's birthday 14 March 6pm", "Christmas". */
export const parseCountdown = (text: string, today: string): { title: string; date: string; time?: string } | null => {
  const date = findDate(text, { today, lean: 'future' });
  const day = date?.day ?? feastDay(text.replace(/\u2019/g, "'"), today);
  if (!day) return null;
  const time = findTime(text);
  // Cut one at a time, so "on March 14 at 9am" leaves neither of its small words behind.
  const rest = without(text, [time]);
  const title = without(rest, [findDate(rest, { today, lean: 'future' })]);
  return title ? { title: title[0].toUpperCase() + title.slice(1, 80), date: day, ...(time ? { time: time.time } : {}) } : null;
};
