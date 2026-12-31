// Charts on a sheet: what they draw, taken from the numbers saved in the chart, or from the cells when the program that
// wrote the file kept none. A chart becomes names and numbers (`SheetChart`); the app draws it with its own.
import { areaOf, KIND, type Area, type BookCells, type SheetCells } from './cells.js';
import type { SheetChart } from './contract.js';
import { childOf, childrenOf, findNode, textOf, type XmlNode } from './xml.js';

/** Cells a chart takes its numbers from: "Fees!$B$2:$B$9". */
export interface SheetRef {
  sheet: string;
  area: Area;
}
interface Values {
  refs: SheetRef[];
  /** As they were when the file was saved. */
  kept?: (string | number | null)[];
}
export interface SheetChartSource {
  as: SheetChart['as'];
  title?: string;
  titleFrom?: Values;
  labels?: Values;
  series: { name?: string; nameFrom?: Values; values: Values; x?: Values }[];
  at: { row: number; column: number };
  to?: { row: number; column: number };
  stacked?: true;
}

const MOST_POINTS = 2000;
const MOST_SERIES = 60;

/** "'My sheet'!$B$2:$B$9" and "(Fees!$A$1,Fees!$A$3)". A name or a sum is no place. */
export const refsOf = (formula: string): SheetRef[] => {
  const out: SheetRef[] = [];
  for (const m of formula.matchAll(/(?:'((?:[^']|''){1,255})'|([^\s'!(),]{1,255}))!(\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})/g)) {
    const area = areaOf(m[3]);
    // "[1]Fees" is a sheet of another file.
    const sheet = m[1]?.replace(/''/g, "'") ?? m[2];
    if (area && !/^\[/.test(sheet)) out.push({ sheet, area });
  }
  return out;
};

const kept = (cache: XmlNode | undefined, numbers: boolean): (string | number | null)[] | undefined => {
  if (!cache) return undefined;
  const points = childrenOf(cache, 'pt');
  if (!points.length) return undefined;
  const count = Math.min(MOST_POINTS, Number(childOf(cache, 'ptCount')?.attrs.val) || points.length);
  const out = new Array<string | number | null>(count).fill(null);
  for (const p of points) {
    const at = Number(p.attrs.idx);
    if (!(at >= 0 && at < count)) continue;
    const words = textOf(childOf(p, 'v'));
    out[at] = numbers ? (words.trim() && Number.isFinite(Number(words)) ? Number(words) : null) : words;
  }
  return out;
};
const valuesOf = (node: XmlNode | undefined): Values | undefined => {
  if (!node) return undefined;
  const ref = childOf(node, 'numRef') ?? childOf(node, 'strRef') ?? childOf(node, 'multiLvlStrRef');
  const numbers = Boolean(childOf(node, 'numRef') ?? childOf(node, 'numLit'));
  const cache = ref ? (childOf(ref, 'numCache') ?? childOf(ref, 'strCache') ?? childOf(findNode(ref, 'multiLvlStrCache'), 'lvl')) : (childOf(node, 'numLit') ?? childOf(node, 'strLit'));
  // Labels that are numbers with a format of their own (days) are written from the cells instead of the bare number.
  const dated = numbers && /[ymdh]/i.test(textOf(childOf(cache, 'formatCode')).replace(/general/i, ''));
  const words = kept(cache, numbers);
  return { refs: ref ? refsOf(textOf(childOf(ref, 'f'))) : [], ...(words && !dated ? { kept: words } : {}) };
};

const KINDS: Record<string, SheetChart['as']> = {
  barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line', stockChart: 'line', areaChart: 'area', area3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'pie', ofPieChart: 'pie', scatterChart: 'scatter', bubbleChart: 'scatter', radarChart: 'line'
};

/** A chart part (`xl/charts/chart1.xml`) as its sources; null for a kind that is not drawn. */
export const chartFrom = (root: XmlNode, at: SheetChartSource['at'], to?: SheetChartSource['to']): SheetChartSource | null => {
  const chart = findNode({ name: '', full: '', attrs: {}, children: [root] }, 'chart');
  const plots = childrenOf(childOf(chart, 'plotArea')).filter((n) => KINDS[n.name]);
  if (!plots.length) return null;
  const kinds = new Set(plots.map((n) => KINDS[n.name]));
  const first = plots[0];
  let as = KINDS[first.name];
  if (as === 'bar' && childOf(first, 'barDir')?.attrs.val !== 'bar') as = 'column';
  // Columns with a line over them: all as lines, which say the same of any row of numbers.
  if (kinds.size > 1) as = kinds.has('scatter') ? 'scatter' : 'line';
  const series: SheetChartSource['series'] = [];
  let labels: Values | undefined;
  for (const plot of plots)
    for (const ser of childrenOf(plot, 'ser')) {
      if (series.length >= MOST_SERIES) break;
      const values = valuesOf(childOf(ser, as === 'scatter' ? 'yVal' : 'val') ?? childOf(ser, 'val') ?? childOf(ser, 'yVal'));
      if (!values) continue;
      const tx = childOf(ser, 'tx');
      const x = valuesOf(childOf(ser, 'xVal'));
      labels ??= valuesOf(childOf(ser, 'cat'));
      const name = childOf(tx, 'v');
      series.push({ values, ...(name ? { name: textOf(name) } : tx ? { nameFrom: valuesOf(tx) } : {}), ...(x ? { x } : {}) });
    }
  if (!series.length) return null;
  const tx = childOf(childOf(chart, 'title'), 'tx');
  const rich = childOf(tx, 'rich');
  const title = rich
    ? childrenOf(rich, 'p')
        .map((p) => childrenOf(p).map((r) => textOf(childOf(r, 't'))).join(''))
        .join(' ')
        .trim()
    : '';
  const grouping = childOf(first, 'grouping')?.attrs.val ?? '';
  return {
    as,
    ...(title ? { title } : tx && !rich ? { titleFrom: valuesOf(tx) } : {}),
    ...(labels ? { labels } : {}),
    series,
    at,
    ...(to ? { to } : {}),
    ...(/stacked/i.test(grouping) && kinds.size === 1 ? { stacked: true as const } : {})
  };
};

/** The cells a source points at, one after another. A sheet that is not read yet gives nothing. */
const fromCells = (book: BookCells, refs: readonly SheetRef[], numbers: boolean): (string | number | null)[] => {
  const out: (string | number | null)[] = [];
  for (const { sheet: name, area } of refs) {
    const sheet = book.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!sheet) continue;
    const rows = Math.min(area.rows, Math.max(0, sheet.rows - area.row));
    const columns = Math.min(area.columns, Math.max(0, sheet.columns - area.column));
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < columns; c += 1) {
        if (out.length >= MOST_POINTS) return out;
        const spot = sheet.spot(area.row + r, area.column + c);
        const kind = spot ? spot.part.kinds[spot.i] : KIND.empty;
        out.push(!spot || kind === KIND.empty ? null : numbers ? (kind === KIND.number || kind === KIND.date ? spot.part.numbers[spot.i] : null) : sheet.shown(spot));
      }
  }
  return out;
};
const read = (book: BookCells, values: Values | undefined, numbers: boolean): (string | number | null)[] => {
  if (!values) return [];
  if (values.kept) return values.kept;
  return fromCells(book, values.refs, numbers);
};
const words = (book: BookCells, values: Values | undefined): string =>
  read(book, values, false)
    .filter((v) => v !== null && v !== '')
    .join(' ');

export const resolveChart = (book: BookCells, source: SheetChartSource): SheetChart => {
  const series = source.series.map((s, i) => ({
    name: s.name ?? (words(book, s.nameFrom) || (source.series.length > 1 ? `Series ${i + 1}` : '')),
    values: read(book, s.values, true).map((v) => (typeof v === 'number' ? v : null)),
    ...(s.x ? { x: read(book, s.x, true).map((v, n) => (typeof v === 'number' ? v : n + 1)) } : {})
  }));
  const longest = Math.max(0, ...series.map((s) => s.values.length));
  const labels = read(book, source.labels, false).map((v) => (v === null ? '' : String(v)));
  // A chart with one series and no title of its own is named after it.
  const title = source.title ?? (words(book, source.titleFrom) || (series.length === 1 ? series[0].name : ''));
  return {
    as: source.as,
    ...(title ? { title } : {}),
    labels: labels.length ? labels.slice(0, Math.max(longest, 1)) : Array.from({ length: longest }, (_, i) => String(i + 1)),
    series,
    at: source.at,
    ...(source.to ? { to: source.to } : {}),
    ...(source.stacked ? { stacked: true as const } : {})
  };
};
/** The charts of a sheet that have something to draw. */
export const chartsOn = (sheet: SheetCells): SheetChart[] => (sheet.foot?.charts ?? []).map((c) => resolveChart(sheet.book, c)).filter((c) => c.series.some((s) => s.values.some((v) => v !== null)));
