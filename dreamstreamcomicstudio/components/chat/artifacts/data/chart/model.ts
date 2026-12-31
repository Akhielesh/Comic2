// A chart read once: what is along the bottom, which kinds of drawing suit it, what it says and what is worth pointing at.
// Pure, so every sentence and every choice here is held by tests. The drawings are in the files beside this one.
import type { ChartArtifact, DataChartSeries } from '../../../../../apiTypes';
import { changeBetween, correlation, formatDatum, isCountUnit, isLevelUnit, listWords, midSentence, percentText } from '../figures';

export type View = 'line' | 'bars' | 'stacked' | 'share' | 'ring' | 'dots' | 'table';
export const VIEW_NAME: Record<View, string> = { line: 'Line', bars: 'Bars', stacked: 'Stacked', share: 'Share', ring: 'Ring', dots: 'Dots', table: 'Table' };

/** What stands along the bottom: dates, numbers, things with an order of their own (months, quarters), or plain names. */
export type AxisKind = 'time' | 'numbers' | 'order' | 'names';

export interface Serie {
  index: number;
  name: string;
  color: string;
  values: number[];
}

export interface ChartModel {
  labels: string[];
  /** Where each label sits along the bottom, 0 to 1: true distances for dates and numbers. */
  at: number[];
  axis: AxisKind;
  series: Serie[];
  unit?: string;
  views: View[];
  first: View;
  /** One whole split into parts. */
  parts: boolean;
  /** Adding the series up means something. */
  adds: boolean;
  shade: boolean;
  fromZero: boolean;
  /** The figures are changes: every one is written with its sign. */
  signed?: boolean;
  /** What the two directions of a plot of points are called. */
  names?: { x?: string; y?: string };
}

/** A figure of this chart as people read it. */
export const figure = (chart: Pick<ChartModel, 'unit' | 'signed'>, v: number): string => (chart.signed && Number.isFinite(v) ? `${v > 0 ? '+' : ''}${percentText(v)}` : formatDatum(v, chart.unit));

const nameOf = (x: number | string): string => String(x);
const ISO = /^\d{4}(-\d\d){1,2}(T|$)/;
const YEAR = /^(?:1[89]|20)\d\d$/;

/**
 * The bottom axis of several series: every x any of them has, in order, and each series' value there (NaN where it has
 * none). Series that repeat a label ("T" for Tuesday and Thursday) can only be lined up by position.
 */
export const alignSeries = (series: DataChartSeries[], places?: readonly (string | number)[]): { labels: string[]; values: number[][] } => {
  const value = (y: number | null | undefined) => (typeof y === 'number' && Number.isFinite(y) ? y : NaN);
  const repeats = series.some((s) => new Set(s.points.map((p) => p.x)).size !== s.points.length);
  const longest = series.reduce<DataChartSeries | null>((a, b) => (!a || b.points.length > a.points.length ? b : a), null);
  if (repeats || !longest) {
    const xs = longest?.points.map((p) => p.x) ?? [];
    return { labels: xs.map(nameOf), values: series.map((s) => xs.map((_, i) => value(s.points[i]?.y))) };
  }
  const known = places?.length && series.every((s) => s.points.every((p) => places.some((x) => nameOf(x) === nameOf(p.x)))) ? [...places] : null;
  const xs: (number | string)[] = known ?? longest.points.map((p) => p.x);
  const seen = new Set(xs.map(nameOf));
  const start = xs.length;
  for (const s of series) {
    for (const p of s.points) {
      if (seen.has(nameOf(p.x))) continue;
      seen.add(nameOf(p.x));
      xs.push(p.x);
    }
  }
  // Numbers and ISO dates have an order of their own; other labels keep the one they came in.
  if (xs.length > start) {
    if (xs.every((x) => typeof x === 'number')) xs.sort((a, b) => Number(a) - Number(b));
    else if (xs.every((x) => /^\d{4}(-\d\d){0,2}(T|$)/.test(String(x)))) xs.sort((a, b) => String(a).localeCompare(String(b)));
  }
  const at = series.map((s) => new Map(s.points.map((p) => [nameOf(p.x), p.y])));
  return { labels: xs.map(nameOf), values: at.map((m) => xs.map((x) => value(m.get(nameOf(x))))) };
};

const ORDERED = [
  /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s+'?\d{2,4})?$/i,
  /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?$|^[mtwfs]$/i,
  /^(?:q[1-4](?:\s*[/’' -]?\s*(?:fy)?\d{2,4})?|(?:fy)?\d{2,4}\s*[/ -]?\s*q[1-4])$/i,
  /^(?:week|w|day|d|month|year|hour|round|lap|stage|step|h)\s*\d+$/i,
  /^\d{1,2}(?::\d\d)?\s*(?:am|pm)$|^\d{1,2}:\d\d$/i,
  /^(?:fy\s*'?\d{2,4}|\d{4}\s*[/–-]\s*\d{2,4})$/i
];

/** Days of a week and hours of a day come round again: their first and last say nothing about a trend. */
const comesRound = (labels: readonly string[]): boolean => [ORDERED[1], ORDERED[4]].some((one) => labels.every((l) => one.test(l.trim())));

/** Local midnight for a day, so a date never slips to the day before. */
const stampOf = (label: string): number => {
  const m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(label);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3] ?? 1)).getTime();
  return YEAR.test(label) ? new Date(Number(label), 0, 1).getTime() : Date.parse(label);
};

const axisOf = (labels: readonly string[], line: boolean): AxisKind => {
  if (!labels.length) return 'names';
  if (labels.every((l) => ISO.test(l) && Number.isFinite(stampOf(l)))) return 'time';
  if (labels.length > 1 && labels.every((l) => YEAR.test(l))) return 'time';
  if (labels.every((l) => l.trim() !== '' && Number.isFinite(Number(l)))) return 'numbers';
  if (ORDERED.some((one) => labels.every((l) => one.test(l.trim())))) return 'order';
  return line ? 'order' : 'names';
};

const placesOf = (labels: readonly string[], axis: AxisKind): number[] => {
  const even = labels.map((_, i) => (labels.length > 1 ? i / (labels.length - 1) : 0.5));
  if (axis !== 'time' && axis !== 'numbers') return even;
  const at = labels.map(axis === 'time' ? stampOf : Number);
  const [lo, hi] = [at[0], at[at.length - 1]];
  // Only when they run one way: a list out of order is drawn in the order it came.
  if (!(hi > lo) || at.some((v, i) => i > 0 && v <= at[i - 1])) return even;
  return at.map((v) => (v - lo) / (hi - lo));
};

const MANY_BARS = 48;

export const readChart = (data: ChartArtifact, palette: readonly string[]): ChartModel | null => {
  const given = (Array.isArray(data.series) ? data.series : []).filter((s) => s && Array.isArray(s.points) && s.points.some((p) => p && typeof p.y === 'number' && Number.isFinite(p.y)));
  if (!given.length) return null;
  const { labels, values } = alignSeries(given, data.labels);
  const only = given.length === 1;
  const series: Serie[] = given.map((s, i) => ({ index: i, name: s.name || (only ? data.yLabel || data.title || 'Value' : `Series ${i + 1}`), color: s.color || palette[i % palette.length], values: values[i] }));
  const line = data.variant === 'line' || data.variant === 'area';
  const axis = axisOf(labels, line);
  const all = values.flat().filter(Number.isFinite);
  const positive = all.every((v) => v >= 0) && all.some((v) => v > 0);
  const asked = data.variant === 'pie' || data.variant === 'donut';
  const sum = only ? all.reduce((a, b) => a + b, 0) : 0;
  const parts = only && positive && labels.length > 1 && (asked || (data.unit === '%' && axis === 'names' && Math.abs(sum - 100) <= 1));
  const adds = !only && positive && (data.variant === 'stacked-bar' || isCountUnit(data.unit));
  const base = { labels, axis, at: placesOf(labels, axis), series, unit: data.unit, parts, adds, shade: data.variant === 'area' && only, fromZero: data.yFromZero === true || data.variant === 'area', names: { x: data.xLabel, y: data.yLabel } };
  if (data.variant === 'scatter' && (axis === 'numbers' || axis === 'time')) return { ...base, views: ['dots', 'table'], first: 'dots' };
  const views: View[] = [];
  if (parts) views.push('ring');
  if (axis !== 'names' && labels.length > 2) views.push('line');
  if (labels.length <= MANY_BARS || axis === 'names') views.push('bars');
  if (adds && labels.length <= MANY_BARS) views.push('stacked', 'share');
  views.push('table');
  const wanted: View = asked ? 'ring' : line || data.variant === 'scatter' ? 'line' : data.variant === 'stacked-bar' ? 'stacked' : 'bars';
  return { ...base, views, first: views.includes(wanted) ? wanted : views[0] };
};

const formats = new Map<string, Intl.DateTimeFormat>();
const dated = (stamp: number, key: string, options: Intl.DateTimeFormatOptions): string => {
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(undefined, options)));
  return f.format(stamp);
};

/** A place on the bottom axis as a person says it. `short` is for the axis itself. */
export const placeName = (chart: Pick<ChartModel, 'labels' | 'axis'>, i: number, short = false): string => {
  const label = chart.labels[i] ?? '';
  if (chart.axis !== 'time' || YEAR.test(label)) return label;
  const at = stampOf(label);
  const span = Math.abs(stampOf(chart.labels[chart.labels.length - 1]) - stampOf(chart.labels[0])) / 86_400_000;
  if (/^\d{4}-\d\d$/.test(label)) return dated(at, span > 330 || !short ? 'my' : 'm', { month: 'short', ...(span > 330 || !short ? { year: 'numeric' } : {}) });
  if (/T\d\d:/.test(label)) return short && span <= 1 ? dated(at, 't', { hour: 'numeric', minute: '2-digit' }) : dated(at, 'dt', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (short && span > 330) return dated(at, 'my', { month: 'short', year: 'numeric' });
  return dated(at, short ? 'd' : 'dy', { month: 'short', day: 'numeric', ...(short ? {} : { year: 'numeric' }) });
};

// ── What it says ────────────────────────────────────────────────────────────

interface Spot {
  serie: Serie;
  i: number;
  value: number;
}
const spotsOf = (series: readonly Serie[]): Spot[] => series.flatMap((serie) => serie.values.map((value, i) => ({ serie, i, value }))).filter((s) => Number.isFinite(s.value));
const topOf = (spots: readonly Spot[]) => spots.reduce((a, b) => (b.value > a.value ? b : a));
const footOf = (spots: readonly Spot[]) => spots.reduce((a, b) => (b.value < a.value ? b : a));
const endsOf = (s: Serie): [number, number] | null => {
  const first = s.values.findIndex(Number.isFinite);
  let last = s.values.length - 1;
  while (last > first && !Number.isFinite(s.values[last])) last -= 1;
  return first >= 0 && last > first ? [first, last] : null;
};
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** How one figure stands against another: "18% more", "2.3 times as much", "5 points less". */
export const against = (value: number, base: number, unit?: string): string => {
  if (!Number.isFinite(value) || !Number.isFinite(base)) return '';
  if (value === base) return 'the same';
  const way = value > base ? 'more' : 'less';
  if (isLevelUnit(unit)) return `${Math.round(Math.abs(value - base) * 10) / 10} points ${way}`;
  if (value <= 0 || base <= 0) return `${formatDatum(Math.abs(value - base), unit)} ${way}`;
  if (value / base >= 2) return `${Math.round((value / base) * 10) / 10} times as much`;
  const p = percentText(Math.abs(value / base - 1) * 100);
  return p === '0%' ? 'about the same' : `${p} ${way}`;
};

/** The chart in a sentence or two. Only what the visible series show, and nothing the numbers do not carry. */
export const tellChart = (chart: ChartModel, series: readonly Serie[] = chart.series, view: View = chart.first): string => {
  const { unit, labels } = chart;
  const say = (v: number) => figure(chart, v);
  const spots = spotsOf(series);
  if (!spots.length) return '';
  if (view === 'dots' || (view === 'table' && chart.first === 'dots')) return tellDots(chart, series);
  if (spots.length === 1) return `One figure: ${placeName(chart, spots[0].i)}, ${say(spots[0].value)}.`;
  const [top, foot] = [topOf(spots), footOf(spots)];
  if (top.value === foot.value) return `Every figure is the same, ${say(top.value)}.`;
  const only = series.length === 1 ? series[0] : null;

  if (chart.parts && only) {
    const whole = spots.reduce((a, s) => a + s.value, 0);
    const order = [...spots].sort((a, b) => b.value - a.value);
    const share = (s: Spot) => percentText((s.value / whole) * 100);
    const level = order.filter((s) => s.value === order[0].value);
    const lead = level.length > 1 ? `${listWords(level.slice(0, 3).map((s) => labels[s.i]))} are the largest parts, ${share(order[0])} each.` : `${labels[order[0].i]} is the largest part, ${share(order[0])}.`;
    if (order.length < 4 || level.length > 1) return lead;
    return `${lead} With ${labels[order[1].i]} it makes ${percentText(((order[0].value + order[1].value) / whole) * 100)}.`;
  }

  if (chart.axis === 'names') {
    if (only) {
      const tops = spots.filter((s) => s.value === top.value);
      const feet = spots.filter((s) => s.value === foot.value);
      const who = (set: Spot[]) => (set.length < 3 ? listWords(set.map((s) => labels[s.i])) : `${set.length} of them`);
      const times = foot.value > 0 && !isLevelUnit(unit) && top.value / foot.value >= 1.5 ? `, ${Math.round((top.value / foot.value) * 10) / 10} times the lowest` : '';
      return `Highest: ${who(tops)}, ${say(top.value)}${times}. Lowest: ${who(feet)}, ${say(foot.value)}.`;
    }
    const full = labels.map((_, i) => i).filter((i) => series.every((s) => Number.isFinite(s.values[i])));
    const wins = series.map((s) => full.filter((i) => series.every((o) => o === s || s.values[i] > o.values[i])).length);
    const best = wins.indexOf(Math.max(...wins));
    if (series.length === 2 && full.length > 1) {
      const [a, b] = series;
      const gap = full.reduce((x, y) => (Math.abs(a.values[y] - b.values[y]) > Math.abs(a.values[x] - b.values[x]) ? y : x));
      const widest = `Widest gap: ${labels[gap]}, ${say(a.values[gap])} and ${say(b.values[gap])}.`;
      if (wins[0] === wins[1]) return `${a.name} and ${midSentence(b.name)} are each ahead in ${wins[0]} of ${full.length}. ${widest}`;
      return `${series[best].name} is ahead in ${wins[best] === full.length ? `all ${full.length}` : `${wins[best]} of ${full.length}`}. ${widest}`;
    }
    const lead = full.length && wins[best] > full.length / 2 ? `${series[best].name} is highest in ${wins[best] === full.length ? `all ${full.length}` : `${wins[best]} of ${full.length}`}. ` : '';
    return `${lead}The highest figure is ${say(top.value)}, ${top.serie.name} in ${labels[top.i]}.`;
  }

  if (only && comesRound(labels) && spots.length > 2) {
    const mean = Number((spots.reduce((a, s) => a + s.value, 0) / spots.length).toPrecision(3));
    return `Highest: ${placeName(chart, top.i)}, ${say(top.value)}. Lowest: ${placeName(chart, foot.i)}, ${say(foot.value)}. The average is about ${say(mean)}.`;
  }

  if (only) {
    const ends = endsOf(only);
    if (!ends) return `Highest: ${placeName(chart, top.i)}, ${say(top.value)}.`;
    const [a, b] = ends;
    const move = changeBetween(only.values[a], only.values[b], unit);
    const trip = `from ${say(only.values[a])} (${placeName(chart, a)}) to ${say(only.values[b])} (${placeName(chart, b)})`;
    const lead = move.dir === 0 ? `It ends where it started, at ${say(only.values[b])}.` : /times/.test(move.words) ? `It grew to ${move.words}, ${trip}.` : `${capital(move.words)}, ${trip}.`;
    // Going below zero is the news, whatever the peak was.
    if (foot.value < 0 && only.values[a] >= 0 && only.values[b] >= 0) return `${lead} Lowest: ${say(foot.value)}, ${placeName(chart, foot.i)}.`;
    // The ends are said already; the peak is news only when it is neither of them.
    if (top.i !== a && top.i !== b) return `${lead} Highest: ${say(top.value)}, ${placeName(chart, top.i)}.`;
    if (foot.i !== a && foot.i !== b) return `${lead} Lowest: ${say(foot.value)}, ${placeName(chart, foot.i)}.`;
    return lead;
  }

  const full = labels.map((_, i) => i).filter((i) => series.filter((s) => Number.isFinite(s.values[i])).length === series.length);
  const last = full[full.length - 1];
  const moves = series.map((s) => ({ s, ends: endsOf(s) })).filter((m): m is { s: Serie; ends: [number, number] } => m.ends !== null).map((m) => ({ ...m, move: changeBetween(m.s.values[m.ends[0]], m.s.values[m.ends[1]], unit) }));
  let lead = `The highest figure is ${say(top.value)}, ${top.serie.name} (${placeName(chart, top.i)}).`;
  let champion: Serie | null = null;
  if (last !== undefined) {
    const leader = series.reduce((a, b) => (b.values[last] > a.values[last] ? b : a));
    const level = series.filter((s) => s.values[last] === leader.values[last]);
    if (level.length > 1) lead = `${listWords(level.slice(0, 3).map((s) => s.name))} end level at ${say(leader.values[last])}.`;
    else {
      const ahead = (i: number) => series.every((s) => s === leader || leader.values[i] > s.values[i]);
      // Where it took the lead for good: the first place of the last stretch in which it is ahead.
      let since = full.length - 1;
      while (since > 0 && ahead(full[since - 1])) since -= 1;
      const passed = since > 0 ? series.reduce((a, b) => (b !== leader && b.values[full[since - 1]] > (a === leader ? -Infinity : a.values[full[since - 1]]) ? b : a), leader) : leader;
      lead =
        since === 0 && full.length > 1
          ? `${leader.name} is highest throughout and ends at ${say(leader.values[last])}.`
          : passed !== leader && passed.values[full[since - 1]] > leader.values[full[since - 1]]
            ? `${leader.name} passed ${passed.name} in ${placeName(chart, full[since])} and ends highest, at ${say(leader.values[last])}.`
            : `${leader.name} ends highest, at ${say(leader.values[last])}.`;
      champion = leader;
    }
  }
  const same = moves.length > 1 && moves.every((m) => m.move.percent !== null && m.ends[0] === moves[0].ends[0] && m.ends[1] === moves[0].ends[1]);
  if (!same) return lead;
  const fastest = moves.reduce((a, b) => (b.move.percent! > a.move.percent! ? b : a));
  const slowest = moves.reduce((a, b) => (b.move.percent! < a.move.percent! ? b : a));
  if (fastest.move.words === slowest.move.words) return lead;
  if (fastest.move.dir > 0) return `${lead} ${fastest.s === champion ? 'It also' : fastest.s.name} grew the most, ${fastest.move.words}${slowest.move.dir < 0 ? `, and ${slowest.s.name} went ${slowest.move.words}` : ''}.`;
  return `${lead} ${slowest.s === champion ? 'It also' : slowest.s.name} fell the most, ${slowest.move.words}.`;
};

const tellDots = (chart: ChartModel, series: readonly Serie[]): string => {
  const { names } = chart;
  const pairs = spotsOf(series).map((s) => [chart.axis === 'time' ? stampOf(chart.labels[s.i]) : Number(chart.labels[s.i]), s.value] as const);
  const r = correlation(pairs);
  const count = `${pairs.length} points.`;
  if (r === null) return `${count} Too few to read a pattern from.`;
  const size = Math.abs(r);
  if (size < 0.3) return `${count} No clear pattern between the two.`;
  // "Size in m²" is "size" in a sentence; without names for both it stays with "the one" and "the other".
  const word = (label?: string) => (label ? midSentence(label.replace(/\s+in\s+\S+$|\s*\([^)]*\)/g, '').trim()) : '');
  const [x, y] = [word(names?.x), word(names?.y)];
  return `${count} ${size >= 0.7 ? 'Mostly' : 'Loosely'}, the higher the ${x && y ? x : 'one'}, the ${r > 0 ? 'higher' : 'lower'} the ${x && y ? y : 'other'}.`;
};

// ── What is worth pointing at ───────────────────────────────────────────────

export interface ChartFact {
  id: string;
  label: string;
  value: string;
  note: string;
  detail: string;
  /** The points it is about: series by index, place by index. */
  at: { serie: number; i: number }[];
}

/** Up to four facts that send the eye to a place in the chart. */
export const factsOf = (chart: ChartModel, series: readonly Serie[]): ChartFact[] => {
  if (chart.axis === 'names' || chart.first === 'dots') return [];
  const spots = spotsOf(series);
  if (spots.length < 4) return [];
  const say = (v: number) => figure(chart, v);
  const many = series.length > 1;
  const where = (s: Spot) => `${many ? `${s.serie.name}, ` : ''}${placeName(chart, s.i)}`;
  const [top, foot] = [topOf(spots), footOf(spots)];
  const facts: ChartFact[] = [
    { id: 'top', label: 'Highest', value: say(top.value), note: where(top), detail: `${where(top)}: ${say(top.value)}, the highest figure here`, at: [{ serie: top.serie.index, i: top.i }] },
    { id: 'foot', label: 'Lowest', value: say(foot.value), note: where(foot), detail: `${where(foot)}: ${say(foot.value)}, the lowest figure here`, at: [{ serie: foot.serie.index, i: foot.i }] }
  ];
  // Steps between neighbours only: over a gap nobody knows when it moved.
  const steps = series.flatMap((serie) => serie.values.slice(1).map((v, k) => ({ serie, i: k + 1, value: v - serie.values[k] }))).filter((s) => Number.isFinite(s.value));
  const jump = steps.length ? steps.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a)) : null;
  if (jump && jump.value !== 0) {
    const from = placeName(chart, jump.i - 1);
    const to = placeName(chart, jump.i);
    facts.push({
      id: 'step',
      label: jump.value > 0 ? 'Largest rise' : 'Largest fall',
      value: `${jump.value > 0 ? '+' : '-'}${formatDatum(Math.abs(jump.value), chart.unit)}`,
      note: `${many ? `${jump.serie.name}, ` : ''}${from} to ${to}`,
      detail: `${many ? `${jump.serie.name} went` : 'It went'} from ${say(jump.serie.values[jump.i - 1])} to ${say(jump.serie.values[jump.i])}`,
      at: [{ serie: jump.serie.index, i: jump.i - 1 }, { serie: jump.serie.index, i: jump.i }]
    });
  }
  if (chart.adds && many) {
    const last = chart.labels.map((_, i) => i).filter((i) => series.every((s) => Number.isFinite(s.values[i]))).pop();
    if (last !== undefined) {
      const sum = Number(series.reduce((a, s) => a + s.values[last], 0).toPrecision(12));
      facts.push({ id: 'sum', label: 'All together', value: say(sum), note: placeName(chart, last), detail: `${listWords(series.map((s) => s.name))} come to ${say(sum)} in ${placeName(chart, last)}`, at: series.map((s) => ({ serie: s.index, i: last })) });
    }
  } else if (!many) {
    const mean = spots.reduce((a, s) => a + s.value, 0) / spots.length;
    facts.push({ id: 'mean', label: 'Average', value: say(Number(mean.toPrecision(3))), note: `of ${spots.length} figures`, detail: `The ${spots.length} figures average ${say(Number(mean.toPrecision(3)))}`, at: [] });
  }
  return facts;
};

/** The places without a figure, in words. */
export const gapsOf = (chart: ChartModel, series: readonly Serie[]): string => {
  const gaps = series.map((s) => ({ s, at: s.values.flatMap((v, i) => (Number.isFinite(v) ? [] : [i])) })).filter((g) => g.at.length);
  const count = gaps.reduce((a, g) => a + g.at.length, 0);
  if (!count) return '';
  if (gaps.length === 1 && count <= 3) return `No figure${series.length > 1 ? ` for ${gaps[0].s.name}` : ''} in ${listWords(gaps[0].at.map((i) => placeName(chart, i)))}`;
  return `${count} figures are missing and left open`;
};

/** Every series as its change since the first place all of them have a figure, in per cent; null when that says nothing. */
export const rebase = (chart: ChartModel): ChartModel | null => {
  if (chart.series.length < 2 || chart.axis === 'names' || isLevelUnit(chart.unit) || chart.first === 'dots') return null;
  const from = chart.labels.findIndex((_, i) => chart.series.every((s) => s.values[i] > 0));
  if (from < 0 || from >= chart.labels.length - 1) return null;
  return { ...chart, unit: '%', signed: true, adds: false, fromZero: false, series: chart.series.map((s) => ({ ...s, values: s.values.map((v, i) => (i < from ? NaN : (v / s.values[from] - 1) * 100)) })) };
};

/** The order of names when the largest come first: by the sum where adding up means something, else by the first series. */
export const bySize = (chart: ChartModel, series: readonly Serie[]): number[] => {
  const size = (i: number) => {
    const vs = (chart.adds ? series : series.slice(0, 1)).map((s) => s.values[i]).filter(Number.isFinite);
    return vs.length ? vs.reduce((a, b) => a + b, 0) : -Infinity;
  };
  return chart.labels.map((_, i) => i).sort((a, b) => size(b) - size(a) || a - b);
};

