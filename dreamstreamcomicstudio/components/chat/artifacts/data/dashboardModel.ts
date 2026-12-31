// What a dashboard says before anyone reads its parts: the date that is coming, what is next on the list, the number that
// moved, and one short fact for each part. Pure; the time is passed in.
import type { ChartArtifact, DashboardWidget } from '../../../../apiTypes';
import { distanceKm, formatKm, isPlace, type LatLng } from '../../map/geo';
import { readChart, tellChart } from './chart/model';
import { changeBetween, formatDatum, listWords, midSentence, percentText } from './figures';
import { moveWords, readMetrics, type Metric } from './metricModel';

const NAMES: Record<string, string> = { clock: 'Time', countdown: 'Coming up', stat: 'Number', chart: 'Chart', progress: 'Progress', list: 'To do', globe: 'On the globe', note: 'Note', links: 'Links' };
export const nameOf = (w: DashboardWidget): string => w.title?.trim() || NAMES[w.kind] || 'Part';

/** Days, hours and minutes until a time, the two largest that say something. */
export const untilWords = (ms: number): string => {
  const m = Math.max(0, Math.round(ms / 60_000));
  const [d, h] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60)];
  const n = (x: number, one: string) => `${x} ${x === 1 ? one : `${one}s`}`;
  if (d >= 14) return n(Math.round(m / 1440), 'day');
  if (d) return h ? `${n(d, 'day')} and ${n(h, 'hour')}` : n(d, 'day');
  if (h) return m % 60 ? `${n(h, 'hour')} and ${n(m % 60, 'minute')}` : n(h, 'hour');
  return n(m, 'minute');
};

export const targetOf = (w: DashboardWidget): number | null => {
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(w.target ?? '');
  // A day without an hour starts at midnight here, not in Greenwich.
  const at = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(w.target ?? '');
  return Number.isFinite(at) ? at : null;
};

export type Ticks = Readonly<Record<string, boolean>>;
export const tickId = (w: DashboardWidget, i: number): string => `${w.id}:${i}`;
export const itemsOf = (w: DashboardWidget, ticks: Ticks) => (w.items ?? []).filter((it) => it?.text).map((it, i) => ({ ...it, id: tickId(w, i), done: ticks[tickId(w, i)] ?? it.done === true }));

export const metricOf = (w: DashboardWidget): Metric => readMetrics({ tiles: [{ label: nameOf(w), value: w.value ?? '', unit: w.unit, delta: w.delta, deltaPercent: w.deltaPercent, spark: w.spark, progress: w.progress }] })[0];

export const chartOf = (w: DashboardWidget): ChartArtifact => ({ variant: w.chartVariant ?? 'line', title: undefined, unit: w.unit, series: [{ name: nameOf(w), points: (w.points ?? []).filter((p) => p && Number.isFinite(p.y)) }] });

export interface Leg {
  id: string;
  from: string;
  to: string;
  a: LatLng;
  b: LatLng;
  km: number;
}
export const placesOf = (w: DashboardWidget): (LatLng & { label: string })[] => (w.globePoints ?? []).map((p) => ({ label: p.label, lat: p.lat, lng: p.lon })).filter((p) => p.label && isPlace(p)).slice(0, 12);
export const legsOf = (w: DashboardWidget): Leg[] => {
  const at = new Map(placesOf(w).map((p) => [p.label, p]));
  return (w.globeArcs ?? []).flatMap(([from, to], i) => {
    const [a, b] = [at.get(from), at.get(to)];
    return a && b ? [{ id: `leg:${i}`, from, to, a, b, km: distanceKm(a, b) }] : [];
  });
};

export interface PartFact {
  id: string;
  label: string;
  value: string;
  note?: string;
  share?: number;
  metric?: Metric;
}

const clock = (tz: string, now: number): string => {
  try {
    return new Date(now).toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
};

/** One part in a line. Null for a part with nothing in it. */
export const factOf = (w: DashboardWidget, ticks: Ticks, now: number): PartFact | null => {
  const base = { id: w.id, label: nameOf(w) };
  switch (w.kind) {
    case 'countdown': {
      const at = targetOf(w);
      if (at === null) return null;
      return at > now ? { ...base, value: `in ${untilWords(at - now)}` } : { ...base, value: `${untilWords(now - at)} ago` };
    }
    case 'list': {
      const items = itemsOf(w, ticks);
      if (!items.length) return null;
      const done = items.filter((i) => i.done).length;
      return { ...base, value: `${done} of ${items.length} done`, share: done / items.length };
    }
    case 'progress': {
      const p = w.progress;
      if (!p || !Number.isFinite(p.value) || !(p.max > 0)) return null;
      return { ...base, value: percentText((p.value / p.max) * 100), share: p.value / p.max, note: `${p.value.toLocaleString()} of ${p.max.toLocaleString()}` };
    }
    case 'stat': {
      const metric = metricOf(w);
      return metric.missing ? null : { ...base, value: metric.value, metric };
    }
    case 'clock': {
      const zones = (w.timeZones ?? []).map((z) => ({ label: z.label, time: clock(z.tz, now) })).filter((z) => z.time);
      if (!zones.length) return null;
      return zones.length === 1 ? { ...base, label: zones[0].label, value: zones[0].time } : { ...base, value: zones[zones.length - 1].time, note: zones[zones.length - 1].label };
    }
    case 'chart': {
      const points = chartOf(w).series[0].points;
      if (!points.length) return null;
      const model = readChart(chartOf(w), ['']);
      const [first, last] = [points[0], points[points.length - 1]];
      if (model && model.axis !== 'names') return { ...base, value: formatDatum(last.y, w.unit), note: points.length > 1 ? changeBetween(first.y, last.y, w.unit).words : undefined };
      const top = points.reduce((a, b) => (b.y > a.y ? b : a));
      return { ...base, value: String(top.x), note: points.length > 1 ? `the most, ${formatDatum(top.y, w.unit)}` : formatDatum(top.y, w.unit) };
    }
    case 'globe': {
      const legs = legsOf(w);
      const places = placesOf(w);
      if (legs.length) return { ...base, value: formatKm(legs.reduce((a, l) => a + l.km, 0)), note: legs.length === 1 ? `${legs[0].from} to ${legs[0].to}` : `${legs.length} legs` };
      return places.length ? { ...base, value: `${places.length} ${places.length === 1 ? 'place' : 'places'}` } : null;
    }
    case 'links':
      return null;
    default:
      return w.text?.trim() ? { ...base, value: w.text.trim().split(/(?<=[.!?])\s|\n/)[0] } : null;
  }
};

/** Whether anything came with a part at all. */
export const isEmpty = (w: DashboardWidget, now: number): boolean => (w.kind === 'links' ? !w.links?.length : factOf(w, {}, now) === null);

export interface Glimpse {
  say: string;
  facts: PartFact[];
  /** Parts that came with nothing in them. */
  empty: number;
}

/** The sentence and the facts under it. What the sentence says is not said again. */
export const tellDashboard = (widgets: readonly DashboardWidget[], ticks: Ticks, now: number): Glimpse => {
  const said = new Set<string>();
  const parts: string[] = [];
  const coming = widgets.filter((w) => w.kind === 'countdown').map((w) => ({ w, at: targetOf(w) })).filter((x): x is { w: DashboardWidget; at: number } => x.at !== null && x.at > now).sort((a, b) => a.at - b.at)[0];
  if (coming) {
    parts.push(`${nameOf(coming.w)} in ${untilWords(coming.at - now)}.`);
    said.add(coming.w.id);
  }
  const lists = widgets.filter((w) => w.kind === 'list').map((w) => ({ w, items: itemsOf(w, ticks) })).filter((l) => l.items.length);
  const next = lists.flatMap((l) => l.items.filter((i) => !i.done).map((i) => ({ ...i, w: l.w })))[0];
  if (next) parts.push(`Next: ${midSentence(next.text.replace(/[.\s]+$/, ''))}${next.meta ? `, ${next.meta}` : ''}.`);
  else if (lists.length) parts.push('Everything on the list is done.');
  if (!parts.length) {
    const moved = widgets.filter((w) => w.kind === 'stat').map(metricOf).filter((m) => m.moved && m.dir).sort((a, b) => Math.abs(b.percent ?? 0) - Math.abs(a.percent ?? 0));
    if (moved.length === 1) parts.push(`${moved[0].label}: ${moved[0].value}, ${moveWords(moved[0])}.`);
    else if (moved.length) {
      const words = listWords(moved.slice(0, 3).map((m) => `${midSentence(m.label)} ${moveWords(m)}`));
      parts.push(`${words.charAt(0).toUpperCase()}${words.slice(1)}.`);
    } else {
      const chart = widgets.find((w) => w.kind === 'chart');
      const model = chart ? readChart(chartOf(chart), ['']) : null;
      if (model) parts.push(`${nameOf(chart!)}. ${tellChart(model)}`);
      else if (widgets.length > 1) parts.push(`${listWords(widgets.slice(0, 3).map((w, i) => (i ? midSentence(nameOf(w)) : nameOf(w))))}${widgets.length > 3 ? ', and more' : ''}.`);
    }
  }
  const facts = widgets.filter((w) => !said.has(w.id)).map((w) => factOf(w, ticks, now)).filter((f): f is PartFact => f !== null);
  return { say: parts.join(' '), facts, empty: widgets.filter((w) => isEmpty(w, now)).length };
};
