// A file of tables as words, for the assistant and for search. First what each sheet holds: its size, its columns with
// their kind and their figures over every row, its formulas and notes. Then the rows, each with its number and each block
// under the names of its columns, so that one passage taken out of the middle still says what it is and where it stands.
// A file too long to give whole keeps its first and last rows; the ones between are named, never silently missing.
import type { ReadCaps } from './caps.js';
import { areaName, cellName, columnLetters, KIND, MOST_COLUMNS, type Area, type BookCells, type SheetCells } from './cells.js';
import type { ReadSection, ReadText } from './contract.js';
import { DELIMITERS } from './csv.js';
import { ENCODINGS } from './decode.js';
import { chartsOn } from './sheetCharts.js';
import { averageDigits, columnFacts, dayWords, shapeOf, writtenLike, type ColumnFacts, type SheetShape } from './sheetShape.js';
import { numberFormat, plainNumber } from './numberFormat.js';

/** Rows under one label, and characters under one set of headings: a passage of the search is about that long. */
const BLOCK_ROWS = 40;
const PASSAGE = 860;
/** What all rows together may take. The figures of a longer sheet are still over every row. */
const MOST_CHARACTERS = 4_000_000;
const KEPT_AT_END = 20;

const count = (n: number): string => n.toLocaleString('en-US');
const many = (n: number, one: string, more = `${one}s`): string => `${count(n)} ${n === 1 ? one : more}`;
/** One line, with nothing in it that would part a table. */
const oneLine = (words: string, most = 400): string => {
  const line = words.replace(/[\t\n\r]+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most)}…` : line;
};
const sheetPlace = (name: string, range: string): string => `x:${encodeURIComponent(name.replace(/\p{Surrogate}/gu, '')).replace(/[!:]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}!${range}`;

const cellWords = (sheet: SheetCells, row: number, column: number, most?: number): string => {
  const spot = sheet.spot(row, column);
  if (!spot) return '';
  const kind = spot.part.kinds[spot.i];
  if (kind === KIND.empty) {
    const formula = sheet.formula(spot, row, column);
    return formula ? `=${oneLine(formula, most)}` : '';
  }
  // A day is written so that it can only be read one way, unless the file itself holds it as words.
  if (kind === KIND.date && sheet.ownWords(spot) === null) return dayWords(sheet, spot.part.numbers[spot.i], sheet.formatOf(spot).code);
  const words = oneLine(sheet.shown(spot), most) || (kind === KIND.number ? plainNumber(spot.part.numbers[spot.i]) : '');
  const link = sheet.linkAt(row, column)?.link;
  return link && link !== words ? `${words} (${link})` : words;
};

/** What has to be known of a file of plain words to trust its figures. */
const howRead = (sheet: SheetCells): string[] => {
  const { read } = sheet.book.head;
  if (!read) return [];
  const out: string[] = [];
  if (read.guessed) out.push(`The file does not say which letters it is written with. They were taken for "${ENCODINGS.find((e) => e.encoding === read.encoding)?.label ?? read.encoding}", a guess: where words look wrong, say so.`);
  if (read.unsure) out.push(`The columns were parted at each ${DELIMITERS.find((d) => d.delimiter === read.delimiter)?.label.toLowerCase()}, a guess: another sign would fit nearly as well.`);
  if (read.decimal === ',') out.push('The comma is the decimal sign in this file: 1.234,5 is one thousand two hundred thirty-four and a half.');
  const open = (read.open ?? []).filter((c) => c < sheet.columns);
  if (open.length) out.push(`Nothing in the file tells whether the comma or the point parts the thousands in ${open.length === 1 ? 'column' : 'columns'} ${open.slice(0, 20).map(columnLetters).join(', ')}, so those numbers are left as words, without a sum. Ask which it is before you calculate with them.`);
  return out;
};

const columnLine = (sheet: SheetCells, f: ColumnFacts): string => {
  const name = `${columnLetters(f.column)}${f.name ? ` "${oneLine(f.name, 100)}"` : ''}`;
  const more: string[] = [];
  const amount = (n: number, digits = f.digits): string => writtenLike(n, f.format, digits);
  const { isLength, isTime } = numberFormat(f.format);
  if (f.kind === 'numbers') {
    more.push(`${isLength ? 'lengths of time' : 'numbers'} from ${amount(f.min)} to ${amount(f.max)}`, `sum ${amount(f.sum)}`, `average ${amount(f.sum / f.numbers, averageDigits(f.digits))}`);
    const others = f.filled - f.errors - f.numbers;
    if (others) more.push(`${many(others, 'cell')} with words ${others === 1 ? 'is' : 'are'} not in the sum`);
  } else if (f.kind === 'days') more.push(`${isTime && f.max < 1 ? 'times' : 'days'} from ${dayWords(sheet, f.min, f.format)} to ${dayWords(sheet, f.max, f.format)}`, ...(isTime && f.max < 1 ? [`added up ${writtenLike(f.sum, '[h]:mm', 0)} if they are lengths of time`] : []));
  else if (f.kind === 'yes-no') more.push(`${count(f.yes)} true, ${count(f.filled - f.errors - f.yes)} false`);
  else if (f.kind === 'empty' && !f.unworked) return `${name}: empty`;
  else if (f.kind === 'empty') more.push(`${many(f.unworked, 'formula')} without a result in the file`);
  else {
    const values = f.values ? [...f.values].sort((a, b) => b[1] - a[1]) : null;
    const words = f.kind === 'mixed' ? 'words and numbers' : 'words';
    if (!values) more.push(`${words}, more than 5,000 different`);
    else if (values.length && values[0][1] === 1) more.push(`${words}, all different`);
    else if (values.length <= 12) more.push(`${words}: ${values.map(([v, n]) => `${oneLine(v, 60)} (${count(n)})`).join(', ')}`);
    else more.push(`${words}, ${count(values.length)} different, most often ${values.slice(0, 3).map(([v, n]) => `${oneLine(v, 60)} (${count(n)})`).join(', ')}`);
    if (f.numbers) more.push(`${many(f.numbers, 'number')} with the sum ${amount(f.sum)}`);
  }
  if (f.unworked && f.kind !== 'empty') more.push(`${many(f.unworked, 'formula')} without a result in the file`);
  if (f.empty) more.push(`${count(f.empty)} empty`);
  if (f.errors) more.push(many(f.errors, 'error'));
  return `${name}: ${more.join(', ')}`;
};

/** A formula with its cells said as steps from its own place: the same for every row it was filled down. */
const steps = (formula: string, row: number, column: number): string =>
  formula.replace(/"(?:[^"]|"")*"|(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(])/g, (all: string, heldColumn: string | undefined, letters: string | undefined, heldRow: string | undefined, digits: string | undefined) => {
    if (letters === undefined || digits === undefined) return all;
    const c = [...letters.toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
    return `R${heldRow ? digits : `[${Number(digits) - 1 - row}]`}C${heldColumn ? c : `[${c - column}]`}`;
  });

const formulasOf = (sheet: SheetCells): string[] => {
  const groups = new Map<string, { row: number; column: number; lastRow: number; lastColumn: number; cells: number; formula: string }>();
  let seen = 0;
  for (const part of sheet.parts) {
    if (!part.computed) continue;
    for (let r = 0; r < part.rows; r += 1)
      for (let i = part.at[r]; i < part.at[r + 1]; i += 1) {
        if (!part.computed[i]) continue;
        if ((seen += 1) > 100_000) break;
        const [row, column] = [part.from + r, part.columns[i]];
        // Cells of a shared formula are known to be the same without looking.
        const shared = part.computed[i] < 0 ? `s${part.from}/${part.computed[i]}` : '';
        const formula = shared && groups.has(shared) ? '' : (sheet.formula({ part, i }, row, column) ?? '');
        const key = shared || steps(formula, row, column);
        const g = groups.get(key);
        if (!g) {
          if (groups.size < 2000) groups.set(key, { row, column, lastRow: row, lastColumn: column, cells: 1, formula });
        } else {
          g.lastRow = Math.max(g.lastRow, row);
          g.column = Math.min(g.column, column);
          g.lastColumn = Math.max(g.lastColumn, column);
          g.cells += 1;
        }
      }
  }
  const all = [...groups.values()];
  const out = all.slice(0, 40).map((g) => {
    const area = { row: g.row, column: g.column, rows: g.lastRow - g.row + 1, columns: g.lastColumn - g.column + 1 };
    const filled = g.cells === area.rows * area.columns;
    return `${areaName(area)}${filled ? '' : ` (${many(g.cells, 'cell')})`} =${oneLine(g.formula, 200)}`;
  });
  if (all.length > 40) out.push(`and ${count(all.length - 40)} more`);
  return out;
};

/** Numbers beside each other as one span. */
const spans = (sorted: readonly [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
};

/** The filled cells that are crossed out, those beside each other as one place. */
const crossedOut = (sheet: SheetCells): string[] => {
  const struck = sheet.book.head.looks.map((l) => Boolean(l.strike));
  if (!struck.some(Boolean)) return [];
  const out: string[] = [];
  for (const part of sheet.parts)
    for (let r = 0; r < part.rows; r += 1) {
      const own: [number, number][] = [];
      for (let i = part.at[r]; i < part.at[r + 1]; i += 1) if (struck[part.looks[i]] && part.kinds[i] !== KIND.empty) own.push([part.columns[i], part.columns[i]]);
      for (const [from, to] of spans(own)) out.push(areaName({ row: part.from + r, column: from, rows: 1, columns: to - from + 1 }));
    }
  return out;
};

const about = (sheet: SheetCells, shape: SheetShape, csv: boolean): string => {
  const { rows, columns, foot } = sheet;
  const hidden = sheet.book.head.sheets[sheet.index]?.hidden;
  const what = csv ? 'This table' : `Sheet "${sheet.name}"${hidden ? ' (hidden in the file)' : ''}`;
  if (!rows || !columns) return `${what} ${foot?.charts.length ? 'holds only a chart' : foot?.pictures?.length ? 'holds only pictures' : 'is empty'}.${chartLines(sheet)}`;
  const lines = [`${what} has ${many(rows + (foot?.cut?.rows ?? 0), 'row')} and ${many(columns + (foot?.cut?.columns ?? 0), 'column')}, ${cellName(0, 0)} to ${cellName(rows - 1, columns - 1)}.${shape.head === null ? '' : ` Row ${shape.head + 1} names the columns.`}${shape.total === null ? '' : ` Row ${shape.total + 1} holds the totals.`}`];
  if (foot?.cut?.rows) lines[0] += ` Only the first ${count(rows)} rows were read: the figures are for those.`;
  if (foot?.broken) lines[0] += ' The file breaks off, so the end of it may be missing.';
  const rowsHidden = spans([...sheet.hiddenRows].filter((r) => r < rows).sort((a, b) => a - b).map((r): [number, number] => [r, r]));
  if (rowsHidden.length) lines[0] += ` Hidden in the file, and counted in the figures here: ${rowsHidden.length === 1 && rowsHidden[0][0] === rowsHidden[0][1] ? 'row' : 'rows'} ${rowsHidden.slice(0, 20).map(([a, b]) => (a === b ? count(a + 1) : `${count(a + 1)} to ${count(b + 1)}`)).join(', ')}${rowsHidden.length > 20 ? ` and ${many(rowsHidden.length - 20, 'more place')}` : ''}.`;
  const columnsHidden = spans(sheet.head.hiddenColumns.filter(([from]) => from < columns).map(([from, to]): [number, number] => [from, Math.min(to, columns - 1)]));
  if (columnsHidden.length) lines[0] += ` Hidden in the file: ${columnsHidden.length === 1 && columnsHidden[0][0] === columnsHidden[0][1] ? 'column' : 'columns'} ${columnsHidden.slice(0, 20).map(([a, b]) => (a === b ? columnLetters(a) : `${columnLetters(a)} to ${columnLetters(b)}`)).join(', ')}.`;
  const crossed = crossedOut(sheet);
  if (crossed.length) lines[0] += ` Crossed out in the file, and counted in the figures here: ${crossed.slice(0, 20).join(', ')}${crossed.length > 20 ? ` and ${many(crossed.length - 20, 'more place')}` : ''}.`;
  if (csv) lines.push(...howRead(sheet));
  const facts = columnFacts(sheet, shape.body, shape.head).filter((f) => f.filled || f.name);
  if (shape.body.rows > 1 && facts.length) lines.push(`Columns${shape.head === null ? '' : `, over rows ${count(shape.body.row + 1)} to ${count(shape.body.row + shape.body.rows)}`}:\n${facts.slice(0, 200).map((f) => `- ${columnLine(sheet, f)}`).join('\n')}${facts.length > 200 ? `\n- and ${count(facts.length - 200)} more` : ''}`);
  if (shape.total !== null) lines.push(`Totals in row ${count(shape.total + 1)}:\n${rowCells(sheet, shape.total, 0, Math.min(columns, 200)).filter(([, w]) => w).map(([c, w]) => `${cellName(shape.total ?? 0, c)} ${w}`).join('; ')}`);
  // Only the first of joined cells holds what they all show.
  const joined = (foot?.merges ?? []).flatMap((m) => {
    const words = oneLine(cellWords(sheet, m.row, m.column), 60);
    return words ? [`${areaName(m)} "${words}"`] : [];
  });
  if (joined.length) lines.push(`Joined cells, each with one value for all of them:\n${joined.slice(0, 40).map((j) => `- ${j}`).join('\n')}${joined.length > 40 ? `\n- and ${count(joined.length - 40)} more` : ''}`);
  const formulas = formulasOf(sheet);
  if (formulas.length) lines.push(`Formulas:\n${formulas.map((f) => `- ${f}`).join('\n')}`);
  if (foot?.comments.length) lines.push(`Notes on cells:\n${foot.comments.slice(0, 60).map((c) => `- ${cellName(c.row, c.column)}: ${oneLine(c.text)}`).join('\n')}`);
  return paragraphs(lines).join('\n\n') + chartLines(sheet);
};
const chartLines = (sheet: SheetCells): string => {
  const charts = chartsOn(sheet).slice(0, 20);
  const pictures = sheet.foot?.pictures ?? [];
  const more = pictures.length ? `\n\n${pictures.slice(0, 20).map((p) => `Picture at ${cellName(p.at.row, p.at.column)}${p.alt ? `: ${oneLine(p.alt, 200)}` : ''}.`).join('\n')}${pictures.length > 20 ? `\nAnd ${count(pictures.length - 20)} more pictures.` : ''}` : '';
  if (!charts.length) return more;
  return `${more}\n\n${charts.map((c) => `Chart at ${cellName(c.at.row, c.at.column)}${c.title ? `, "${oneLine(c.title, 200)}"` : ''} (${c.as === 'column' ? 'columns' : c.as === 'bar' ? 'bars' : c.as})${c.series.length > 1 ? `: ${c.series.slice(0, 12).map((s) => oneLine(s.name, 60)).join(', ')}` : ''}.`).join('\n')}`;
};
/** Long lists cut into passages, each still under its heading. */
const paragraphs = (parts: readonly string[]): string[] =>
  parts.flatMap((part) => {
    if (part.length <= PASSAGE) return [part];
    const [first, ...lines] = part.split('\n');
    const out: string[] = [];
    let now = first;
    for (const line of lines) {
      if (now.length + line.length > PASSAGE && now !== first) {
        out.push(now);
        now = first;
      }
      now += `\n${line}`;
    }
    return [...out, now];
  });

const rowCells = (sheet: SheetCells, row: number, from: number, to: number): [column: number, words: string][] => {
  const out: [number, string][] = [];
  sheet.eachIn(row, (_, column) => {
    if (column >= from && column < to) out.push([column, cellWords(sheet, row, column)]);
  });
  return out;
};

/** The rows of a sheet as blocks, and which of them there was no room for. */
const rowSections = (sheet: SheetCells, shape: SheetShape, csv: boolean, room: number, add: (label: string, at: string, text: string) => void, first = 0): number => {
  const { rows } = sheet;
  const columns = Math.min(sheet.columns, MOST_COLUMNS);
  if (!rows || !columns) return 0;
  const names = Array.from({ length: columns }, (_, c) => {
    const spot = shape.head === null ? null : sheet.spot(shape.head, c);
    return spot ? oneLine(sheet.shown(spot), 80) : '';
  });
  const head = `Row\t${names.map((n, c) => n || columnLetters(c)).join('\t')}`;
  // Many columns: each value beside its own name, because one line of names would be longer than a passage.
  const wide = head.length > PASSAGE / 2;
  const start = shape.head === null ? 0 : shape.head + 1;

  const lineOf = (row: number): string | null => {
    const cells = rowCells(sheet, row, 0, columns);
    if (!cells.some(([, w]) => w)) return null;
    if (wide) {
      const [first, ...others] = cells.filter(([, w]) => w);
      const lead = `Row ${row + 1}, ${first[1]}`;
      const out: string[] = [];
      let now = lead;
      for (const [c, w] of others) {
        const piece = `; ${names[c] || columnLetters(c)}: ${w}`;
        if (now.length + piece.length > PASSAGE && now !== lead) {
          out.push(now);
          now = lead;
        }
        now += piece;
      }
      return [...out, now].join('\n\n');
    }
    let line = String(row + 1);
    let at = -1;
    for (const [c, w] of cells) {
      if (!w) continue;
      line += '\t'.repeat(c - at) + w;
      at = c;
    }
    return line;
  };
  const block = (from: number, to: number): string => {
    const parts: string[] = [];
    let now = '';
    for (let r = from; r < to; r += 1) {
      const line = lineOf(r);
      if (line === null) continue;
      if (now && now.length + line.length > PASSAGE) {
        parts.push(now);
        now = '';
      }
      now += now ? `${wide ? '\n\n' : '\n'}${line}` : wide ? line : `${head}\n${line}`;
    }
    if (now) parts.push(now);
    return parts.join('\n\n');
  };
  const label = (from: number, to: number): string => {
    const words = to - from === 1 ? `ow ${count(to)}` : `ows ${count(from + 1)} to ${count(to)}`;
    return csv ? `R${words}` : `${sheet.name}, r${words}`;
  };
  const at = (from: number, to: number): string => sheetPlace(sheet.name, areaName({ row: from, column: 0, rows: to - from, columns }));

  // Titles and notes above the heading.
  if (start > 1 && !first) {
    const above = Array.from({ length: start - 1 }, (_, r) => rowCells(sheet, r, 0, columns).filter(([, w]) => w).map(([c, w]) => `${cellName(r, c)} ${w}`).join('; ')).filter(Boolean).join('\n');
    if (above) add(label(0, start), at(0, start), above);
  }
  let used = 0;
  let left = 0;
  const tail = Math.max(start, rows - KEPT_AT_END);
  let from = Math.max(start, first);
  while (from < rows) {
    const to = Math.min(rows, from + BLOCK_ROWS);
    if (used > room && from < tail) {
      left = tail - from;
      add(`${label(from, tail)} (left out)`, at(from, tail), `Rows ${count(from + 1)} to ${count(tail)} are left out here, because the table is long. The figures at the start count every row.`);
      from = tail;
      used = 0;
      continue;
    }
    const text = block(from, to);
    if (text) {
      add(label(from, to), at(from, to), text);
      used += text.length;
    }
    from = to;
  }
  return left;
};

export interface SheetTextOptions {
  csv?: boolean;
  /** What the file has and the reader does not show. */
  left?: readonly string[];
}

export const tablesText = (book: BookCells, caps: Pick<ReadCaps, 'textCharacters'>, { csv = false, left = [] }: SheetTextOptions = {}): ReadText => {
  const sections: ReadSection[] = [];
  const add = (label: string, at: string, text: string): void => {
    sections.push({ index: sections.length, label, at, text });
  };
  // Hidden sheets come last: they are part of the file, and nobody sees them at first.
  const sheets = [...book.sheets].sort((a, b) => Number(Boolean(book.head.sheets[a.index].hidden)) - Number(Boolean(book.head.sheets[b.index].hidden)) || a.index - b.index);
  const shapes = new Map(sheets.map((s) => [s, shapeOf(s, { csv })]));
  for (const s of sheets) {
    const words = about(s, shapes.get(s)!, csv);
    add(csv ? 'What the table holds' : `${s.name}, what it holds`, sheetPlace(s.name, 'A1'), left.length && s === sheets[0] ? `${words}\n\nNot read from this file: ${left.join(', ')}.` : words);
  }
  const cells = Math.max(1, sheets.reduce((n, s) => n + s.cells, 0));
  const all = Math.min(caps.textCharacters, MOST_CHARACTERS);
  for (const s of sheets) rowSections(s, shapes.get(s)!, csv, Math.max(all / Math.max(20, sheets.length), (all * s.cells) / cells), add);
  return {
    sections,
    total: sections.length,
    outline: csv ? [] : sheets.map((s) => ({ title: s.name, at: sheetPlace(s.name, 'A1'), depth: 0 })),
    ...(csv ? { rowCount: sheets.reduce((n, s) => n + s.rows + (s.foot?.cut?.rows ?? 0), 0) } : {})
  };
};

/** One sheet for a question about what is in view: what it holds, over all its rows, then its rows from one on. */
export const sheetWords = (sheet: SheetCells, { csv = false, from = 0, most = 40_000 }: { csv?: boolean; from?: number; most?: number } = {}): string => {
  const shape = shapeOf(sheet, { csv });
  const parts = [about(sheet, shape, csv)];
  rowSections(sheet, shape, csv, most, (label, _at, text) => void parts.push(`${label}:\n${text}`), from);
  let out = '';
  for (const part of parts) {
    if (out && out.length + part.length > most) break;
    out += `${out ? '\n\n' : ''}${part}`;
  }
  return out;
};

/** What names the rows some cells stand in: the first words left of them. One row is given whole. */
const rowNames = (sheet: SheetCells, area: Area, shape: SheetShape, only?: ReadonlySet<number>): string => {
  const rows = only ? [...only] : Array.from({ length: Math.min(area.rows, 61) }, (_, i) => area.row + i);
  if (rows.length === 1) {
    if (shape.head !== null && rows[0] <= shape.head) return '';
    const beside = rowCells(sheet, rows[0], 0, 60).filter(([c, words]) => words && (c < area.column || c >= area.column + area.columns));
    return beside.length ? `Beside it in row ${count(rows[0] + 1)}: ${beside.slice(0, 40).map(([c, words]) => `${shape.head === null ? columnLetters(c) : oneLine(sheet.cell(shape.head, c)?.shown ?? '', 60) || columnLetters(c)}: ${oneLine(words, 200)}`).join('; ')}` : '';
  }
  if (rows.length > 60) return '';
  const names = rows.flatMap((row) => {
    if (shape.head !== null && row <= shape.head) return [];
    const words = rowCells(sheet, row, 0, area.column).find(([c, w]) => w && sheet.cell(row, c)?.kind === 'text')?.[1];
    return words ? [`${count(row + 1)} is "${oneLine(words, 80)}"`] : [];
  });
  return names.length ? `Rows: ${names.join(', ')}` : '';
};

/**
 * What has to be said with some cells for a question about them: which columns and rows they are, and their figures over
 * every one of them, because a long range is not sent whole.
 */
export const cellsContext = (sheet: SheetCells, area: Area, shape: SheetShape, only?: ReadonlySet<number>): string => [columnsContext(sheet, area, shape, only), rowNames(sheet, area, shape, only)].filter(Boolean).join('\n');
const columnsContext = (sheet: SheetCells, area: Area, shape: SheetShape, only?: ReadonlySet<number>): string => {
  // The names above the cells are no part of their figures.
  const named = shape.head !== null && area.row > shape.head;
  const body = shape.head !== null && !named ? { ...area, row: shape.head + 1, rows: area.row + area.rows - shape.head - 1 } : area;
  if (body.rows < 1) return '';
  const rows = only ? only.size : body.rows;
  const facts = columnFacts(sheet, body, shape.head, only && ((r) => only.has(r)));
  const short = facts.slice(0, 60);
  const rest = facts.length > 60 ? ` and ${count(facts.length - 60)} more` : '';
  if (rows < 2 || rest) return named ? `Columns: ${short.map((f) => `${columnLetters(f.column)} is "${oneLine(f.name, 100)}"`).join(', ')}${rest}` : '';
  return `What each column holds in these ${count(rows)} rows:\n${facts.map((f) => `- ${columnLine(sheet, f)}`).join('\n')}`;
};
