// OpenDocument spreadsheets (.ods), as LibreOffice writes them. One part holds every sheet, one after another, and each
// cell brings its own words, so a number is shown as the file shows it. Same parts, same promises as xlsx.ts: formulas are
// kept as they are written and never worked out.
import { READ_CAPS, type ReadCaps } from './caps.js';
import { areaOf, BookCells, KIND, MOST_COLUMNS, MOST_PICTURES, MOST_ROWS, NO_FOOT, openable, RowsWriter, toWorkbook, type Area, type BookHead, type OnSheetPart, type SheetFoot, type SheetHead, type SheetSpot } from './cells.js';
import { ReadRefusal, type CellLook, type TextRun, type Workbook } from './contract.js';
import { numberFormat, plainNumber, serialOf } from './numberFormat.js';
import { attrIn, attrsIn, quickXml, TreeKeeper } from './quickXml.js';
import { chartsOn, type SheetChartSource, type SheetRef } from './sheetCharts.js';
import type { RuleKind, Threshold } from './sheetRules.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import type { StreamOptions } from './xlsx.js';
import { openZip, type Zip } from './zip.js';

const UNITS: Record<string, number> = { cm: 37.795, mm: 3.7795, in: 96, pt: 4 / 3, pc: 16, px: 1 };
const pixels = (length: string | undefined): number | undefined => {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/.exec(length ?? '');
  return m ? Number(m[1]) * UNITS[m[2]] : undefined;
};
const hexOf = (words: string | undefined): string | undefined => (words && /^#[0-9a-f]{6}$/i.test(words) ? words.toLowerCase() : undefined);

/** "$Fees.$B$2:.$B$9", "'My sheet'.A1:'My sheet'.B2 Other.C1" as places. */
const refsIn = (address: string | undefined, here = ''): SheetRef[] => {
  const out: SheetRef[] = [];
  for (const m of (address ?? '').matchAll(/\$?(?:'((?:[^']|''){1,255})'|([^\s.'$:]{1,255}))?\.(\$?[A-Z]{1,3}\$?\d{1,7})(?::\$?(?:'(?:[^']|''){1,255}'|[^\s.'$:]{1,255})?\.(\$?[A-Z]{1,3}\$?\d{1,7}))?/g)) {
    const area = areaOf(m[4] ? `${m[3]}:${m[4]}` : m[3]);
    if (area) out.push({ sheet: m[1]?.replace(/''/g, "'") ?? m[2] ?? here, area });
  }
  return out;
};
/** `of:=SUM([.B2:.B9];[$'Other one'.A1])` as other programs write it: `SUM(B2:B9,'Other one'!A1)`. */
export const plainFormula = (formula: string): string =>
  formula
    .replace(/^(?:of|oooc|msoxl|ooow):/, '')
    .replace(/^=/, '')
    .replace(/"(?:[^"]|"")*"|\[([^\][]*)\]|;/g, (all: string, ref: string | undefined) => {
      if (all === ';') return ',';
      if (ref === undefined) return all;
      return ref
        .split(':')
        .map((side) => side.replace(/^\$?((?:'(?:[^']|'')*'|[^'.]*))\.(.+)$/s, (_, sheet: string, cell: string) => (sheet ? `${sheet}!${cell}` : cell)))
        .join(':');
    });

interface Style {
  look: CellLook;
  /** The style its number, day or time is written with. */
  data?: string;
  parent?: string;
  width?: number;
  height?: number;
  hidden?: boolean;
  rtl?: boolean;
  tab?: string;
}
const lookFrom = (node: XmlNode): CellLook => {
  const cell = childOf(node, 'table-cell-properties')?.attrs ?? {};
  const text = childOf(node, 'text-properties')?.attrs ?? {};
  const paragraph = childOf(node, 'paragraph-properties')?.attrs ?? {};
  const fill = hexOf(cell['background-color']);
  const color = hexOf(text['fo:color'] ?? text.color);
  const drawn = (side: string): boolean => {
    const line = cell[`border-${side}`] ?? cell.border;
    return Boolean(line && line !== 'none' && !/^0/.test(line));
  };
  const size = pixels(text['fo:font-size'] ?? text['font-size']);
  const align = paragraph['text-align'];
  const indent = pixels(paragraph['margin-left']);
  return {
    ...(text['font-weight'] === 'bold' || Number(text['font-weight']) >= 600 ? { bold: true as const } : {}),
    ...(text['font-style'] === 'italic' ? { italic: true as const } : {}),
    ...(text['text-underline-style'] && text['text-underline-style'] !== 'none' ? { underline: true as const } : {}),
    ...(text['text-line-through-style'] && text['text-line-through-style'] !== 'none' ? { strike: true as const } : {}),
    ...(color && color !== '#000000' ? { color } : {}),
    ...(fill ? { fill } : {}),
    ...(drawn('top') || drawn('bottom') ? { line: { ...(drawn('top') ? { top: true as const } : {}), ...(drawn('bottom') ? { bottom: true as const } : {}) } } : {}),
    ...(align === 'center' || align === 'end' || align === 'start' ? { align } : align === 'right' ? { align: 'end' as const } : align === 'left' ? { align: 'start' as const } : {}),
    ...(cell['wrap-option'] === 'wrap' ? { wrap: true as const } : {}),
    ...(indent && indent > 4 ? { indent: Math.min(15, Math.round(indent / 9)) } : {}),
    ...(size ? { size: Math.round(size * 10) / 10 } : {}),
    ...(cell['vertical-align'] === 'top' ? { up: 'top' as const } : cell['vertical-align'] === 'middle' ? { up: 'middle' as const } : {})
  };
};
const styleFrom = (node: XmlNode): Style => {
  const column = childOf(node, 'table-column-properties')?.attrs;
  const row = childOf(node, 'table-row-properties')?.attrs;
  const table = childOf(node, 'table-properties')?.attrs;
  const width = pixels(column?.['column-width']);
  const height = pixels(row?.['row-height']);
  const tab = hexOf(table?.['tab-color']);
  return {
    look: lookFrom(node),
    ...(node.attrs['data-style-name'] ? { data: node.attrs['data-style-name'] } : {}),
    ...(node.attrs['parent-style-name'] ? { parent: node.attrs['parent-style-name'] } : {}),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(table?.display === 'false' ? { hidden: true } : {}),
    ...(/^rl/.test(table?.['writing-mode'] ?? '') ? { rtl: true } : {}),
    ...(tab ? { tab } : {})
  };
};

/** `cell-content()<3`, `is-between(1,5)`, `contains-text("late")` as a rule that can be told from the cell. */
const conditionOf = (words: string): RuleKind | null => {
  const operand = (w: string): number | string | null => {
    const t = w.trim();
    if (/^".*"$/s.test(t)) return t.slice(1, -1).replace(/""/g, '"');
    return t && Number.isFinite(Number(t)) ? Number(t) : null;
  };
  const c = words.trim();
  const simple = /^(?:cell-content\(\)\s*)?(<=|>=|!=|=|<|>)\s*(.+)$/s.exec(c);
  if (simple) {
    const a = operand(simple[2]);
    const op = { '<': 'lessThan', '<=': 'lessThanOrEqual', '>': 'greaterThan', '>=': 'greaterThanOrEqual', '=': 'equal', '!=': 'notEqual' }[simple[1]] ?? 'equal';
    return a === null ? null : { as: 'compare', op, a };
  }
  const between = /^(?:cell-content-)?(?:is-)?(not-)?between\(([^,]+),([^)]+)\)$/.exec(c);
  if (between) {
    const [a, b] = [operand(between[2]), operand(between[3])];
    return a === null || b === null ? null : { as: 'compare', op: between[1] ? 'notBetween' : 'between', a, b };
  }
  const text = /^(contains-text|not-contains-text|begins-with|ends-with)\((".*")\)$/s.exec(c);
  if (text) return { as: 'words', how: ({ 'contains-text': 'has', 'not-contains-text': 'has-not', 'begins-with': 'begins', 'ends-with': 'ends' } as const)[text[1] as 'contains-text'], text: String(operand(text[2]) ?? '') };
  const top = /^(top|bottom)-(elements|percent)\((\d+)\)$/.exec(c);
  if (top) return { as: 'top', count: Number(top[3]), ...(top[2] === 'percent' ? { percent: true as const } : {}), ...(top[1] === 'bottom' ? { bottom: true as const } : {}) };
  const average = /^(above|below)-(equal-)?average$/.exec(c);
  if (average) return { as: 'average', ...(average[1] === 'below' ? { below: true as const } : {}), ...(average[2] ? { equal: true as const } : {}) };
  if (c === 'duplicate') return { as: 'same' };
  if (c === 'unique') return { as: 'same', unique: true };
  if (c === 'is-error') return { as: 'state', is: 'error' };
  if (c === 'is-no-error') return { as: 'state', is: 'fine' };
  return null;
};
const thresholdOf = ({ attrs: { type, value } }: XmlNode): Threshold =>
  type === 'minimum' || type === 'auto-minimum' ? { at: 'min', value: 0 } : type === 'maximum' || type === 'auto-maximum' ? { at: 'max', value: 0 } : { at: type === 'percent' ? 'percent' : type === 'percentile' ? 'percentile' : 'number', value: Number(value) || 0 };

/** A chart kept as a small document of its own inside the file. */
const chartFromOds = (zip: Zip, object: string, at: SheetChartSource['at'], to: SheetChartSource['to'], here: string): SheetChartSource | null => {
  const name = `${object.replace(/^\.\//, '')}/content.xml`;
  if (!zip.has(name)) return null;
  const root = xmlTree(zip.text(name));
  // `office:chart` holds the one `chart:chart`.
  const chart = childOf(findNode(root, 'chart'), 'chart');
  const plot = childOf(chart, 'plot-area');
  if (!chart || !plot) return null;
  const kind = (chart.attrs['chart:class'] ?? chart.attrs.class ?? '').replace(/^chart:/, '');
  const styles = new Map(childrenOf(childOf(root, 'automatic-styles'), 'style').map((s) => [s.attrs.name, childOf(s, 'chart-properties')?.attrs ?? {}]));
  const plotLook = styles.get(plot.attrs['style-name']) ?? {};
  const as = ({ bar: plotLook.vertical === 'true' ? 'bar' : 'column', line: 'line', area: 'area', circle: 'pie', ring: 'pie', scatter: 'scatter', bubble: 'scatter', radar: 'line', stock: 'line' } as Record<string, SheetChartSource['as']>)[kind];
  if (!as) return null;
  const label = childrenOf(plot, 'axis')
    .map((a) => childOf(a, 'categories')?.attrs['cell-range-address'])
    .find(Boolean);
  const series = childrenOf(plot, 'series').flatMap((s): SheetChartSource['series'] => {
    const refs = refsIn(s.attrs['values-cell-range-address'], here);
    const domain = refsIn(childOf(s, 'domain')?.attrs['cell-range-address'], here);
    const from = refsIn(s.attrs['label-cell-address'], here);
    const said = /^"(.*)"$/s.exec(s.attrs['label-string'] ?? '')?.[1];
    return refs.length ? [{ values: { refs }, ...(said ? { name: said } : from.length ? { nameFrom: { refs: from } } : {}), ...(domain.length ? { x: { refs: domain } } : {}) }] : [];
  });
  if (!series.length) return null;
  const title = childrenOf(childOf(chart, 'title'), 'p').map(textOf).join(' ').trim();
  return {
    as,
    ...(title ? { title } : {}),
    ...(label ? { labels: { refs: refsIn(label, here) } } : {}),
    series,
    at,
    ...(to ? { to } : {}),
    ...(plotLook.stacked === 'true' || plotLook.percentage === 'true' ? { stacked: true as const } : {})
  };
};

/** What the program remembers of the window: the open sheet, and the rows and columns that stay in view. */
const viewsOf = (zip: Zip): { active?: string; frozen: Map<string, { rows: number; columns: number }>; bare: Set<string> } => {
  const frozen = new Map<string, { rows: number; columns: number }>();
  const bare = new Set<string>();
  let active: string | undefined;
  if (zip.has('settings.xml')) {
    const walk = (node: XmlNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'config-item' && child.attrs.name === 'ActiveTable') active = textOf(child);
        if (child.name === 'config-item-map-named' && child.attrs.name === 'Tables') {
          for (const entry of childrenOf(child, 'config-item-map-entry')) {
            const items = new Map(childrenOf(entry, 'config-item').map((i) => [i.attrs.name, textOf(i)]));
            const held = (way: string): number => (items.get(`${way}SplitMode`) === '2' ? Number(items.get(`${way}SplitPosition`)) || 0 : 0);
            const [rows, columns] = [held('Vertical'), held('Horizontal')];
            if (entry.attrs.name && (rows || columns)) frozen.set(entry.attrs.name, { rows: Math.min(rows, 1000), columns: Math.min(columns, 200) });
            if (entry.attrs.name && items.get('ShowGrid') === 'false') bare.add(entry.attrs.name);
          }
        } else walk(child);
      }
    };
    walk(xmlTree(zip.text('settings.xml')));
  }
  return { ...(active === undefined ? {} : { active }), frozen, bare };
};

/** Words of a cell: paragraphs one under another, each with its own looks and links. */
const wordsOf = (paragraphs: readonly XmlNode[], styleLook: (name: string | undefined) => CellLook): { text: string; runs: TextRun[] | null; link?: string } => {
  const runs: TextRun[] = [];
  let marked = false;
  let link: string | undefined;
  const walk = (node: XmlNode, look: Partial<TextRun>): void => {
    for (const child of node.children) {
      if (typeof child === 'string') runs.push({ text: child.replace(/\s+/g, ' '), ...look });
      else if (child.name === 's') runs.push({ text: ' '.repeat(Math.min(1000, Number(child.attrs.c) || 1)), ...look });
      else if (child.name === 'tab') runs.push({ text: '\t', ...look });
      else if (child.name === 'line-break') runs.push({ text: '\n', ...look });
      else if (child.name === 'a') {
        link ??= child.attrs.href;
        walk(child, look);
      } else if (child.name === 'span') {
        const own = styleLook(child.attrs['style-name']);
        const next: Partial<TextRun> = { ...look, ...(own.bold ? { bold: true as const } : {}), ...(own.italic ? { italic: true as const } : {}), ...(own.underline ? { underline: true as const } : {}), ...(own.strike ? { strike: true as const } : {}), ...(own.color ? { color: own.color } : {}) };
        if (Object.keys(next).length) marked = true;
        walk(child, next);
      } else walk(child, look);
    }
  };
  paragraphs.forEach((p, i) => {
    if (i) runs.push({ text: '\n' });
    walk(p, {});
  });
  const text = runs.map((r) => r.text).join('');
  return { text, runs: marked ? runs.filter((r) => r.text) : null, ...(link ? { link } : {}) };
};

export const streamOds = (bytes: Uint8Array, caps: ReadCaps, on: OnSheetPart, options: StreamOptions = {}): { left: string[] } => {
  const zip = openZip(bytes, caps);
  if (zip.has('META-INF/manifest.xml') && /<(?:\w+:)?encryption-data\b/.test(zip.text('META-INF/manifest.xml'))) throw new ReadRefusal('password');
  if (!zip.has('content.xml')) throw new ReadRefusal('damaged');
  // The names of all sheets first, so that they stand there while the first one is read.
  const names: string[] = [];
  const tableStyles: string[] = [];
  let tail = '';
  zip.pieces('content.xml', (piece) => {
    const words = tail + piece;
    let end = 0;
    for (const m of words.matchAll(/<(?:[\w-]+:)?table\s([^>]*table:name=(?:"[^"]*"|'[^']*')[^>]*)>/g)) {
      const attrs = attrsIn(m[1]);
      if (names.length <= caps.sheets) tableStyles[names.push(attrs.name ?? '') - 1] = attrs['style-name'] ?? '';
      end = m.index + m[0].length;
    }
    const last = words.lastIndexOf('<');
    tail = words.slice(Math.max(end, last, words.length - 100_000));
  });
  // Such a file always has a sheet, an empty one if need be.
  if (!names.length) throw new ReadRefusal('damaged');
  const views = viewsOf(zip);

  const styles = new Map<string, Style>();
  /** The styles of times by name, as a workbook would write them: a length of time goes past 24 hours. */
  const times = new Map<string, string>();
  const keep = (node: XmlNode): void => {
    if (node.name === 'time-style' && node.attrs.name) times.set(node.attrs.name, `${node.attrs['truncate-on-overflow'] === 'false' ? '[h]' : 'h'}:mm${childOf(node, 'seconds') ? ':ss' : ''}`);
    if (node.name === 'style' && node.attrs.name && styles.size < 60_000) {
      const style = styleFrom(node);
      styles.set(`${node.attrs.family}/${node.attrs.name}`, style);
      // A rule names a style as the person does ("My style"), a cell as the file does ("My_20_style").
      if (node.attrs['display-name']) styles.set(`${node.attrs.family}/${node.attrs['display-name']}`, style);
    }
  };
  if (zip.has('styles.xml')) {
    const common = xmlTree(zip.text('styles.xml'));
    for (const group of ['styles', 'automatic-styles']) childrenOf(childOf(common, group)).forEach(keep);
    const usual = childrenOf(childOf(common, 'styles'), 'default-style').find((s) => s.attrs.family === 'table-cell');
    if (usual) styles.set('usual', styleFrom(usual));
  }
  const usualSize = styles.get('table-cell/Default')?.look.size ?? styles.get('usual')?.look.size;
  const looks: CellLook[] = [{}];
  /** Words are shown as the file has them; the format is for what is worked out from the numbers. */
  const formats: string[] = ['General'];
  const formatOf = (name: string | undefined, depth = 0): string => {
    const style = name && depth <= 20 ? styles.get(`table-cell/${name}`) : undefined;
    return style?.data ? (times.get(style.data) ?? 'General') : style?.parent ? formatOf(style.parent, depth + 1) : 'General';
  };
  const lookAt = new Map<string, number>();
  const fullLook = (family: string, name: string | undefined, depth = 0): CellLook => {
    const style = name ? styles.get(`${family}/${name}`) : undefined;
    if (!style || depth > 20) return {};
    return { ...(style.parent ? fullLook(family, style.parent, depth + 1) : {}), ...style.look };
  };
  const lookOf = (name: string | undefined): number => {
    if (!name) return 0;
    let at = lookAt.get(name);
    if (at === undefined) {
      const { size, ...rest } = fullLook('table-cell', name);
      const look: CellLook = { ...rest, ...(size && size !== usualSize ? { size } : {}) };
      const format = formatOf(name);
      at = Object.keys(look).length || format !== 'General' ? looks.push(look) - 1 : 0;
      if (at) formats[at] = format;
      lookAt.set(name, at);
    }
    return at;
  };
  const left = new Set<string>();
  let pictures = 0;
  let undrawn = 0;
  let told = false;
  let active = Math.max(0, names.indexOf(views.active ?? ''));
  const tellBook = (): void => {
    told = true;
    // Every style there is, before the first cell: a rule names one of the same list.
    for (const style of styles.keys()) if (style.startsWith('table-cell/')) lookOf(style.slice(11));
    const sheets: BookHead['sheets'] = names.slice(0, caps.sheets).map((name, i) => ({ name, ...(styles.get(`table/${tableStyles[i]}`)?.hidden ? { hidden: true as const } : {}) }));
    if (sheets[active]?.hidden) active = Math.max(0, sheets.findIndex((s) => !s.hidden));
    on({ what: 'book', book: { sheets, active, looks, formats, ruleLooks: looks, names: [], left: [] } });
  };

  let sheet = -1;
  let head: SheetHead | null = null;
  let headTold = false;
  let foot: SheetFoot = NO_FOOT;
  let writer: RowsWriter | null = null;
  let nested = 0;
  let columnAt = 0;
  let columnLooks: [until: number, look: number][] = [];
  let row = 0;
  let column = 0;
  let rowRepeat = 1;
  let rowHeight: number | undefined;
  let rowHidden = false;
  let [cellAttrs, cellRepeat, covered] = ['', 1, false];
  let inCell = false;
  let paragraphs: XmlNode[] = [];
  let quickText: string | null = null;
  /** Inside of that first paragraph, not after it. */
  let quickOpen = false;
  let tree: TreeKeeper | null = null;
  let own: XmlNode[] = [];
  let [cellsKept, seenRows, keptRows, lastColumn] = [0, 0, 0, 0];
  let full = false;
  interface Made { column: number; repeat: number; kind: number; number: number; words: string | number | null; look: number; formula: string }
  let line: Made[] = [];
  let sharedWords = 0;
  let inStyles = false;
  let room = caps.cells;
  const most = options.rows ?? Infinity;
  const lastSheet = Math.min(names.length, caps.sheets, options.sheets ?? Infinity);

  const tellHead = (): void => {
    if (headTold || !head) return;
    headTold = true;
    on({ what: 'head', sheet, head });
  };
  const cellEnd = (): void => {
    const at = column;
    column += cellRepeat;
    const type = attrIn(cellAttrs, 'office:value-type');
    const [across, down] = [Number(attrIn(cellAttrs, 'table:number-columns-spanned')) || 1, Number(attrIn(cellAttrs, 'table:number-rows-spanned')) || 1];
    if ((across > 1 || down > 1) && foot.merges.length < 100_000) foot.merges.push({ row, column: at, rows: Math.min(down, MOST_ROWS - row), columns: Math.min(across, MOST_COLUMNS - at) });
    for (const node of own) {
      if (node.name === 'annotation') {
        const words = childrenOf(node, 'p').map(textOf).join('\n').trim();
        if (words) foot.comments.push({ row, column: at, text: words.slice(0, 20_000) });
      } else frame(node, { row, column: at, x: Math.round(pixels(node.attrs.x) ?? 0), y: Math.round(pixels(node.attrs.y) ?? 0) });
    }
    const name = attrIn(cellAttrs, 'table:style-name');
    let look = lookOf(name);
    if (!name) for (const [until, l] of columnLooks) if (at < until) {
      look = l;
      break;
    }
    const styled = Boolean(looks[look].fill ?? looks[look].line);
    const formula = attrIn(cellAttrs, 'table:formula') ?? '';
    const words = quickText !== null && !paragraphs.length ? { text: quickText.replace(/\s+/g, ' ').trim(), runs: null, link: undefined } : wordsOf(paragraphs, (n) => fullLook('text', n));
    const has = !covered && Boolean(type || words.text);
    if (has || (formula && !covered)) {
      lastColumn = Math.max(lastColumn, at + (cellRepeat > 1000 ? 1 : cellRepeat));
      seenRows = row + 1;
    }
    if (words.link && foot.links.length < 100_000) {
      const place = words.link.startsWith('#') ? refsIn(words.link.slice(1).replace(/^\$?([^.]+)$/, '$1.A1'))[0] : undefined;
      const link = openable(words.link);
      if (link || place) foot.links.push({ area: { row, column: at, rows: 1, columns: 1 }, ...(link ? { link } : place ? { to: `'${place.sheet.replace(/'/g, "''")}'!${words.link.slice(words.link.lastIndexOf('.') + 1)}` } : {}) });
    }
    if (full || at >= MOST_COLUMNS || (!has && !formula && !(styled && at + cellRepeat < 1000))) return;
    const base = { column: at, repeat: Math.min(cellRepeat, MOST_COLUMNS - at), look, formula: formula && plainFormula(formula) };
    // An accounting format leaves room around a number; words keep theirs.
    const text = type === 'string' || !type ? words.text : words.text.trim();
    // The words only where the plain number would not say the same.
    const shown = (n: number): string | null => (text === plainNumber(n) ? null : text);
    if (!has) line.push({ ...base, kind: KIND.empty, number: 0, words: null });
    else if (type === 'float' || type === 'percentage' || type === 'currency') {
      const n = Number(attrIn(cellAttrs, 'office:value'));
      const error = /^(?:#|Err:\d)/.test(text) && Boolean(formula);
      line.push(error ? { ...base, kind: KIND.error, number: 0, words: text } : { ...base, kind: KIND.number, number: n, words: shown(n) });
    } else if (type === 'date') {
      const m = /^(-?\d{1,6})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d))?/.exec(attrIn(cellAttrs, 'office:date-value') ?? '');
      line.push(m ? { ...base, kind: KIND.date, number: serialOf(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)), words: text } : { ...base, kind: KIND.text, number: 0, words: text });
    } else if (type === 'time') {
      const m = /^(-)?PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?/.exec(attrIn(cellAttrs, 'office:time-value') ?? '');
      line.push({ ...base, kind: numberFormat(formats[look]).isLength ? KIND.number : KIND.date, number: m ? ((m[1] ? -1 : 1) * (Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0))) / 86_400 : 0, words: text });
    } else if (type === 'boolean') line.push({ ...base, kind: KIND.boolean, number: attrIn(cellAttrs, 'office:boolean-value') === 'true' ? 1 : 0, words: text && !/^(?:true|false)$/i.test(text) ? text : null });
    else if (/^(?:#\S|Err:\d)/.test(text) && formula) line.push({ ...base, kind: KIND.error, number: 0, words: text });
    else {
      const said = (text || attrIn(cellAttrs, 'office:string-value')) ?? '';
      if (words.runs) {
        on({ what: 'words', texts: [said], runs: [[0, words.runs]] });
        line.push({ ...base, kind: KIND.text, number: 0, words: -2 - sharedWords });
        sharedWords += 1;
        // A formula whose result is no words has one; without a kind of value it was never worked out.
      } else line.push({ ...base, kind: said || (formula && type) ? KIND.text : KIND.empty, number: 0, words: said || (formula && type) ? said.slice(0, caps.textRun) : null });
    }
  };
  const rowEnd = (): void => {
    const filled = line.some((c) => c.kind !== KIND.empty || c.formula);
    // The empty rows down to the end of a sheet come as one row, repeated a million times.
    const times = filled ? Math.min(rowRepeat, MOST_ROWS - row) : line.length && rowRepeat < 1000 ? rowRepeat : rowHidden ? Math.min(rowRepeat, 5000) : 1;
    if (filled) seenRows = row + times;
    if (writer && !full)
      for (let i = 0; i < times; i += 1) {
        if (row + i >= most) break;
        if (writer.count >= room) {
          full = true;
          break;
        }
        writer.row(row + i, rowHeight, rowHidden);
        for (const c of line)
          for (let n = 0; n < (c.repeat > 1000 && c.kind === KIND.empty ? 1 : c.repeat); n += 1) {
            writer.cell(c.column + n, c.kind, c.number, c.words, c.look);
            if (c.formula) writer.formula(c.formula);
          }
        keptRows = row + i + 1;
      }
    row = Math.min(MOST_ROWS, row + rowRepeat);
    line = [];
  };
  const frame = (node: XmlNode, at: SheetSpot): void => {
    const object = childOf(node, 'object')?.attrs.href;
    const end = refsIn(node.attrs['end-cell-address'], names[sheet])[0];
    if (object) {
      const chart = chartFromOds(zip, object, { row: at.row, column: at.column }, end && { row: end.area.row, column: end.area.column }, names[sheet]);
      if (chart) foot.charts.push(chart);
      else undrawn += 1;
      return;
    }
    const image = childOf(node, 'image');
    if (!image) return;
    const part = (image.attrs.href ?? '').replace(/^\.\//, '');
    const size = [pixels(node.attrs.width), pixels(node.attrs.height)];
    if (/^[a-z][a-z0-9+.-]*:/i.test(part)) left.add('a picture from the web');
    else if (!zip.has(part) || !size[0] || !size[1] || (foot.pictures?.length ?? 0) >= MOST_PICTURES) pictures += 1;
    else {
      const alt = (textOf(childOf(node, 'desc')) || textOf(childOf(node, 'title'))).trim().slice(0, 500);
      foot.pictures = [...(foot.pictures ?? []), { part, at, width: Math.round(size[0]), height: Math.round(size[1]), ...(alt ? { alt } : {}) }];
    }
  };
  const sheetEnd = (): void => {
    tellHead();
    if (!writer) return;
    writer.flush();
    cellsKept += writer.count;
    foot.rows = Math.min(seenRows, full || most < seenRows ? keptRows : seenRows);
    foot.columns = lastColumn;
    if (foot.rows < seenRows) foot.cut = { rows: seenRows - foot.rows };
    else for (const m of foot.merges) if (m.row < foot.rows && m.column < foot.columns && m.columns < 200 && m.rows < 2000) [foot.rows, foot.columns] = [Math.max(foot.rows, m.row + m.rows), Math.max(foot.columns, m.column + m.columns)];
    on({ what: 'foot', sheet, foot });
    writer = null;
    options.progress?.((sheet + 1) / names.length);
  };
  const conditions = (node: XmlNode): void => {
    for (const f of childrenOf(node, 'conditional-format')) {
      const areas: Area[] = refsIn(f.attrs['target-range-address'], names[sheet]).map((r) => r.area);
      if (!areas.length || foot.rules.length >= 500) continue;
      for (const c of childrenOf(f)) {
        if (c.name === 'condition') {
          const rule = conditionOf(c.attrs.value ?? '');
          if (rule) foot.rules.push({ areas, rule, look: lookOf(c.attrs['apply-style-name'] ?? '') });
          else if (/^formula-is/.test(c.attrs.value ?? '')) left.add('colours that a formula decides');
        } else if (c.name === 'color-scale') {
          const stops = childrenOf(c, 'color-scale-entry').map((s) => ({ at: thresholdOf(s), colour: hexOf(s.attrs.color) ?? '#ffffff' }));
          if (stops.length > 1) foot.rules.push({ areas, rule: { as: 'scale', stops } });
        } else if (c.name === 'data-bar') {
          const [from, to] = childrenOf(c, 'formatting-entry').map(thresholdOf);
          const colour = hexOf(c.attrs['positive-color']);
          if (from && to && colour) foot.rules.push({ areas, rule: { as: 'bar', from, to, colour, ...(c.attrs['show-value'] === 'false' ? { alone: true as const } : {}) } });
        } else if (c.name === 'icon-set') left.add('icons that a rule puts on cells');
      }
    }
  };

  /** Elements that are read whole: their children are of no interest one by one. */
  const treeDone = (node: XmlNode): void => {
    if (inStyles) keep(node);
    else if (node.name === 'p') paragraphs.push(node);
    else if (node.name === 'conditional-formats') conditions(node);
    else if (node.name === 'shapes') for (const f of childrenOf(node, 'frame')) frame(f, { row: Math.round((pixels(f.attrs.y) ?? 0) / 20), column: Math.round((pixels(f.attrs.x) ?? 0) / 85) });
    else own.push(node);
  };
  const reader = quickXml(
    {
      open(name, attrs) {
        if (tree) return tree.open(name, attrs);
        if (inStyles) {
          tree = new TreeKeeper();
          return tree.open(name, attrs);
        }
        if (inCell) {
          if (name === 'p' && paragraphs.length === 0 && quickText === null) {
            // Plain words are the rule; a tree is only made for marked ones.
            quickText = '';
            quickOpen = true;
            return;
          }
          if (quickText !== null && quickOpen) {
            // The paragraph turns out to be marked: what was read of it becomes the start of a tree.
            tree = new TreeKeeper();
            tree.open('p', '');
            tree.text(quickText);
            quickText = null;
            quickOpen = false;
            return tree.open(name, attrs);
          }
          if (quickText !== null && name === 'p') {
            paragraphs.push({ name: 'p', full: 'p', attrs: {}, children: [quickText] });
            quickText = null;
          }
          tree = new TreeKeeper();
          return tree.open(name, attrs);
        }
        switch (name) {
          case 'automatic-styles':
            inStyles = true;
            break;
          case 'spreadsheet':
            tellBook();
            break;
          case 'table': {
            nested += 1;
            if (nested > 1) break;
            sheet += 1;
            if (sheet >= lastSheet) {
              if (sheet >= names.length || options.sheets === undefined) left.add('more sheets than can be shown');
              break;
            }
            const style = styles.get(`table/${attrIn(attrs, 'table:style-name')}`);
            head = {
              rows: 0,
              columns: 0,
              widths: [],
              hiddenColumns: [],
              frozen: views.frozen.get(names[sheet]) ?? { rows: 0, columns: 0 },
              ...(style?.rtl ? { direction: 'rtl' as const } : {}),
              ...(style?.tab ? { tab: style.tab } : {}),
              ...(views.bare.has(names[sheet]) ? { bare: true as const } : {})
            };
            headTold = false;
            foot = { ...NO_FOOT, merges: [], links: [], comments: [], charts: [], tables: [], rules: [] };
            room = Math.max(caps.cells - cellsKept, Math.ceil(caps.cells / 50));
            const target = sheet;
            writer = new RowsWriter(target, (rows) => on({ what: 'rows', rows }));
            [columnAt, columnLooks, row, seenRows, keptRows, lastColumn, full, line] = [0, [], 0, 0, 0, 0, false, []];
            break;
          }
          case 'table-column': {
            if (!head || headTold || nested !== 1) break;
            const times = Number(attrIn(attrs, 'table:number-columns-repeated')) || 1;
            const width = styles.get(`table-column/${attrIn(attrs, 'table:style-name')}`)?.width;
            const until = Math.min(MOST_COLUMNS, columnAt + times);
            const seen = attrIn(attrs, 'table:visibility');
            if (seen === 'collapse' || seen === 'filter') head.hiddenColumns.push([columnAt, until - 1]);
            else if (width) head.widths.push([columnAt, until - 1, Math.round(width)]);
            columnLooks.push([until, lookOf(attrIn(attrs, 'table:default-cell-style-name'))]);
            columnAt = until;
            break;
          }
          case 'table-row': {
            if (!writer || nested !== 1) break;
            tellHead();
            rowRepeat = Math.max(1, Number(attrIn(attrs, 'table:number-rows-repeated')) || 1);
            rowHeight = styles.get(`table-row/${attrIn(attrs, 'table:style-name')}`)?.height;
            const seen = attrIn(attrs, 'table:visibility');
            rowHidden = seen === 'collapse' || seen === 'filter';
            column = 0;
            break;
          }
          case 'table-cell':
          case 'covered-table-cell':
            if (!writer || nested !== 1) break;
            inCell = true;
            cellAttrs = attrs;
            cellRepeat = Math.max(1, Number(attrIn(attrs, 'table:number-columns-repeated')) || 1);
            covered = name !== 'table-cell';
            paragraphs = [];
            quickText = null;
            own = [];
            break;
          case 'shapes':
          case 'conditional-formats':
            if (writer) {
              tree = new TreeKeeper();
              tree.open(name, attrs);
            }
            break;
          default:
        }
      },
      text(words) {
        if (tree) tree.text(words);
        else if (quickOpen) quickText += words;
      },
      close(name) {
        if (tree) {
          const done = tree.close();
          if (done) {
            tree = null;
            treeDone(done);
          }
          return;
        }
        if (inStyles) {
          if (name === 'automatic-styles') inStyles = false;
          return;
        }
        if (name === 'p') quickOpen = false;
        else if (name === 'table-cell' || name === 'covered-table-cell') {
          if (inCell) {
            inCell = false;
            if (quickText !== null && paragraphs.length) {
              paragraphs.push({ name: 'p', full: 'p', attrs: {}, children: [quickText] });
              quickText = null;
            }
            cellEnd();
          }
        } else if (name === 'table-row' && writer && nested === 1) rowEnd();
        else if (name === 'table') {
          nested -= 1;
          if (!nested) sheetEnd();
        }
      }
    },
    caps
  );
  let broken = false;
  try {
    zip.pieces('content.xml', (piece, last) => {
      reader.write(piece);
      if (last) reader.end();
    });
  } catch (error) {
    if (!(error instanceof ReadRefusal) || error.code !== 'damaged' || !told || sheet < 0) throw error;
    broken = true;
  }
  if (broken) {
    foot.broken = true;
    sheetEnd();
  }
  if (!told) throw new ReadRefusal('damaged');
  if (pictures) left.add(pictures === 1 ? '1 picture' : `${pictures} pictures`);
  if (undrawn) left.add(undrawn === 1 ? '1 chart of a kind that cannot be drawn here' : `${undrawn} charts of a kind that cannot be drawn here`);
  if (zip.names.some((n) => /^(?:Basic|Scripts)\//.test(n))) left.add('macros');
  return { left: [...left] };
};

export const readOds = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): Workbook => {
  const cells = new BookCells();
  const { left } = streamOds(bytes, caps, (part) => cells.take(part));
  return { ...toWorkbook(cells, chartsOn), left };
};
