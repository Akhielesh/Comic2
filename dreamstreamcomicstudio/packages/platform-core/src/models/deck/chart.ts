/**
 * Charts of a deck: the axis, the plot area, the number format and the colours are decided here, once. PowerPoint gets
 * them as the options of a real, editable chart; the screen and the PDF draw `chartMarks`, which places bars, points
 * and labels by the same rules PowerPoint uses (bar width from the gap, line points in the middle of their label).
 */
import type { FaceId } from './measure.js';
import { textWidth, wrapText } from './measure.js';
import type { Look } from './looks.js';
import { mixInk } from './looks.js';
import type { Box, NumberShape, SceneChart } from './scene.js';
import type { StoryChart } from './story.js';

const decimalsOf = (n: number): number => {
  const t = String(Math.round(Math.abs(n) * 100) / 100);
  const dot = t.indexOf('.');
  return dot === -1 ? 0 : t.length - dot - 1;
};

/** One way to write every figure of a chart. */
export const numberShape = (values: readonly number[], before = '', after = ''): NumberShape => {
  const most = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const per: NumberShape['per'] = most >= 1e9 ? 1000000000 : most >= 1e6 ? 1000000 : most >= 1e5 ? 1000 : 1;
  const short = per === 1000000000 ? 'bn' : per === 1000000 ? 'm' : per === 1000 ? 'k' : '';
  const small = most / per < 10 ? 2 : 1;
  const decimals = values.reduce((m, v) => Math.max(m, decimalsOf(v / per)), 0);
  const shape: NumberShape = { before, after, decimals: Math.min(decimals, per === 1 ? 2 : small), per, short };
  // 6 beside 26.1 stays 6: a nought after the point would say more than the source did. Money keeps its pence.
  if (shape.decimals > 0 && per === 1 && !before && most < 1000) shape.own = true;
  return shape;
};

const grouped = (text: string): string => text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const writeNumber = (value: number, n: NumberShape, decimals?: number): string => {
  if (value === 0) return `${n.before}0${n.after}`;
  const exact = Math.abs(value / n.per).toFixed(decimals === undefined ? n.decimals : decimals);
  const fixed = decimals === undefined && n.own ? String(Number(exact)) : exact;
  const [whole, part] = fixed.split('.');
  return `${value < 0 && /[1-9]/.test(fixed) ? '-' : ''}${n.before}${grouped(whole)}${part ? `.${part}` : ''}${n.short}${n.after}`;
};

/** The same format as a spreadsheet number format. */
export const numberFormatCode = (n: NumberShape, asked?: number): string => {
  const decimals = asked === undefined ? n.decimals : asked;
  const quoted = (t: string): string => (t ? `"${t.replace(/"/g, '')}"` : '');
  const scale = n.per === 1000000000 ? ',,,' : n.per === 1000000 ? ',,' : n.per === 1000 ? ',' : '';
  if (asked === undefined && n.own) return `General${quoted(n.after)};-General${quoted(n.after)};0${quoted(n.after)}`;
  const one = `${quoted(n.before)}#,##0${decimals ? `.${'0'.repeat(decimals)}` : ''}${scale}${quoted(n.short + n.after)}`;
  return `${one};-${one};${quoted(n.before)}0${quoted(n.after)}`;
};

/** Round steps for an axis of about four parts. */
export const axisOf = (lo: number, hi: number): { min: number; max: number; step: number } => {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / 4;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).filter((x) => x >= raw * 0.999)[0] || 10 * power;
  const clean = (v: number): number => parseFloat(v.toPrecision(12));
  return { min: clean(Math.floor(lo / step + 1e-9) * step), max: clean(Math.ceil(hi / step - 1e-9) * step), step: clean(step) };
};

const TIME = /\d|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|spring|summer|autumn|fall|winter)/i;

const same = (a: string, b: string | undefined): boolean => !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The most labels of sideways bars one slide holds. */
export const ACROSS_MAX = 12;
/** The most parts of a ring; the rest are added up. */
export const SHARE_MAX = 6;

/** A ring with more parts than can be told apart keeps the largest and adds up the rest. */
export const shareParts = (chart: StoryChart, other: string): { labels: string[]; values: number[] } => {
  const values = chart.series[0] ? chart.series[0].values : [];
  const all = chart.labels.map((label, i) => ({ label, value: values[i] || 0 })).filter((x) => x.value > 0);
  const sorted = all.slice().sort((a, b) => b.value - a.value);
  if (sorted.length <= SHARE_MAX) return { labels: sorted.map((x) => x.label), values: sorted.map((x) => x.value) };
  const kept = sorted.slice(0, SHARE_MAX - 1);
  const rest = sorted.slice(SHARE_MAX - 1).reduce((n, x) => n + x.value, 0);
  return { labels: kept.map((x) => x.label).concat([other]), values: kept.map((x) => x.value).concat([parseFloat(rest.toPrecision(12))]) };
};

/** True when bars should run sideways: names too long to stand under a bar, or many of them, and not a run of dates. */
export const runsAcross = (chart: StoryChart, width: number, face: FaceId, size: number): boolean => {
  if (chart.type !== 'bar') return false;
  const n = chart.labels.length;
  const dates = chart.labels.filter((l) => TIME.test(l)).length > n / 2;
  if (dates) return false;
  if (n > 7) return true;
  const slot = width / Math.max(n, 1) - 8;
  return chart.labels.some((l) => wrapText(l, slot, { face, bold: false, size }).length > 2 || textWidth(l.split(' ').reduce((a, b) => (b.length > a.length ? b : a), ''), { face, bold: false, size }) > slot);
};

/** Everything about a chart but its words around it; `box` is where it stands. */
export const chartPlan = (chart: StoryChart, box: Box, look: Look, id: string, other: string): SceneChart => {
  const paper = look.page;
  const face = look.body;
  const [, , W, H] = box;
  const size = 12;
  const line = size * 1.25;
  const style = { face, bold: false, size };
  const base = {
    kind: 'chart' as const, id, box, layer: 'front' as const, face, size, ink: paper.ink, soft: paper.soft, rule: paper.line, paper: paper.bg,
    stacked: false, across: false, every: 1, gap: 0.5,
  };
  const quiet = mixInk(paper.soft, paper.bg, 0.52);
  const quieter = mixInk(paper.soft, paper.bg, 0.3);
  if (chart.type === 'share') {
    const parts = shareParts(chart, other);
    const d = Math.min(W, H);
    const picked = parts.labels.some((l) => same(l, chart.highlight));
    return {
      ...base, type: 'share', labels: parts.labels, series: [{ name: chart.series[0] ? chart.series[0].name : '', values: parts.values, ink: look.series[0] }],
      inks: parts.labels.map((l, i) => (picked ? (same(l, chart.highlight) ? look.series[0] : i % 2 ? quiet : quieter) : look.series[i % look.series.length])),
      axis: { min: 0, max: 1, step: 1 }, showAxis: false, showValues: false, plot: [(W - d) / 2, (H - d) / 2, d, d],
      number: numberShape(parts.values, chart.before, chart.after),
    };
  }
  const n = chart.labels.length;
  const stacked = chart.type === 'bar' && !!chart.stacked && chart.series.length > 1;
  const series = chart.series.map((s) => ({ name: s.name, values: chart.labels.map((_, i) => (typeof s.values[i] === 'number' && isFinite(s.values[i]) ? s.values[i] : 0)) }));
  const picksSeries = series.length > 1 && series.some((s) => same(s.name, chart.highlight));
  const inked = series.map((s, i) => ({ ...s, ink: picksSeries ? (same(s.name, chart.highlight) ? look.series[0] : i % 2 ? quieter : quiet) : look.series[i % look.series.length] }));
  const every0 = ([] as number[]).concat(...series.map((s) => s.values));
  const sums = chart.labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
  const falls = chart.labels.map((_, i) => series.reduce((a, s) => a + Math.min(0, s.values[i]), 0));
  const top = stacked ? Math.max.apply(null, sums.concat([0])) : Math.max.apply(null, every0.concat([0]));
  const low = stacked ? Math.min.apply(null, falls.concat([0])) : Math.min.apply(null, every0.concat([0]));
  const number = numberShape(every0, chart.before, chart.after);
  const oneBarSeries = chart.type === 'bar' && series.length === 1;
  const picksLabel = oneBarSeries && chart.labels.some((l) => same(l, chart.highlight));
  const inks = oneBarSeries ? chart.labels.map((l) => (picksLabel && !same(l, chart.highlight) ? quiet : look.series[0])) : undefined;

  if (runsAcross(chart, W, face, size)) {
    const names = Math.min(W * 0.4, Math.max.apply(null, chart.labels.map((l) => textWidth(l, style))) + 10);
    const values = series.length === 1 || !stacked;
    const room = values ? Math.max.apply(null, every0.map((v) => textWidth(writeNumber(v, number), { ...style, bold: true }))) + 10 : 6;
    const plot: Box = [names, 2, Math.max(20, W - names - room), H - 4];
    const axis = axisOf(Math.min(0, low), Math.max(0, top));
    return { ...base, type: 'bar', across: true, stacked, labels: chart.labels.slice(), series: inked, inks, axis: { ...axis, max: top > 0 ? top : axis.max, min: low < 0 ? low : 0 }, showAxis: false, showValues: values, plot, gap: series.length > 1 ? 0.5 : 0.45, number };
  }

  const slotAll = W / Math.max(n, 1);
  const showValues = !stacked && series.length === 1 && n <= 10 && Math.max.apply(null, every0.map((v) => textWidth(writeNumber(v, number), { ...style, bold: true }))) < slotAll - 4;
  const showAxis = !showValues;
  let min = Math.min(0, low);
  const lowest = Math.min.apply(null, every0.length ? every0 : [0]);
  if (chart.type === 'line' && lowest > 0 && lowest > top * 0.55) min = lowest - (top - lowest) * 0.35;
  const axis = axisOf(min, top);
  const ticks = Math.round((axis.max - axis.min) / axis.step);
  let axisWidth = 0;
  for (let i = 0; i <= ticks; i++) axisWidth = Math.max(axisWidth, textWidth(writeNumber(axis.min + i * axis.step, number, axisDecimals(axis.step, number)), style));
  const left = showAxis ? axisWidth + 8 : 2;
  const plotW = W - left - 4;
  const slot = plotW / Math.max(n, 1);
  const widest = Math.max.apply(null, chart.labels.map((l) => textWidth(l, style)).concat([1]));
  const every = widest > slot - 4 && n > 7 ? Math.ceil((widest + 8) / slot) : 1;
  const rows = every > 1 ? 1 : Math.min(3, Math.max.apply(null, chart.labels.map((l) => wrapText(l, Math.max(slot - 6, 10), style).length).concat([1])));
  const head = showValues ? line + 4 : line / 2 + 2;
  const foot = rows * line + 8;
  return {
    ...base, type: chart.type, stacked, labels: chart.labels.slice(), series: inked, inks, axis, showAxis, showValues, every, gap: series.length > 1 && !stacked ? 0.6 : 0.5,
    plot: [left, head, Math.max(20, plotW), Math.max(20, H - head - foot)], number,
  };
};

/** Decimals an axis needs for its steps. */
export const axisDecimals = (step: number, n: NumberShape): number => Math.min(2, decimalsOf(step / n.per));

// ── Marks ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type ChartMark =
  | { mark: 'rect'; x: number; y: number; w: number; h: number; ink: string; of: [number, number] }
  | { mark: 'rule'; x1: number; y1: number; x2: number; y2: number; ink: string; wide: number }
  | { mark: 'path'; points: [number, number][]; ink: string; wide: number; of: number }
  | { mark: 'dot'; x: number; y: number; r: number; ink: string; rim: string; of: [number, number] }
  | { mark: 'arc'; x: number; y: number; r: number; hole: number; from: number; to: number; ink: string; rim: string; of: [number, number] }
  | { mark: 'text'; x: number; y: number; text: string; anchor: 'start' | 'middle' | 'end'; ink: string; bold: boolean };

/** What a chart is drawn with, in points on the slide. `y` of a text is its baseline. */
export const chartMarks = (c: SceneChart): ChartMark[] => {
  const out: ChartMark[] = [];
  const px = c.box[0] + c.plot[0];
  const py = c.box[1] + c.plot[1];
  const [, , pw, ph] = c.plot;
  const drop = c.size * 0.36;
  if (c.type === 'share') {
    const values = c.series[0] ? c.series[0].values : [];
    const sum = values.reduce((a, b) => a + b, 0);
    let at = 0;
    values.forEach((v, i) => {
      const to = at + (sum ? v / sum : 0);
      out.push({ mark: 'arc', x: px + pw / 2, y: py + ph / 2, r: pw / 2, hole: 0.62, from: at, to, ink: (c.inks || [])[i] || c.series[0].ink, rim: c.paper, of: [0, i] });
      at = to;
    });
    return out;
  }
  const n = c.labels.length;
  const span = c.axis.max - c.axis.min || 1;
  if (c.across) {
    const slot = ph / Math.max(n, 1);
    const k = c.stacked ? 1 : c.series.length;
    const bar = slot / (k + c.gap);
    const X = (v: number): number => px + ((v - c.axis.min) / span) * pw;
    c.labels.forEach((label, i) => {
      const y0 = py + i * slot + (slot - bar * k) / 2;
      const lines = wrapText(label, c.plot[0] - 8, { face: c.face, bold: false, size: c.size }).slice(0, Math.max(1, Math.floor(slot / (c.size * 1.2))));
      lines.forEach((t, li) => out.push({ mark: 'text', x: px - 8, y: py + (i + 0.5) * slot + drop + (li - (lines.length - 1) / 2) * c.size * 1.2, text: t, anchor: 'end', ink: c.ink, bold: false }));
      let up = 0;
      let down = 0;
      c.series.forEach((s, j) => {
        const v = s.values[i];
        const from = c.stacked ? (v >= 0 ? up : down) : 0;
        const to = from + v;
        if (c.stacked) { if (v >= 0) up = to; else down = to; }
        const x = X(Math.min(from, to));
        const w = Math.abs(X(to) - X(from));
        const y = c.stacked ? y0 : y0 + j * bar;
        out.push({ mark: 'rect', x, y, w, h: bar, ink: (c.inks && c.inks[i]) || s.ink, of: [j, i] });
        if (c.showValues) out.push({ mark: 'text', x: v < 0 ? x - 5 : x + w + 5, y: y + bar / 2 + drop, text: writeNumber(v, c.number), anchor: v < 0 ? 'end' : 'start', ink: c.ink, bold: true });
      });
    });
    return out;
  }
  const Y = (v: number): number => py + ph - ((v - c.axis.min) / span) * ph;
  const ticks = Math.round(span / c.axis.step);
  if (c.showAxis) {
    for (let i = 0; i <= ticks; i++) {
      const v = c.axis.min + i * c.axis.step;
      out.push({ mark: 'rule', x1: px, y1: Y(v), x2: px + pw, y2: Y(v), ink: c.rule, wide: 0.75 });
      out.push({ mark: 'text', x: px - 6, y: Y(v) + drop, text: writeNumber(v, c.number, axisDecimals(c.axis.step, c.number)), anchor: 'end', ink: c.soft, bold: false });
    }
  }
  const slot = pw / Math.max(n, 1);
  c.labels.forEach((label, i) => {
    if (i % c.every) return;
    const lines = c.every > 1 ? [label] : wrapText(label, Math.max(slot - 6, 10), { face: c.face, bold: false, size: c.size }).slice(0, 3);
    lines.forEach((t, li) => out.push({ mark: 'text', x: px + (i + 0.5) * slot, y: py + ph + 6 + c.size * (0.95 + li * 1.25), text: t, anchor: 'middle', ink: c.soft, bold: false }));
  });
  if (c.type === 'bar') {
    const k = c.stacked ? 1 : c.series.length;
    const bar = slot / (k + c.gap);
    c.labels.forEach((_, i) => {
      const x0 = px + i * slot + (slot - bar * k) / 2;
      let up = 0;
      let down = 0;
      c.series.forEach((s, j) => {
        const v = s.values[i];
        const from = c.stacked ? (v >= 0 ? up : down) : 0;
        const to = from + v;
        if (c.stacked) { if (v >= 0) up = to; else down = to; }
        const y = Y(Math.max(from, to));
        const h = Math.abs(Y(from) - Y(to));
        const x = c.stacked ? x0 : x0 + j * bar;
        out.push({ mark: 'rect', x, y, w: bar, h, ink: (c.inks && c.inks[i]) || s.ink, of: [j, i] });
        if (c.showValues) out.push({ mark: 'text', x: x + bar / 2, y: v < 0 ? y + h + c.size + 1 : y - 5, text: writeNumber(v, c.number), anchor: 'middle', ink: c.ink, bold: true });
      });
    });
    out.push({ mark: 'rule', x1: px, y1: Y(Math.max(0, c.axis.min)), x2: px + pw, y2: Y(Math.max(0, c.axis.min)), ink: c.soft, wide: 0.75 });
    return out;
  }
  if (!c.showAxis) out.push({ mark: 'rule', x1: px, y1: py + ph, x2: px + pw, y2: py + ph, ink: c.rule, wide: 0.75 });
  c.series.forEach((s, j) => {
    const points = s.values.map((v, i): [number, number] => [px + (i + 0.5) * slot, Y(v)]);
    out.push({ mark: 'path', points, ink: s.ink, wide: 2.5, of: j });
    points.forEach(([x, y], i) => {
      out.push({ mark: 'dot', x, y, r: 3, ink: s.ink, rim: c.paper, of: [j, i] });
      if (c.showValues) out.push({ mark: 'text', x, y: y - 9, text: writeNumber(s.values[i], c.number), anchor: 'middle', ink: c.ink, bold: true });
    });
  });
  return out;
};
