// Excel workbooks (.xlsx, .xlsm). The book, its styles and its shared words are read first, then one sheet after another,
// the one that was open first, each streamed: the first rows are handed over long before a large sheet is read to its end.
//
//   streamXlsx(bytes, caps, on)     the parts, for the reader's worker
//   readXlsx(bytes, caps)           the contract's `Workbook`, for a small one
//
// A formula is kept as it is written, next to the result the file was saved with. Nothing is ever worked out. Macros,
// links to other workbooks and embedded files are not read.
import { runsText } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { areaOf, BookCells, KIND, MOST_COLUMNS, MOST_PICTURES, MOST_ROWS, NO_FOOT, openable, RowsWriter, toWorkbook, type Area, type BookHead, type OnSheetPart, type SheetFoot, type SheetHead, type SheetPicture, type SheetSpot, type SheetTable } from './cells.js';
import { ReadRefusal, type TextRun, type Workbook } from './contract.js';
import { numberFormat, serialOf } from './numberFormat.js';
import { partFrom, relationsOf, type Relation } from './officePackage.js';
import { attrIn, attrsIn, quickXml, TreeKeeper } from './quickXml.js';
import { chartFrom, chartsOn, refsOf, type SheetChartSource } from './sheetCharts.js';
import type { RuleKind, SheetRule, Threshold } from './sheetRules.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import { colourReader, fontLook, readStyles, type ColourOf } from './xlsxStyles.js';
import { openZip, type Zip } from './zip.js';

/** A width of the file ("8.43" letters) in pixels, as Excel draws it. */
const columnPixels = (width: number): number => Math.max(0, Math.min(2000, Math.trunc(((256 * width + 18) / 256) * 7)));
const POINT = 4 / 3;
const MOST_MERGES = 100_000;
const MOST_CHARTS = 200;
const MOST_RULES = 500;

/** "_x000D_" is how a sheet writes a sign XML cannot hold. */
const unescaped = (words: string): string => (words.includes('_x') ? words.replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) : words).replace(/\r\n?/g, '\n');

/** Words with their own looks inside one cell; null when all of it looks the same. */
const runsOf = (node: XmlNode, colour: ColourOf): { text: string; runs: TextRun[] | null } => {
  const pieces = childrenOf(node, 'r');
  if (!pieces.length) return { text: unescaped(textOf(childOf(node, 't'))), runs: null };
  let marked = false;
  const runs = pieces.map((r): TextRun => {
    const { points: _, size: _size, fill: _fill, ...look } = fontLook(childOf(r, 'rPr'), colour);
    const shift = childOf(childOf(r, 'rPr'), 'vertAlign')?.attrs.val;
    const run: TextRun = {
      text: unescaped(textOf(childOf(r, 't'))),
      ...(look.bold ? { bold: true as const } : {}),
      ...(look.italic ? { italic: true as const } : {}),
      ...(look.underline ? { underline: true as const } : {}),
      ...(look.strike ? { strike: true as const } : {}),
      ...(look.color ? { color: look.color } : {}),
      ...(shift === 'superscript' ? { shift: 'up' as const } : shift === 'subscript' ? { shift: 'down' as const } : {})
    };
    if (Object.keys(run).length > 1) marked = true;
    return run;
  });
  return { text: runsText(runs), runs: marked ? runs.filter((r) => r.text) : null };
};

interface SheetEntry {
  name: string;
  path: string;
  hidden: boolean;
  /** A sheet that is only a chart. */
  chartOnly: boolean;
}
interface Book {
  zip: Zip;
  caps: ReadCaps;
  colour: ColourOf;
  accents: (n: number) => string | undefined;
  isDate: Uint8Array;
  /** Looks worth keeping an empty cell for. */
  painted: Uint8Array;
  date1904: boolean;
  /** Cells kept so far, in all sheets. */
  cells: number;
  sheets: SheetEntry[];
  left: Set<string>;
  pictures: number;
  undrawn: number;
}

const partOf = (zip: Zip, name: string): XmlNode | null => (zip.has(name) ? xmlTree(zip.text(name)) : null);
const byType = (relations: Map<string, Relation>, type: string): Relation[] => [...relations.values()].filter((r) => r.type === type && !r.outside);

/** Words shared by the cells, `<si>` by `<si>`. */
const streamWords = (book: Book, name: string, on: OnSheetPart): void => {
  const { zip, caps, colour } = book;
  if (!name || !zip.has(name)) return;
  let texts: string[] = [];
  let runs: [number, TextRun[]][] = [];
  let characters = 0;
  let words = '';
  let inside = false;
  let reading = false;
  let phonetic = 0;
  const rich = new TreeKeeper();
  const send = (): void => {
    if (texts.length) on({ what: 'words', texts, ...(runs.length ? { runs } : {}) });
    texts = [];
    runs = [];
  };
  const reader = quickXml(
    {
      open(name, attrs) {
        if (rich.on) rich.open(name, attrs);
        else if (name === 'si') {
          inside = true;
          words = '';
        } else if (inside && name === 'r') rich.open(name, attrs);
        else if (name === 'rPh') phonetic += 1;
        else if (name === 't' && inside && !phonetic) reading = true;
      },
      text(piece) {
        if (rich.on) rich.text(piece);
        else if (reading) words += piece;
      },
      close(name) {
        if (rich.on) {
          const r = rich.close();
          if (r) pieces.push(r);
          return;
        }
        if (name === 't') reading = false;
        else if (name === 'rPh') phonetic -= 1;
        else if (name === 'si') {
          inside = false;
          let text = pieces.length ? '' : unescaped(words);
          if (pieces.length) {
            const made = runsOf({ name: 'si', full: 'si', attrs: {}, children: pieces }, colour);
            text = made.text;
            if (made.runs) runs.push([texts.length, made.runs]);
            pieces = [];
          }
          if ((characters += text.length) > caps.unpackedBytes) throw new ReadRefusal('too-large');
          texts.push(text.length > caps.textRun ? text.slice(0, caps.textRun) : text);
          if (texts.length >= 100_000) send();
        }
      }
    },
    caps
  );
  let pieces: XmlNode[] = [];
  zip.pieces(name, (piece, last) => {
    reader.write(piece);
    if (last) reader.end();
  });
  send();
};

const thresholdOf = (node: XmlNode | undefined): Threshold => {
  const { type, val } = node?.attrs ?? {};
  const value = Number(val);
  if (type === 'min' || type === 'autoMin') return { at: 'min', value: 0 };
  if (type === 'max' || type === 'autoMax') return { at: 'max', value: 0 };
  return { at: type === 'percent' ? 'percent' : type === 'percentile' ? 'percentile' : 'number', value: Number.isFinite(value) ? value : 0 };
};
/** A number or words written out in a rule; null for anything that would have to be worked out. */
const operandOf = (formula: string): number | string | null => {
  const f = formula.trim();
  if (/^".*"$/s.test(f)) return f.slice(1, -1).replace(/""/g, '"');
  return f !== '' && Number.isFinite(Number(f)) ? Number(f) : null;
};
const ruleOf = (node: XmlNode, colour: ColourOf): RuleKind | null => {
  const a = node.attrs;
  const formulas = childrenOf(node, 'formula').map(textOf);
  switch (a.type) {
    case 'dataBar': {
      const bar = childOf(node, 'dataBar');
      const [from, to] = childrenOf(bar, 'cfvo').map(thresholdOf);
      const fill = colour(childOf(bar, 'color'));
      return from && to && fill ? { as: 'bar', from, to, colour: fill, ...(bar?.attrs.showValue === '0' ? { alone: true as const } : {}) } : null;
    }
    case 'colorScale': {
      const scale = childOf(node, 'colorScale');
      const colours = childrenOf(scale, 'color').map((c) => colour(c) ?? '#ffffff');
      const stops = childrenOf(scale, 'cfvo').map((v, i) => ({ at: thresholdOf(v), colour: colours[i] ?? '#ffffff' }));
      return stops.length > 1 ? { as: 'scale', stops } : null;
    }
    case 'cellIs': {
      const [x, y] = formulas.map(operandOf);
      return x === null || x === undefined || y === null ? null : { as: 'compare', op: a.operator ?? 'equal', a: x, ...(y === undefined ? {} : { b: y }) };
    }
    case 'containsText': return a.text ? { as: 'words', how: 'has', text: a.text } : null;
    case 'notContainsText': return a.text ? { as: 'words', how: 'has-not', text: a.text } : null;
    case 'beginsWith': return a.text ? { as: 'words', how: 'begins', text: a.text } : null;
    case 'endsWith': return a.text ? { as: 'words', how: 'ends', text: a.text } : null;
    case 'top10': return { as: 'top', count: Number(a.rank) || 10, ...(a.percent === '1' ? { percent: true as const } : {}), ...(a.bottom === '1' ? { bottom: true as const } : {}) };
    case 'aboveAverage': return a.stdDev ? null : { as: 'average', ...(a.aboveAverage === '0' ? { below: true as const } : {}), ...(a.equalAverage === '1' ? { equal: true as const } : {}) };
    case 'duplicateValues': return { as: 'same' };
    case 'uniqueValues': return { as: 'same', unique: true };
    case 'containsBlanks': return { as: 'state', is: 'empty' };
    case 'notContainsBlanks': return { as: 'state', is: 'filled' };
    case 'containsErrors': return { as: 'state', is: 'error' };
    case 'notContainsErrors': return { as: 'state', is: 'fine' };
    default: return null;
  }
};
const areasOf = (sqref: string | undefined): Area[] => (sqref ?? '').split(/\s+/).map(areaOf).filter((a): a is Area => a !== null).slice(0, 200);

/** The charts and the pictures of a drawing. */
const drawingOf = (book: Book, name: string): { charts: SheetChartSource[]; pictures: SheetPicture[] } => {
  const { zip, caps } = book;
  const root = partOf(zip, name);
  const charts: SheetChartSource[] = [];
  const pictures: SheetPicture[] = [];
  if (!root) return { charts, pictures };
  const relations = relationsOf(zip, name, caps);
  const corner = (node: XmlNode | undefined): { row: number; column: number } | undefined => {
    const [row, column] = [Number(textOf(childOf(node, 'row'))), Number(textOf(childOf(node, 'col')))];
    return node && row >= 0 && column >= 0 ? { row, column } : undefined;
  };
  /** Sizes in a drawing are counted 9525 to a pixel. */
  const px = (value: string | undefined): number => Math.round((Number(value) || 0) / 9525);
  const spot = (node: XmlNode | undefined): SheetSpot | undefined => {
    const at = corner(node);
    return at && { ...at, x: px(textOf(childOf(node, 'colOff'))), y: px(textOf(childOf(node, 'rowOff'))) };
  };
  const picture = (anchor: XmlNode, pic: XmlNode): void => {
    const target = relations.get(findNode(pic, 'blip')?.attrs.embed ?? '');
    const size = childOf(anchor, 'ext');
    const to = spot(childOf(anchor, 'to'));
    if (!target || target.outside) book.left.add('a picture from the web');
    else if (!zip.has(target.target) || (!to && !size) || pictures.length >= MOST_PICTURES) book.pictures += 1;
    else {
      const about = findNode(pic, 'cNvPr')?.attrs;
      const alt = (about?.descr || about?.title || '').trim().slice(0, 500);
      const from = childOf(anchor, 'pos')?.attrs;
      pictures.push({ part: target.target, at: spot(childOf(anchor, 'from')) ?? { row: 0, column: 0, x: px(from?.x), y: px(from?.y) }, ...(to ? { to } : { width: px(size?.attrs.cx), height: px(size?.attrs.cy) }), ...(alt ? { alt } : {}) });
    }
  };
  for (const anchor of childrenOf(root)) {
    // A box that may be drawn in two ways holds the plain one under "Fallback".
    const at = corner(childOf(anchor, 'from')) ?? { row: 0, column: 0 };
    const to = corner(childOf(anchor, 'to'));
    const frames: XmlNode[] = [];
    const walk = (node: XmlNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'graphicFrame') frames.push(child);
        // One of several that were put together has no place of its own on the sheet.
        else if (child.name === 'pic' && node === anchor) picture(anchor, child);
        else if (child.name === 'pic') book.pictures += 1;
        else if (child.name !== 'Fallback') walk(child);
      }
    };
    walk(anchor);
    for (const frame of frames) {
      const id = findNode(frame, 'chart')?.attrs.id;
      const target = id ? relations.get(id) : undefined;
      if (!target || target.outside || charts.length >= MOST_CHARTS) continue;
      const part = target.type === 'chart' ? partOf(zip, target.target) : null;
      const chart = part && chartFrom(part, at, to);
      if (chart) charts.push(chart);
      else book.undrawn += 1;
    }
  }
  return { charts, pictures };
};

const commentsOf = (book: Book, relations: Map<string, Relation>, people: Map<string, string>): SheetFoot['comments'] => {
  const { zip } = book;
  const out = new Map<string, string>();
  for (const r of byType(relations, 'comments'))
    for (const c of childrenOf(childOf(partOf(zip, r.target) ?? undefined, 'commentList'), 'comment')) {
      if (c.attrs.ref) out.set(c.attrs.ref, runsOf(childOf(c, 'text') ?? c, () => undefined).text.trim());
    }
  // A talk about a cell is kept in a part of its own; the plain comment beside it only says to use a newer program.
  const talks = new Map<string, string[]>();
  for (const r of byType(relations, 'threadedComment'))
    for (const c of childrenOf(partOf(zip, r.target) ?? undefined, 'threadedComment')) {
      if (!c.attrs.ref) continue;
      const who = people.get(c.attrs.personId ?? '');
      const words = textOf(childOf(c, 'text')).trim();
      talks.set(c.attrs.ref, [...(talks.get(c.attrs.ref) ?? []), who ? `${who}: ${words}` : words]);
    }
  for (const [ref, said] of talks) out.set(ref, said.join('\n'));
  return [...out].flatMap(([ref, text]) => {
    const at = areaOf(ref);
    return at && text ? [{ row: at.row, column: at.column, text: text.slice(0, 20_000) }] : [];
  });
};

const tableOf = (book: Book, root: XmlNode | null): SheetTable | null => {
  const area = areaOf(root?.attrs.ref ?? '');
  if (!root || !area) return null;
  const style = childOf(root, 'tableStyleInfo');
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(style?.attrs.name ?? '');
  const n = m ? Number(m[2]) : 0;
  // Every group of styles goes through the theme once: no colour, then its six accents.
  const accent = m ? (n - 1) % 7 : -1;
  const colour = accent > 0 ? book.accents(accent) : undefined;
  return {
    name: root.attrs.displayName ?? root.attrs.name ?? '',
    area,
    head: root.attrs.headerRowCount !== '0',
    total: Number(root.attrs.totalsRowCount) > 0,
    columns: childrenOf(childOf(root, 'tableColumns'), 'tableColumn').map((c) => unescaped(c.attrs.name ?? '')),
    ...(colour ? { colour } : {}),
    ...(m && style?.attrs.showRowStripes === '1' ? { banded: true as const } : {}),
    ...(colour && m && (m[1] !== 'Light' || (n > 7 && n < 15)) ? { solid: true as const } : {})
  };
};

const streamSheet = (book: Book, index: number, people: Map<string, string>, on: OnSheetPart, room: number, most: number): void => {
  const { zip, caps, colour, isDate, painted } = book;
  const entry = book.sheets[index];
  const relations = relationsOf(zip, entry.path, caps);
  const head: SheetHead = { rows: 0, columns: 0, widths: [], hiddenColumns: [], frozen: { rows: 0, columns: 0 } };
  const foot: SheetFoot = { ...NO_FOOT, merges: [], links: [], comments: [], charts: [], tables: [], rules: [] };
  let told = false;
  const tell = (): void => {
    if (told) return;
    told = true;
    on({ what: 'head', sheet: index, head });
  };
  if (entry.chartOnly) {
    tell();
    for (const r of byType(relations, 'drawing')) foot.charts.push(...drawingOf(book, r.target).charts.map(({ to: _, ...c }) => ({ ...c, at: { row: 0, column: 0 } })));
    on({ what: 'foot', sheet: index, foot });
    return;
  }

  const writer = new RowsWriter(index, (rows) => on({ what: 'rows', rows }));
  const rules: { order: number; rule: SheetRule }[] = [];
  let [row, column, seenRow, lastColumn, kept] = [-1, -1, 0, 0, 0];
  let full = false;
  let inData = false;
  let inCell = false;
  let [type, look, value, formula] = ['n', 0, '', ''];
  let shared: string | undefined;
  let hasFormula = false;
  let hasValue = false;
  let reading: 'v' | 'f' | null = null;
  let hidden = false;
  let tree: TreeKeeper | null = null;
  let words: { text: string; runs: TextRun[] | null } | null = null;
  // The shared formulas of the sheet: where each was first written.
  const masters = new Map<string, { text: string; row: number; column: number }>();

  const cellDone = (): void => {
    inCell = false;
    const at = column;
    if (at >= MOST_COLUMNS || row >= MOST_ROWS) return;
    // A result of no words (`=IF(A1="","",…)`) is a result; only a formula without `<v>` was never worked out.
    const has = value !== '' || words !== null || (hasValue && type === 'str');
    if (has || hasFormula) {
      seenRow = Math.max(seenRow, row + 1);
      lastColumn = Math.max(lastColumn, at + 1);
    }
    if (full || row >= most || (!has && !hasFormula && !painted[look])) return;
    if (writer.count >= room) {
      full = true;
      return;
    }
    kept = row + 1;
    if (!has) writer.cell(at, KIND.empty, 0, null, look);
    else if (words) writer.cell(at, KIND.text, 0, words.text, look);
    else if (type === 's') writer.cell(at, KIND.text, 0, -2 - Number(value), look);
    else if (type === 'b') writer.cell(at, KIND.boolean, value === '1' || value === 'true' ? 1 : 0, null, look);
    else if (type === 'e') writer.cell(at, KIND.error, 0, value, look);
    else if (type === 'str' || type === 'inlineStr') writer.cell(at, KIND.text, 0, unescaped(value), look);
    else if (type === 'd') {
      const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/.exec(value);
      if (m) writer.cell(at, KIND.date, serialOf(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) - (book.date1904 ? 1462 : 0), null, look);
      else writer.cell(at, KIND.text, 0, value, look);
    } else {
      const number = Number(value);
      if (Number.isNaN(number)) writer.cell(at, KIND.text, 0, value, look);
      else writer.cell(at, isDate[look] ? KIND.date : KIND.number, number, null, look);
    }
    if (hasFormula) {
      if (shared !== undefined) {
        if (formula) masters.set(shared, { text: formula, row, column: at });
        const master = masters.get(shared);
        if (master) writer.formula(master.text, { key: shared, row: master.row, column: master.column });
      } else if (formula) writer.formula(unescaped(formula));
    }
  };

  const small = (node: XmlNode): void => {
    const a = node.attrs;
    switch (node.name) {
      case 'conditionalFormatting': {
        const areas = areasOf(a.sqref);
        for (const r of childrenOf(node, 'cfRule')) {
          if (r.attrs.type === 'iconSet') book.left.add('icons that a rule puts on cells');
          if (r.attrs.type === 'expression') book.left.add('colours that a formula decides');
          const rule = areas.length && rules.length < MOST_RULES ? ruleOf(r, colour) : null;
          if (rule) rules.push({ order: Number(r.attrs.priority) || 0, rule: { areas, rule, ...(r.attrs.dxfId ? { look: Number(r.attrs.dxfId) } : {}), ...(r.attrs.stopIfTrue === '1' ? { stop: true as const } : {}) } });
        }
        break;
      }
      case 'is':
        words = runsOf(node, colour);
        if (!words.text) words = null;
        break;
      default:
    }
  };

  const reader = quickXml(
    {
      open(name, attrs) {
        if (tree) return tree.open(name, attrs);
        if (inData) {
          if (name === 'c') {
            inCell = true;
            const r = attrIn(attrs, 'r');
            let at = 0;
            if (r) for (let i = 0; i < r.length && r.charCodeAt(i) >= 65; i += 1) at = at * 26 + (r.charCodeAt(i) & 31);
            // Cells may leave out where they stand: then one stands after the other.
            column = at ? at - 1 : column + 1;
            look = Number(attrIn(attrs, 's') ?? 0) || 0;
            type = attrIn(attrs, 't') ?? 'n';
            value = '';
            formula = '';
            shared = undefined;
            hasFormula = hasValue = false;
            words = null;
          } else if (name === 'v') {
            reading = 'v';
            hasValue = true;
          } else if (name === 'f') {
            reading = 'f';
            hasFormula = true;
            if (attrs && attrIn(attrs, 't') === 'shared') shared = attrIn(attrs, 'si');
          } else if (name === 'row') {
            const r = Number(attrIn(attrs, 'r'));
            row = r > 0 ? Math.max(row + 1, r - 1) : row + 1;
            column = -1;
            const height = attrIn(attrs, 'ht');
            const h = attrIn(attrs, 'hidden');
            hidden = h === '1' || h === 'true';
            if (!full && row < most && row < MOST_ROWS) writer.row(row, height ? Math.max(0, Math.min(2000, Number(height) * POINT)) : undefined, hidden);
          } else if (name === 'is') {
            tree = new TreeKeeper();
            tree.open(name, attrs);
          }
          return;
        }
        switch (name) {
          case 'dimension': {
            const area = areaOf(attrIn(attrs, 'ref') ?? '');
            if (area) [head.rows, head.columns] = [area.row + area.rows, area.column + area.columns];
            break;
          }
          case 'tabColor': {
            const tab = colour({ name, full: name, attrs: attrsIn(attrs), children: [] });
            if (tab) head.tab = tab;
            break;
          }
          case 'sheetView':
            if (/^(?:1|true)$/.test(attrIn(attrs, 'rightToLeft') ?? '')) head.direction = 'rtl';
            if (/^(?:0|false)$/.test(attrIn(attrs, 'showGridLines') ?? '')) head.bare = true;
            break;
          case 'pane':
            if (/^frozen/.test(attrIn(attrs, 'state') ?? '')) head.frozen = { rows: Math.min(1000, Number(attrIn(attrs, 'ySplit')) || 0), columns: Math.min(200, Number(attrIn(attrs, 'xSplit')) || 0) };
            break;
          case 'sheetFormatPr': {
            const [width, height] = [Number(attrIn(attrs, 'defaultColWidth')), Number(attrIn(attrs, 'defaultRowHeight'))];
            if (width > 0) head.width = columnPixels(width);
            if (height > 0) head.height = height * POINT;
            break;
          }
          case 'col': {
            const [from, to, width] = [Number(attrIn(attrs, 'min')) - 1, Number(attrIn(attrs, 'max')) - 1, Number(attrIn(attrs, 'width'))];
            if (!(from >= 0 && to >= from) || head.widths.length > 20_000) break;
            if (/^(?:1|true)$/.test(attrIn(attrs, 'hidden') ?? '')) head.hiddenColumns.push([from, to]);
            else if (width > 0) head.widths.push([from, to, columnPixels(width)]);
            break;
          }
          case 'sheetData':
            inData = true;
            tell();
            break;
          case 'mergeCell': {
            const area = areaOf(attrIn(attrs, 'ref') ?? '');
            if (area && foot.merges.length < MOST_MERGES) foot.merges.push(area);
            break;
          }
          case 'autoFilter': {
            const area = areaOf(attrIn(attrs, 'ref') ?? '');
            if (area) foot.filter = area;
            break;
          }
          case 'hyperlink': {
            const area = areaOf(attrIn(attrs, 'ref') ?? '');
            const id = /(?:^|\s)[\w]+:id\s*=\s*["']([^"']+)/.exec(attrs)?.[1];
            const place = attrIn(attrs, 'location');
            const outside = id ? relations.get(id) : undefined;
            const link = openable(outside?.target ? outside.target + (place ? `#${place}` : '') : undefined);
            if (area && (link || (!outside && place)) && foot.links.length < MOST_MERGES) foot.links.push({ area, ...(link ? { link } : { to: place }) });
            break;
          }
          case 'conditionalFormatting':
            tree = new TreeKeeper();
            tree.open(name, attrs);
            break;
          default:
        }
      },
      text(piece) {
        if (tree) tree.text(piece);
        else if (reading === 'v') value += piece;
        else if (reading === 'f') formula += piece;
        if (value.length > caps.textRun || formula.length > caps.textRun) throw new ReadRefusal('too-large');
      },
      close(name) {
        if (tree) {
          const done = tree.close();
          if (done) {
            tree = null;
            small(done);
          }
          return;
        }
        if (name === 'v' || name === 'f') reading = null;
        else if (name === 'c' && inCell) cellDone();
        else if (name === 'sheetData') inData = false;
      }
    },
    caps
  );
  let broken = false;
  try {
    zip.pieces(entry.path, (piece, last) => {
      reader.write(piece);
      if (last) reader.end();
    });
  } catch (error) {
    // What was read of a sheet that breaks off is still worth showing.
    if (!(error instanceof ReadRefusal) || error.code !== 'damaged' || !writer.count) throw error;
    broken = true;
  }
  tell();
  writer.flush();
  book.cells += writer.count;
  for (const r of byType(relations, 'table')) {
    const table = tableOf(book, partOf(zip, r.target));
    if (table) foot.tables.push(table);
  }
  for (const r of byType(relations, 'drawing')) {
    const { charts, pictures } = drawingOf(book, r.target);
    foot.charts.push(...charts);
    if (pictures.length) foot.pictures = [...(foot.pictures ?? []), ...pictures];
  }
  foot.comments = commentsOf(book, relations, people);
  if (byType(relations, 'oleObject').length || byType(relations, 'package').length) book.left.add('embedded files');
  foot.rules = rules.sort((a, b) => a.order - b.order).map((r) => r.rule);
  if (broken) foot.broken = true;
  const cutRows = seenRow - Math.max(kept, 0);
  foot.rows = full || most < seenRow ? kept : seenRow;
  foot.columns = lastColumn;
  if (cutRows > 0 && foot.rows < seenRow) foot.cut = { rows: cutRows };
  // Words put across several cells reach further than the cell they stand in.
  for (const m of foot.merges) if (m.row < foot.rows && m.column < foot.columns && m.columns < 200 && m.rows < 2000 && !foot.cut) [foot.rows, foot.columns] = [Math.max(foot.rows, m.row + m.rows), Math.max(foot.columns, m.column + m.columns)];
  on({ what: 'foot', sheet: index, foot });
};

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export interface StreamOptions {
  /** Rows of each sheet to read; all when left out. */
  rows?: number;
  /** Stop after this many sheets. */
  sheets?: number;
  progress?: (done: number) => void;
}

/** Hands over a workbook part by part; what could not be shown comes back at the end, in words. */
export const streamXlsx = (bytes: Uint8Array, caps: ReadCaps, on: OnSheetPart, options: StreamOptions = {}): { left: string[] } => {
  const zip = openZip(bytes, caps);
  const main = childrenOf(partOf(zip, '_rels/.rels') ?? undefined, 'Relationship').find((r) => /\/officeDocument$/.test(r.attrs.Type ?? ''))?.attrs.Target;
  const workbook = main ? partFrom('', main) : 'xl/workbook.xml';
  if (/\.bin$/.test(workbook)) throw new ReadRefusal('unsupported', 'This is an Excel binary workbook. Save it as .xlsx in Excel, then open it here.');
  const root = partOf(zip, workbook);
  if (!root || root.name !== 'workbook') throw new ReadRefusal('damaged');
  const relations = relationsOf(zip, workbook, caps);
  const one = (type: string): string => byType(relations, type)[0]?.target ?? '';
  const stylesRoot = partOf(zip, one('styles'));
  const colour = colourReader(partOf(zip, one('theme')), stylesRoot);
  const styles = readStyles(stylesRoot, colour);
  const date1904 = /^(?:1|true)$/.test(childOf(root, 'workbookPr')?.attrs.date1904 ?? '');

  const book: Book = {
    zip,
    caps,
    colour,
    accents: (n) => colour({ name: '', full: '', attrs: { theme: String(3 + n) }, children: [] }),
    isDate: Uint8Array.from(styles.formats, (f) => (numberFormat(f).isDate && !numberFormat(f).isLength ? 1 : 0)),
    painted: Uint8Array.from(styles.looks, (l) => (l.fill || l.line ? 1 : 0)),
    date1904,
    cells: 0,
    sheets: [],
    left: new Set(),
    pictures: 0,
    undrawn: 0
  };
  const nodes = childrenOf(childOf(root, 'sheets'), 'sheet');
  if (nodes.length > caps.sheets) book.left.add(count(nodes.length - caps.sheets, 'sheet', 'sheets'));
  // Where each sheet of the file ended up here: names and the open sheet count all of them.
  const placed = new Map<number, number>();
  nodes.slice(0, caps.sheets).forEach((n, i) => {
    const target = relations.get(n.attrs.id ?? '');
    if (!target || target.outside || !/^(?:worksheet|chartsheet)$/.test(target.type) || !zip.has(target.target)) {
      if (target && !/^(?:worksheet|chartsheet)$/.test(target.type)) book.left.add('a sheet of macros or a form');
      return;
    }
    placed.set(i, book.sheets.length);
    book.sheets.push({ name: n.attrs.name ?? `Sheet ${i + 1}`, path: target.target, hidden: Boolean(n.attrs.state && n.attrs.state !== 'visible'), chartOnly: target.type === 'chartsheet' });
  });
  if (!book.sheets.length) throw new ReadRefusal('empty');
  const views = childOf(childOf(root, 'bookViews'), 'workbookView');
  let active = placed.get(Number(views?.attrs.activeTab) || 0) ?? 0;
  if (book.sheets[active].hidden) active = Math.max(0, book.sheets.findIndex((s) => !s.hidden));

  const names: BookHead['names'] = [];
  for (const n of childrenOf(childOf(root, 'definedNames'), 'definedName')) {
    if (names.length >= 500 || n.attrs.hidden === '1' || /^_xlnm/i.test(n.attrs.name ?? '')) continue;
    const [ref, more] = refsOf(textOf(n));
    const sheet = ref && !more ? book.sheets.findIndex((s) => s.name === ref.sheet) : -1;
    if (ref && sheet >= 0) names.push({ name: n.attrs.name ?? '', sheet, area: ref.area });
  }
  if (byType(relations, 'vbaProject').length) book.left.add('macros');
  on({
    what: 'book',
    book: {
      sheets: book.sheets.map((s) => ({ name: s.name, ...(s.hidden ? { hidden: true as const } : {}) })),
      active,
      ...(date1904 ? { date1904: true as const } : {}),
      looks: styles.looks,
      formats: styles.formats,
      ruleLooks: styles.ruleLooks,
      names,
      left: [...book.left]
    }
  });
  streamWords(book, one('sharedStrings'), on);
  const people = new Map<string, string>();
  for (const p of byType(relations, 'person')) for (const n of childrenOf(partOf(zip, p.target) ?? undefined, 'person')) people.set(n.attrs.id ?? '', n.attrs.displayName ?? '');

  const order = [active, ...book.sheets.map((_, i) => i).filter((i) => i !== active)].slice(0, options.sheets);
  order.forEach((i, n) => {
    // One very large sheet does not keep the others from being seen.
    const room = Math.max(caps.cells - book.cells, Math.ceil(caps.cells / 50));
    streamSheet(book, i, people, on, room, options.rows ?? Infinity);
    options.progress?.((n + 1) / order.length);
  });
  const left = [...book.left];
  if (book.pictures) left.push(count(book.pictures, 'picture', 'pictures'));
  if (book.undrawn) left.push(count(book.undrawn, 'chart of a kind that cannot be drawn here', 'charts of a kind that cannot be drawn here'));
  return { left };
};

/** The whole workbook as the contract writes it. */
export const readXlsx = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): Workbook => {
  const cells = new BookCells();
  const { left } = streamXlsx(bytes, caps, (part) => cells.take(part));
  return { ...toWorkbook(cells, chartsOn), left };
};
