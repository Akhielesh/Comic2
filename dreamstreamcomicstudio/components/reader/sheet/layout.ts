// One sheet as it is drawn: where every row and column stands, which of them are held in place, and in which order the
// rows go. Worked out again when more rows arrive, when a width or the size changes, and when it is sorted or filtered.
//
// Two ways to count rows: `row` is the file's own (row 0 is "1"), `line` is where it is drawn. They are the same until the
// rows are sorted or filtered. Places, highlights and copies always speak of the file's rows.
import { inArea, MOST_COLUMNS, type Area, type SheetCells, type SheetPicture, type SheetTable } from '../../../packages/platform-read/src/cells';
import type { SheetChart } from '../../../packages/platform-read/src/contract';
import { chartsOn } from '../../../packages/platform-read/src/sheetCharts';
import { RulePainter } from '../../../packages/platform-read/src/sheetRules';
import { shapeOf, type SheetShape } from '../../../packages/platform-read/src/sheetShape';
import { Axis } from './axis';
import type { Measure } from './measure';
import { Merges } from './merges';
import { bodyOf, isPlain, orderRows, PLAIN_ORDER, type Ordering } from './order';
import { Sizes } from './sizes';

/** What a person did to a sheet. It is kept while the file is open and never written into it. */
export interface SheetChoices {
  widths: ReadonlyMap<number, number>;
  order: Ordering;
  /** Columns held at the start; null for the file's own choice. */
  held: number | null;
  /** Rows and columns the file hides are shown. */
  revealed: boolean;
}
export const NO_CHOICES: SheetChoices = { widths: new Map(), order: PLAIN_ORDER, held: null, revealed: false };

export interface View {
  zoom: number;
  width: number;
  height: number;
  /** Rows are drawn high enough for a finger. */
  touch: boolean;
}

/** A row that names the columns of the rows under it, up to `last`. */
export interface Heading {
  line: number;
  lastLine: number;
  from: number;
  to: number;
}

export interface Layout {
  sheet: SheetCells;
  csv: boolean;
  zoom: number;
  shape: SheetShape;
  rows: Axis;
  columns: Axis;
  /** Column widths at 100 %. */
  widths: readonly number[];
  ordered: boolean;
  row(line: number): number;
  /** Where a row of the file is drawn; -1 when a filter leaves it out. */
  line(row: number): number;
  /** Rows and columns that stay in place. */
  pinned: { rows: number; columns: number };
  headings: readonly Heading[];
  merges: Merges;
  tables: readonly SheetTable[];
  charts: readonly SheetChart[];
  pictures: readonly SheetPicture[];
  rules: RulePainter;
  /** Rows of data that are drawn, and all there are, when a filter is on. */
  kept: { shown: number; all: number } | null;
  hidden: { rows: number; columns: number };
}

export const rowHeight = (sheet: SheetCells, csv: boolean, touch: boolean): number => (csv ? (touch ? 36 : 28) : Math.max(sheet.head.height ?? 22, touch ? 30 : 20));

const PHONE = 560;

export class SheetPage {
  private readonly sizes: Sizes;
  private rulesOf: { foot: unknown; rules: RulePainter } | null = null;
  private chartsOf: { foot: unknown; charts: SheetChart[] } | null = null;
  private orderOf: { key: Ordering; parts: number; foot: unknown; order: Int32Array | null; body: Area } | null = null;

  constructor(
    readonly sheet: SheetCells,
    readonly csv: boolean,
    measure: Measure
  ) {
    this.sizes = new Sizes(sheet, measure);
  }

  shape(): SheetShape {
    return shapeOf(this.sheet, { csv: this.csv });
  }

  fit(column: number, rows: Iterable<number>): number {
    return this.sizes.fit(column, rows);
  }

  /** How wide all columns are at 100 %. */
  wide(choices: SheetChoices): number {
    return this.sizes.widths(this.shape(), this.sheet.columns, choices.widths, choices.revealed).reduce((a, b) => a + b, 0);
  }

  layout(choices: SheetChoices, view: View): Layout {
    const { sheet, csv } = this;
    const { foot, head } = sheet;
    const shape = this.shape();
    const plain = isPlain(choices.order);

    if (this.rulesOf?.foot !== foot) this.rulesOf = { foot, rules: new RulePainter(sheet) };
    if (this.chartsOf?.foot !== foot) this.chartsOf = { foot, charts: foot ? chartsOn(sheet) : [] };
    const charts = plain ? this.chartsOf.charts : [];

    // A chart may stand under or beside the last cell.
    const pictures = plain ? (foot?.pictures ?? []) : [];
    const reach = [
      ...charts.map((c) => ({ row: (c.to?.row ?? c.at.row + 15) + 2, column: (c.to?.column ?? c.at.column + 7) + 2 })),
      ...pictures.map((p) => ({ row: (p.to?.row ?? p.at.row + Math.ceil(((p.at.y ?? 0) + (p.height ?? 0)) / 18)) + 2, column: (p.to?.column ?? p.at.column + Math.ceil(((p.at.x ?? 0) + (p.width ?? 0)) / 60)) + 2 }))
    ];
    const rowCount = Math.max(sheet.rows, ...reach.map((r) => r.row));
    const columnCount = Math.min(MOST_COLUMNS, Math.max(sheet.columns, ...reach.map((r) => r.column)));

    const widths = this.sizes.widths(shape, columnCount, choices.widths, choices.revealed);
    const small = view.width < PHONE;
    const total = widths.reduce((a, b) => a + b, 0) * view.zoom;

    // What is held: as the file says or the person asks. On a phone a wide table keeps the column that names its rows.
    let columns = choices.held ?? Math.min(head.frozen.columns, columnCount);
    if (choices.held === null && !columns && small && total > view.width && sheet.columns > 2) columns = widths.findIndex((w) => w > 0) + 1;
    if (small && columns) {
      const wanted = widths.slice(0, columns).reduce((a, b) => a + b, 0) * view.zoom;
      if (wanted > view.width * 0.5) {
        // Only the first one, and no wider than leaves room to read beside it.
        const first = widths.findIndex((w) => w > 0);
        if (choices.held === null) columns = first + 1;
        const most = Math.floor((view.width * 0.4) / view.zoom);
        if (!choices.widths.has(first)) widths[first] = Math.min(widths[first], most);
      }
    }
    while (columns > 0 && widths.slice(0, columns).reduce((a, b) => a + b, 0) * view.zoom > view.width * 0.7) columns -= 1;

    const usual = rowHeight(sheet, csv, view.touch);
    const tall = this.sizes.heights(widths, usual);
    const heightOf = (row: number): number => {
      if (sheet.hiddenRows.has(row) && !choices.revealed) return 0;
      const own = sheet.heights.get(row) ?? tall.get(row) ?? usual;
      return Math.max(1, Math.round((view.touch && own > 15 ? Math.max(own, usual) : own) * view.zoom));
    };

    let order: Int32Array | null = null;
    let body = shape.body;
    if (!plain) {
      const was = this.orderOf;
      if (was && was.key === choices.order && was.parts === sheet.parts.length && was.foot === foot) ({ order, body } = was);
      else {
        const column = choices.order.sort?.column ?? choices.order.filters.keys().next().value ?? 0;
        body = bodyOf(sheet, shape, column);
        order = orderRows(sheet, body, choices.order);
        this.orderOf = { key: choices.order, parts: sheet.parts.length, foot, order, body };
      }
    }
    const rows = order ? new Axis(order.length, (line) => heightOf(order[line])) : new Axis(rowCount, heightOf);
    let lines: Int32Array | null = null;
    const line = (row: number): number => {
      if (!order) return row;
      if (!lines) {
        lines = new Int32Array(Math.max(sheet.rows, 1)).fill(-1);
        order.forEach((r, i) => void (lines![r] = i));
      }
      return lines[row] ?? -1;
    };

    // The rows the file freezes, unless they would leave too little of a small window.
    let held = Math.min(csv && shape.head === 0 ? Math.max(1, head.frozen.rows) : head.frozen.rows, rows.count);
    const most = view.height * 0.45;
    if (rows.start(held) > most) held = shape.head !== null && shape.head < held && rows.start(shape.head + 1) <= most ? shape.head + 1 : 0;

    const headings: Heading[] = [];
    const named = (row: number, last: number, from: number, to: number): void => {
      const [first, end] = [line(row), order ? Math.max(...[last, last - 1].map(line), line(row)) : last];
      if (first >= held) headings.push({ line: first, lastLine: order ? Math.max(end, rows.count - 1 - (sheet.rows - 1 - last)) : end, from, to });
    };
    for (const t of foot?.tables ?? []) if (t.head && t.area.rows > 2) named(t.area.row, Math.min(sheet.rows, t.area.row + t.area.rows) - 1, t.area.column, t.area.column + t.area.columns - 1);
    const { head: names } = shape;
    if (names !== null && !headings.some((h) => h.line === line(names)) && shape.body.rows > 1) named(names, (shape.total ?? shape.body.row + shape.body.rows - 1), shape.body.column, shape.body.column + shape.body.columns - 1);

    const scaled = widths.map((w) => (w ? Math.max(1, Math.round(w * view.zoom)) : 0));
    return {
      sheet,
      csv,
      zoom: view.zoom,
      shape,
      rows,
      columns: new Axis(columnCount, (c) => scaled[c]),
      widths,
      ordered: order !== null,
      row: order ? (l) => order[l] ?? -1 : (l) => l,
      line,
      pinned: { rows: held, columns },
      headings: headings.sort((a, b) => a.line - b.line),
      merges: new Merges(foot?.merges ?? [], order !== null),
      tables: foot?.tables ?? [],
      charts,
      pictures,
      rules: this.rulesOf.rules,
      kept: order && choices.order.filters.size ? { shown: order.length - (sheet.rows - Math.min(body.rows, sheet.rows)), all: body.rows } : null,
      hidden: { rows: sheet.hiddenRows.size, columns: head.hiddenColumns.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, sheet.columns - 1) - a + 1), 0) }
    };
  }
}

/** The table a cell belongs to. */
export const tableAt = (tables: readonly SheetTable[], row: number, column: number): SheetTable | undefined => tables.find((t) => inArea(t.area, row, column));
