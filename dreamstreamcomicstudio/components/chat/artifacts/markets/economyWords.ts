// Readings about the economy in words: what each one measures, how a reading stands in its own past, and figures with
// their units. The meanings are definitions. Nothing here says what a reading will lead to.
import type { EconEvent, MacroTile } from '../../../../apiTypes';
import { formatSigned } from '../kit';
import { parseDate } from '../kit/timeAxis';
import { dayText, daysFromToday } from '../marketWords';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** By series, then by what a release calls itself. The first that fits wins. */
const MEANS: [RegExp, string][] = [
  [/^(CPIAUCSL|CPIAUCNS)|consumer price|\bCPI\b|inflation/i, 'How much more the usual shopping of a household costs than a year before.'],
  [/^CPILFESL|core/i, 'Inflation without food and energy, whose prices jump around the most.'],
  [/^PCEPI|\bPCE\b|personal consumption/i, 'Inflation as the US central bank prefers to measure it, by what people really buy.'],
  [/^PPI|producer price|wholesale price/i, 'What companies pay each other for goods and services, before they reach a shop.'],
  [/^UNRATE|unemployment/i, 'The share of people who want to work, looked for a job and have none.'],
  [/^PAYEMS|jobs|payroll|employment/i, 'How many paid jobs were added in a month, farms left out.'],
  [/^ICSA|jobless|claims/i, 'How many people asked for unemployment money for the first time in a week.'],
  [/^(A191|GDP)|\bGDP\b|growth/i, 'How fast everything a country makes and does grew, with price rises taken out.'],
  [/^(FEDFUNDS|DFED)|fed funds|policy rate/i, 'What US banks charge each other overnight. The central bank steers it.'],
  [/^DGS|treasury|yield/i, 'What the US government pays a year to borrow for this long.'],
  [/^MORTGAGE|mortgage/i, 'The average rate on a new home loan in the US.'],
  [/^(RSAFS|RSXFS)|retail sales/i, 'What shops, sites and restaurants sold in a month.'],
  [/^UMCSENT|confidence|sentiment/i, 'How people feel about their own money and the economy, asked every month.'],
  [/^INDPRO|industrial production/i, 'How much factories, mines and power plants made.'],
  [/factory orders|durable/i, 'What was ordered from factories in a month.'],
  [/\bPMI\b|purchasing manager/i, 'What companies say about orders and work. Above 50 more of them grow than shrink.'],
  [/^HOUST|housing starts|building permits/i, 'How many new homes were begun.'],
  [/^CSUSHPI|house price|home price/i, 'What the same homes sell for, compared over time.']
];
export const meaningOf = (label: string, seriesId?: string): string | undefined => (seriesId ? MEANS.find(([r]) => r.test(seriesId))?.[1] : undefined) ?? MEANS.find(([r]) => r.test(label))?.[1];

export const numberText = (n: number): string => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
/** "%" stands on the figure; words that come after it ("over a year") are kept apart. */
export const withUnit = (text: string, unit?: string): string =>
  !unit ? text : unit.startsWith('%') ? `${text}%${unit.slice(1)}` : unit === 'pp' ? `${text} points` : unit.length <= 2 ? `${text}${unit}` : `${text} ${unit}`;
const inPercent = (t: MacroTile): boolean => Boolean(t.unit?.startsWith('%')) || t.unit === 'pp';
export const readingText = (t: MacroTile, n: number): string => withUnit(numberText(n), t.unit);
export const valueText = (t: MacroTile): string => (typeof t.value === 'number' ? (Number.isFinite(t.value) ? readingText(t, t.value) : '') : t.value ? withUnit(t.value, t.value.includes(t.unit?.[0] ?? '%') ? undefined : t.unit) : '');
/** The figure alone, and the words that belong to it. */
export const valueParts = (t: MacroTile): [string, string] => {
  const [figure, ...rest] = valueText(t).split(' ');
  return [figure, rest.join(' ')];
};
/** Percentages change by points. */
export const deltaText = (t: MacroTile): string => {
  if (!finite(t.delta)) return '';
  if (t.delta === 0) return 'no change';
  const text = formatSigned(t.delta, Math.abs(t.delta) >= 10 ? 0 : 2).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return inPercent(t) ? `${text} points` : withUnit(text, t.unit);
};

const DAILY = /^(DGS|T10|DFED|ICSA|MORTGAGE)/;
const QUARTERLY = /GDP|^A191/;
/** The period a reading is for: "Nov 2026", "Jul to Sep 2026", or the day of a daily series. `short` leaves out a year that is plain. */
export const periodOf = (date: string | undefined, seriesId = '', short = false): string => {
  if (!date) return '';
  const d = parseDate(date.slice(0, 10));
  if (Number.isNaN(d.getTime())) return '';
  const month = (at: Date, year: boolean) => at.toLocaleDateString(undefined, { month: 'short', ...(year ? { year: 'numeric' } : {}) });
  const year = !(short && Math.abs(Date.now() - d.getTime()) < 300 * 86_400_000);
  if (QUARTERLY.test(seriesId)) return `${month(d, false)} to ${month(new Date(d.getFullYear(), d.getMonth() + 2, 1), year)}`;
  return d.getDate() === 1 && !DAILY.test(seriesId) ? month(d, year) : dayText(date.slice(0, 10));
};
export const periodText = (t: MacroTile, short = false): string => periodOf(t.asOf, t.seriesId, short);

export const nextText = (t: MacroTile): string => {
  if (!t.nextRelease) return '';
  const days = daysFromToday(t.nextRelease);
  if (Number.isNaN(days) || days < 0) return '';
  return days === 0 ? 'Next reading today' : days === 1 ? 'Next reading tomorrow' : `Next reading ${dayText(t.nextRelease)}`;
};

/** How far a reading moved for its own usual size, so 0.1 points of unemployment can outrank 3,000 claims. */
const surprise = (t: MacroTile): number => {
  const line = (t.spark ?? []).filter(Number.isFinite);
  if (!finite(t.delta) || line.length < 4) return 0;
  const span = Math.max(...line) - Math.min(...line);
  return span > 0 ? Math.abs(t.delta) / span : 0;
};
export const mostMoved = (tiles: readonly MacroTile[]): MacroTile | undefined => [...tiles].sort((a, b) => surprise(b) - surprise(a)).find((t) => surprise(t) > 0) ?? tiles[0];
export const readingSentence = (t: MacroTile): string => {
  const moved = finite(t.delta) && t.delta !== 0 ? `, ${t.delta > 0 ? 'up' : 'down'} ${deltaText(t).replace(/^[+-]/, '')} on the reading before` : '';
  const period = periodText(t);
  return `${t.label}: ${valueText(t)}${period ? ` for ${period}` : ''}${moved}.`;
};

/** How the newest reading stands in the ones before: "The highest since Mar 2025." Said only when it goes back half a year or more. */
export const standsWords = (t: MacroTile): string => {
  const h = (t.history ?? []).filter((p) => finite(p.value));
  const last = h[h.length - 1];
  if (h.length < 6) return '';
  const values = h.map((p) => p.value);
  const range = `Between ${readingText(t, Math.min(...values))} and ${readingText(t, Math.max(...values))} since ${periodOf(h[0].date, t.seriesId)}.`;
  const long = (from: string) => Date.parse(last.date) - Date.parse(from) > 170 * 86_400_000;
  for (const [word, beats] of [['highest', (v: number) => v >= last.value], ['lowest', (v: number) => v <= last.value]] as const) {
    let i = h.length - 2;
    while (i >= 0 && !beats(h[i].value)) i -= 1;
    if (i < 0) return `The ${word} since these readings begin in ${periodOf(h[0].date, t.seriesId)}.`;
    if (long(h[i].date)) return `The ${word} since ${periodOf(h[i].date, t.seriesId)}.`;
  }
  return range;
};

// ---- Releases ----

const isDay = (time: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(time);
export const clock = (time: string): string => (isDay(time) ? '' : parseDate(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
export const timeOf = (e: EconEvent): number => parseDate(e.time).getTime();
/** A release known by its day only is not over until the day is. */
export const isOver = (e: EconEvent, now: number): boolean => (isDay(e.time) ? daysFromToday(e.time, now) < 0 : timeOf(e) <= now);

export const releaseDay = (time: string, now: number): string => {
  const days = daysFromToday(time, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  const text = dayText(time, now);
  return days > 1 && days < 7 ? `${parseDate(time).toLocaleDateString(undefined, { weekday: 'short' })}, ${text}` : text;
};
/** "in 3 hours, at 2:00 PM", "tomorrow at 8:30 AM", "on Fri, Jan 9". */
export const releaseDue = (time: string, now = Date.now()): string => {
  const days = daysFromToday(time, now);
  const at = clock(time);
  const minutes = Math.round((parseDate(time).getTime() - now) / 60_000);
  if (at && minutes >= 0 && minutes < 60) return minutes < 2 ? 'now' : `in ${minutes} minutes`;
  if (at && days === 0) return `in ${Math.round(minutes / 60)} ${Math.round(minutes / 60) === 1 ? 'hour' : 'hours'}, at ${at}`;
  const name = releaseDay(time, now);
  const day = name === 'Today' || name === 'Tomorrow' ? name.toLowerCase() : `on ${name}`;
  return at ? `${day} at ${at}` : day;
};

export const unitText = (v: string | number | undefined, unit?: string): string => {
  if (v === undefined || v === '') return '';
  const text = typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 3 }) : v;
  return unit && !text.includes(unit) ? (/^[%]$/.test(unit) ? `${text}${unit}` : `${text} ${unit}`) : text;
};
const SCALE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
/** The number in "142K" or "-0.5%", in full. */
export const numberIn = (v: string | number | undefined): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  const m = /([+-]?\d[\d,]*\.?\d*)\s*([KMBT])?/i.exec(v ?? '');
  return m ? Number(m[1].replace(/,/g, '')) * (SCALE[m[2]?.toUpperCase() ?? ''] ?? 1) : undefined;
};

/** What is expected against the last one; once it is out, what came in against what was expected. */
export const resultWords = (e: EconEvent): string => {
  const [came, wanted, last] = [unitText(e.actual, e.unit), unitText(e.forecast, e.unit), unitText(e.previous, e.unit)];
  const [a, f] = [numberIn(e.actual), numberIn(e.forecast)];
  if (came) return `${came}${wanted ? (a === undefined || f === undefined ? `, ${wanted} expected` : a === f ? ', as expected' : `, ${a > f ? 'more' : 'less'} than the ${wanted} expected`) : ''}${last ? `. ${last} the time before` : ''}`;
  return wanted ? `${wanted} expected${last ? `, ${last} last time` : ''}` : last ? `${last} last time` : '';
};
