// Tables as plain words: comma, semicolon, tab or bar between the fields, in whatever encoding. The mark between fields is
// found by trying each on the first lines; quotes may hold marks, line ends and quotes. A field keeps its words as they are
// written, and beside them the number or the day it stands for where there is no doubt about it, so a column can be sorted
// and summed. "007", a number longer than fifteen digits and "03/04/2025" are left as words, and so are the numbers of a
// column where nothing tells whether "1,389" is one or a thousand.
import type { ReadCaps } from './caps.js';
import { KIND, MOST_COLUMNS, NO_FOOT, RowsWriter, type OnSheetPart } from './cells.js';
import { ReadRefusal } from './contract.js';
import { decodeWords } from './decode.js';
import { plainNumber, serialOf } from './numberFormat.js';

export type Delimiter = ',' | ';' | '\t' | '|';
export const DELIMITERS: readonly { delimiter: Delimiter; label: string }[] = [
  { delimiter: ',', label: 'Comma' },
  { delimiter: ';', label: 'Semicolon' },
  { delimiter: '\t', label: 'Tab' },
  { delimiter: '|', label: 'Bar' }
];
export type DecimalSign = ',' | '.';
/** The one sheet such a file has. Its places are written with this name (`x:Table!B4`). */
export const CSV_SHEET = 'Table';

export interface CsvOptions {
  encoding?: string;
  delimiter?: Delimiter;
  /** The sign before the decimals, when the person says which it is. */
  decimal?: DecimalSign;
  /** Rows to read; all when left out. */
  rows?: number;
  progress?: (done: number) => void;
}
export interface CsvFacts {
  delimiter: Delimiter;
  encoding: string;
  /** The encoding was a guess: worth offering a choice. */
  guessed: boolean;
  /** Another mark would part the fields nearly as well. */
  unsure?: true;
  /** The decimal sign its numbers were read with; none when no number has one, or thousands parted. */
  decimal?: DecimalSign;
  /** Columns, from 0, where "1,389" could be 1.389 or 1389 and nothing tells which: their numbers stay words. */
  open?: number[];
}

/** A quoted field longer than this is a quote somebody forgot to close: it is read as a plain sign then. */
const LONGEST_QUOTE = 200_000;

/** Reads records from `at` on; `on` gets each one's fields and says `false` to stop. Gives back where it stopped. */
export const readRecords = (text: string, delimiter: string, from: number, on: (fields: string[], end: number) => boolean | void): number => {
  const mark = delimiter.charCodeAt(0);
  let at = from;
  let fields: string[] = [];
  const { length } = text;
  while (at < length) {
    let field = '';
    let i = at;
    // Blanks before a quote belong to nobody.
    if (text.charCodeAt(i) === 32) {
      let j = i;
      while (text.charCodeAt(j) === 32) j += 1;
      if (text.charCodeAt(j) === 34) i = j;
    }
    let closed = false;
    if (text.charCodeAt(i) === 34) {
      let start = i + 1;
      for (;;) {
        const quote = text.indexOf('"', start);
        if (quote < 0 || quote - i > LONGEST_QUOTE) break;
        if (text.charCodeAt(quote + 1) === 34) {
          field += text.slice(start, quote + 1);
          start = quote + 2;
          continue;
        }
        field += text.slice(start, quote);
        i = quote + 1;
        closed = true;
        break;
      }
      if (!closed) {
        field = '';
        i = at;
      }
    }
    let end = i;
    for (; end < length; end += 1) {
      const c = text.charCodeAt(end);
      if (c === mark || c === 10 || c === 13) break;
    }
    // Words after a closing quote still belong to the field; blanks do not.
    const rest = text.slice(i, end);
    field = closed ? (rest.trim() ? field + rest : field) : rest;
    fields.push(field);
    const c = text.charCodeAt(end);
    if (c === mark) {
      at = end + 1;
      if (at < length) continue;
      fields.push('');
    } else at = end >= length ? length : end + (c === 13 && text.charCodeAt(end + 1) === 10 ? 2 : 1);
    const go = on(fields, at);
    fields = [];
    if (go === false) return at;
  }
  return at;
};

/** Which mark parts the fields: the one that cuts most lines into the same number of pieces. `unsure`: another did nearly as well. */
export const delimiterOf = (text: string, from = 0): { delimiter: Delimiter; unsure: boolean } => {
  const sample = text.slice(from, from + 64_000);
  const tried: { delimiter: Delimiter; score: number; fits: boolean }[] = [];
  for (const { delimiter } of DELIMITERS) {
    if (!sample.includes(delimiter)) continue;
    const counts = new Map<number, number>();
    let [lines, first] = [0, 0];
    readRecords(sample, delimiter, 0, (fields) => {
      if (fields.length === 1 && !fields[0].trim()) return true;
      first ||= fields.length;
      counts.set(fields.length, (counts.get(fields.length) ?? 0) + 1);
      lines += 1;
      return lines < 200;
    });
    // The last line may be cut by the end of the sample.
    let [usual, times] = [1, 0];
    for (const [n, t] of counts) if (n > 1 && (t > times || (t === times && n > usual))) [usual, times] = [n, t];
    // A comma in a sentence cuts lines too, but never the same way twice; a tab hardly ever stands in words. The first
    // line names the columns, or is one of them: it has as many fields as the others.
    const score = (times / Math.max(1, lines)) * (1 + Math.log2(usual) / 10) * (delimiter === '\t' ? 1.1 : delimiter === '|' ? 0.95 : 1) * (first === usual ? 1 : 0.8);
    tried.push({ delimiter, score, fits: first === usual && times >= lines * 0.95 });
  }
  // "8,6;8,53": where another mark fits every line and the commas stand between figures, they are decimal signs.
  const comma = tried.find((t) => t.delimiter === ',');
  if (comma && tried.some((t) => t !== comma && t.fits) && (sample.match(/\d,(?=\d)/g)?.length ?? 0) >= (sample.match(/,/g)?.length ?? 0) * 0.9) comma.score *= 0.5;
  const [best, next] = tried.filter((t) => t.score > 0).sort((x, y) => y.score - x.score);
  return { delimiter: best?.delimiter ?? ',', unsure: Boolean(next && next.score > best.score * 0.85) };
};
export const findDelimiter = (text: string, from = 0): Delimiter => delimiterOf(text, from).delimiter;

// ── What a field stands for ──────────────────────────────────────────────────────────────────────────────────────────

const MONEY = '[$€£¥₹₩₽₺₫฿₴₪]|(?:USD|EUR|GBP|CHF|JPY|SEK|NOK|DKK|PLN|CZK|INR|CAD|AUD)\\b';
/** What may part the thousands beside the point or the comma: the blanks of French and Swedish, the apostrophe of Swiss. */
const GAP = " \u00a0\u202f'’";
const END = `(?:[eE]([-+]?\\d{1,3}))?\\s?(%|${MONEY})?$`;
const START = `^([-+−]?)\\s?(?:${MONEY})?\\s?([-+−]?)`;
const DOTTED = new RegExp(`${START}(\\d{1,3}(?:[,${GAP}]\\d{3})+|\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d+)?(?:\\.(\\d+))?${END}`);
const COMMAED = new RegExp(`${START}(\\d{1,3}(?:[.${GAP}]\\d{3})+|\\d+)?(?:,(\\d+))?${END}`);
const GAPS = new RegExp(`[.,${GAP}]`, 'g');

/** How the numbers and the days of one file are written, from its first rows. */
export interface FieldWays {
  /** Per column: "1.234,5" (true) or "1,234.5" (false); null when "1,234" could be either and nothing tells which. */
  comma: (boolean | null)[];
  /** The same for a column that only begins further down. */
  usual: boolean;
  /** Columns of numbers, where "(500.00)" and "500.00-" are less than nothing. */
  signed: boolean[];
  /** "31/12/2025" is sure to be day first, "12/31/2025" month first; null when the file never shows which. */
  days: 'day' | 'month' | null;
}

/** "(500.00)" and "500.00-", as a list of bookings writes what is less than nothing: the number in it. */
const lessThanNothing = (f: string): string | null => {
  const m = /^([^()\d]{0,4})\((?=[^()]*\d)([^()]*)\)(\D{0,4})$/.exec(f) ?? /^()([^-−+]*\d)\s?[-−]()$/.exec(f);
  return m && !/[-+−]/.test(m[1] + m[2] + m[3]) ? `${m[1]}${m[2]}${m[3]}`.trim() : null;
};

/** What the signs in a number say: the comma or the point is sure to be the decimal sign, or it could be either ("1,389"). */
const CORE = new RegExp(`^(?:${MONEY}|[^\\dA-Za-z]{0,3})\\s?(\\d[\\d.,${GAP}]*)\\D{0,4}$`);
const INNER_GAPS = new RegExp(`(?<=^\\d{1,3}(?:[${GAP}]\\d{3})*)[${GAP}](?=\\d{3}(?:\\D|$))`, 'g');
const signIn = (f: string): 'comma' | 'point' | 'open-comma' | 'open-point' | 'long' | 'short' | null => {
  // Nobody writes a number longer than this.
  const core = f.length > 64 ? undefined : CORE.exec(f)?.[1].replace(/\D+$/, '');
  if (!core) return null;
  const n = core.replace(INNER_GAPS, '');
  if (/^\d+$/.test(n)) return n !== core ? null : n.length > 3 ? 'long' : 'short';
  if (/^\d+,\d+$/.test(n)) return /^[1-9]\d{0,2},\d{3}$/.test(n) ? 'open-comma' : 'comma';
  if (/^\d+\.\d+$/.test(n)) return /^[1-9]\d{0,2}\.\d{3}$/.test(n) ? 'open-point' : 'point';
  // Both signs, or one more than once: the one that comes last alone is the decimal sign, the others part the thousands.
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(n)) return 'comma';
  return /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(n) ? 'point' : null;
};

/** `decimal`: the person said which sign it is. */
export const fieldWays = (rows: readonly (readonly string[])[], delimiter: string, decimal?: DecimalSign): FieldWays => {
  const none = () => ({ comma: 0, point: 0, 'open-comma': 0, 'open-point': 0, long: 0, short: 0, filled: 0, less: 0, parts: 0 });
  const columns: ReturnType<typeof none>[] = [];
  let [comma, point, day, month, dotted] = [0, 0, 0, 0, 0];
  // The names of the columns are no numbers.
  for (const fields of rows.length > 1 ? rows.slice(1) : rows) {
    fields.forEach((field, c) => {
      const of = (columns[c] ??= none());
      const f = field.trim();
      if (!f) return;
      of.filled += 1;
      if (f.length > 40) return;
      const less = lessThanNothing(f);
      const sign = signIn(less ?? f);
      if (sign) of[sign] += 1;
      if (less !== null && sign) {
        of.less += 1;
        if (/[.,]\d/.test(less)) of.parts += 1;
      }
      if (sign === 'comma') comma += 1;
      else if (sign === 'point') point += 1;
      const d = /^(\d{1,2})[/](\d{1,2})[/](\d{4})\b/.exec(f);
      if (d && Number(d[1]) > 12) day += 1;
      else if (d && Number(d[2]) > 12) month += 1;
      if (/^\d{1,2}\.\d{1,2}\.\d{4}\b/.test(f)) dotted += 1;
    });
  }
  const usual = decimal ? decimal === ',' : comma === point ? delimiter === ';' : comma > point;
  const way = (of: ReturnType<typeof none>): boolean | null => {
    if (decimal) return decimal === ',';
    // What the column itself shows, then the rest of the file.
    if (of.comma !== of.point) return of.comma > of.point;
    if (comma > point * 4) return true;
    if (point > comma * 4) return false;
    const open = of['open-comma'] - of['open-point'];
    if (!open) return of['open-comma'] ? null : usual;
    // "1,389" alone: "950" beside it says the comma parts thousands, "1389" that it does not. A file with ";" between its
    // columns has it there because the comma is taken.
    const parted = (of.short ? 1 : 0) - (of.long ? 1 : 0);
    const says = (open > 0 ? -parted : parted) + (delimiter === ';' ? 1 : delimiter === ',' && open < 0 ? -2 : 0) + (dotted && delimiter !== ',' ? 1 : 0);
    return says ? says > 0 : null;
  };
  return {
    comma: columns.map(way),
    usual,
    signed: columns.map((of) => {
      const numbers = of.comma + of.point + of['open-comma'] + of['open-point'] + of.long + of.short;
      return numbers >= of.filled * 0.5 && (numbers > of.less || of.parts > 0);
    }),
    days: day && !month ? 'day' : month && !day ? 'month' : null
  };
};

const numberIn = (f: string, comma: boolean): number | null => {
  const m = (comma ? COMMAED : DOTTED).exec(f);
  if (!m) return null;
  const [, before, after, whole = '', part = '', power, unit] = m;
  if ((!whole && !part) || (before && after)) return null;
  // "12E5" is an article, "555 123" half a telephone; "1.2E5", "1E-05" and "555 123.50" are numbers.
  if ((power && !part && !/^[-+]/.test(power)) || (!comma && !part && whole.includes(' '))) return null;
  const digits = whole.replace(GAPS, '');
  // "007" is a name, not a number, and past fifteen digits a number would lose some.
  if ((digits.length > 1 && digits[0] === '0') || digits.length + part.length > 15) return null;
  const n = Number(`${digits || '0'}.${part || '0'}${power ? `e${power}` : ''}`);
  if (!Number.isFinite(n)) return null;
  const signed = /[-−]/.test(before + after) ? -n : n;
  return unit === '%' ? signed / 100 : signed;
};
const dayIn = (f: string, days: FieldWays['days']): number | null => {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(f);
  let [y, m, d, rest] = iso ? [+iso[1], +iso[2], +iso[3], [iso[4], iso[5], iso[6]]] : [0, 0, 0, [] as (string | undefined)[]];
  if (!iso) {
    const other = /^(\d{1,2})([./])(\d{1,2})\2(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(f);
    if (!other || (other[2] === '/' && !days)) return null;
    // With points it is always the day first.
    const dayFirst = other[2] === '.' || days === 'day';
    [d, m] = dayFirst ? [+other[1], +other[3]] : [+other[3], +other[1]];
    y = +other[4];
    rest = [other[5], other[6], other[7]];
  }
  const [h, min, s] = rest.map((n) => Number(n ?? 0));
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate() || y < 1900 || (h ?? 0) > 24 || (min ?? 0) > 59) return null;
  return serialOf(y, m, d, h || 0, min || 0, s || 0);
};

/** The kind of a field, its number, and its words where the number alone would not say the same. */
export const fieldValue = (field: string, ways: FieldWays, column: number): { kind: number; number: number; words: string | null } => {
  const f = field.trim();
  if (!f) return { kind: KIND.empty, number: 0, words: null };
  const c = f.charCodeAt(0);
  const comma = column < ways.comma.length ? ways.comma[column] : ways.usual;
  if (f.length <= 40) {
    // A letter starts neither a number nor a day.
    if (c < 65 || c > 122 || /^(?:USD|EUR|GBP|CHF|JPY|SEK|NOK|DKK|PLN|CZK|INR|CAD|AUD)\s?[-(\d]/.test(f)) {
      if (comma !== null) {
        const less = ways.signed[column] ? lessThanNothing(f) : null;
        const number = numberIn(less ?? f, comma);
        if (number !== null) return { kind: KIND.number, number: less === null || !number ? number : -number, words: less === null && plainNumber(number) === field ? null : field };
      }
      const day = dayIn(f, ways.days);
      if (day !== null) return { kind: KIND.date, number: day, words: field };
    } else if (f.length <= 5 && /^(?:true|false)$/i.test(f)) return { kind: KIND.boolean, number: f.length === 4 ? 1 : 0, words: field };
  }
  return { kind: KIND.text, number: 0, words: field };
};

/** What is worth saying of how the numbers were read. */
const howNumbers = (rows: readonly (readonly string[])[], ways: FieldWays): Pick<CsvFacts, 'decimal' | 'open'> => {
  const used = new Set<boolean>();
  const open: number[] = [];
  ways.comma.forEach((comma, c) => {
    if (comma === null) open.push(c);
    else if (!used.has(comma) && rows.some((r) => /[.,]\d/.test(r[c] ?? '') && fieldValue(r[c], ways, c).kind === KIND.number)) used.add(comma);
  });
  return { ...(used.size ? { decimal: used.has(true) ? ',' : '.' } : {}), ...(open.length ? { open } : {}) };
};

/** Hands over the table row by row, the first ones at once. */
export const streamCsv = (bytes: Uint8Array, caps: ReadCaps, on: OnSheetPart, options: CsvOptions = {}): CsvFacts & { left: string[] } => {
  const { text, encoding, guessed } = decodeWords(bytes, options.encoding);
  if (!text.trim()) throw new ReadRefusal('empty');
  let start = 0;
  let delimiter = options.delimiter;
  let unsure = false;
  // Excel's own first line, "sep=;", says it and is no row.
  const said = /^sep=(.)\r?\n/i.exec(text.slice(0, 12));
  if (said && DELIMITERS.some((d) => d.delimiter === said[1])) {
    delimiter ??= said[1] as Delimiter;
    start = said[0].length;
  }
  if (!delimiter) ({ delimiter, unsure } = delimiterOf(text, start));

  const sample: string[][] = [];
  let seen = 0;
  readRecords(text, delimiter, start, (fields) => {
    sample.push(fields.slice(0, MOST_COLUMNS));
    return sample.length < 1000 && (seen += fields.length) < 20_000;
  });
  const ways = fieldWays(sample, delimiter, options.decimal);
  const facts: CsvFacts = { delimiter, encoding, guessed, ...(unsure ? { unsure } : {}), ...howNumbers(sample, ways) };

  on({ what: 'book', book: { sheets: [{ name: CSV_SHEET }], active: 0, looks: [{}], formats: ['General'], ruleLooks: [], names: [], left: [], read: facts } });
  on({ what: 'head', sheet: 0, head: { rows: 0, columns: 0, widths: [], hiddenColumns: [], frozen: { rows: 0, columns: 0 } } });
  const writer = new RowsWriter(0, (rows) => {
    on({ what: 'rows', rows });
    options.progress?.(Math.min(1, reached / text.length));
  });
  let [row, last, columns, wide, kept, reached] = [0, 0, 0, 0, 0, start];
  const most = options.rows ?? Infinity;
  let full = false;
  readRecords(text, delimiter, start, (fields, end) => {
    reached = end;
    // Rows past the end of what is asked for are still counted.
    if (!full && (writer.count >= caps.cells || row >= most)) full = true;
    if (!full) {
      writer.row(row);
      let filled = -1;
      for (let i = 0; i < Math.min(fields.length, MOST_COLUMNS); i += 1) {
        const { kind, number, words } = fieldValue(fields[i], ways, i);
        if (kind === KIND.empty) continue;
        writer.cell(i, kind, number, words && words.length > caps.textRun ? words.slice(0, caps.textRun) : words, 0);
        filled = i;
      }
      kept = row + 1;
      if (filled >= 0) [last, columns] = [row + 1, Math.max(columns, filled + 1)];
    } else if (fields.length > 1 || fields[0]) last = row + 1;
    wide = Math.max(wide, fields.length);
    row += 1;
    return true;
  });
  writer.flush();
  const cutRows = full ? last - kept : 0;
  on({
    what: 'foot',
    sheet: 0,
    foot: {
      ...NO_FOOT,
      rows: full ? kept : last,
      // Headings may name more columns than the rows fill.
      columns: Math.min(MOST_COLUMNS, columns),
      ...(cutRows > 0 || wide > MOST_COLUMNS ? { cut: { ...(cutRows > 0 ? { rows: cutRows } : {}), ...(wide > MOST_COLUMNS ? { columns: wide - MOST_COLUMNS } : {}) } } : {})
    }
  });
  return { ...facts, left: [] };
};
