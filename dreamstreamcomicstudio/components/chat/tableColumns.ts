/**
 * What each column of a chat table holds, so a table only colours, measures and right-aligns real numbers.
 *
 * A cell is a number only when the WHOLE cell is one: "GPT-6.3 Astra" is a name (its dash is not a minus sign), and
 * "73% on a coding test" is a sentence. When a column is not surely a measure it gets no colour and no bars, and still
 * sorts by its numbers: a plain table is never wrong. Pure and free of React: MarkdownTable.tsx draws from it.
 */

export interface ReadNumber {
  /** The value with K / million / crore applied, and in its unit's base (2 GB beside 500 MB), so sizes compare. */
  value: number;
  /** '+' or '-' when the cell spells its sign out (+3, (3), ▼ 3). */
  sign: '+' | '-' | '';
  currency: string;
  /** What follows the number ("%", "ms", "/mo"): lower case, singular. */
  unit: string;
}

/**
 * text     words (or anything that is not a number): left-aligned, sorted as words.
 * order    a rank, a year, a version, an id, a phone number: digits that measure nothing.
 * figures  numbers that cannot be measured against each other ("$4 / $20", 3–5 days, 7pm).
 * measure  one number per cell, all comparable: the only kind that gets bars.
 * change   a measure that says how far something moved (+3%, -1.2): green up, red down.
 */
export type ColumnKind = 'text' | 'order' | 'figures' | 'measure' | 'change';

export interface TableColumn {
  kind: ColumnKind;
  /** The bars' scale. It always includes zero, so a bar twice as long is a number twice as big. */
  low: number;
  high: number;
  /** Bars say something here: two or more numbers, and not all the same. */
  bars: boolean;
}

// ── Reading one cell ─────────────────────────────────────────────────────────────────────────────

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, cr: 1e7, crore: 1e7, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
const SCALE_WORDS = 'thousand|lakhs?|million|crores?|billion|trillion|mn|bn|tn|Cr|MM';
const CURRENCY = '(?:US|HK|A|C|R|S|NZ)?\\$|[€£¥₹₩₿¢]|(?:USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|CNY|SEK|NOK|DKK|kr|Rs\\.?)(?![A-Za-z])';
/** 1,234.5 · 1 234 · 1,20,000 · 1.234,50 · 12,50 · 65. (half typed while the answer streams) · .5 */
const DIGITS = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d*)?|\\d{1,3}(?:[ '’]\\d{3})+(?:[.,]\\d*)?|\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d*)?|\\d{1,3}(?:\\.\\d{3})+,\\d{1,2}|\\d+,\\d{1,2}|\\d+(?:\\.\\d*)?|\\.\\d+";
const PER = '(?: ?/ ?| per )(?:1[KM](?: [a-z]{1,8})?|\\d+(?![\\dKMB.])|[A-Za-z²³]{1,8})';
const UNIT = `(?:[%‰°×★"″µμA-Za-z²³]{1,16}(?: (?:points?|ft|m|mi|in|km|oz)(?![a-z]))?)?(?:${PER}){0,2}`;
// Every space here is one optional space, and spaces are collapsed first, so no cell can make it slow.
const NUMBER = new RegExp(
  `^(\\()?(?:(?:[<>]=|[~≈<>≤≥]|about|around|approx\\.?|circa|from|over|under|up to) ?)?(?:(▲|↑|▼|↓) ?)?(?:([+\\-−–‑]) ?)?(${CURRENCY})? ?([+\\-−–‑])?` +
    `(${DIGITS})(?!\\d)(?: ?(${SCALE_WORDS}|[KMBTkmbt])(?![A-Za-z²³]))?(?: ?(${CURRENCY}))?( ?${UNIT})\\+?(\\))?$`,
  'i'
);
/** No figure is longer than this; a longer cell is a sentence. */
const LONGEST = 48;

/** Sizes of one thing in different units, so 2 GB sorts above 500 MB. */
const FAMILIES: Array<Record<string, number>> = [
  { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
  { ns: 1e-9, µs: 1e-6, us: 1e-6, ms: 1e-3, s: 1, sec: 1, second: 1, min: 60, minute: 60, h: 3600, hr: 3600, hour: 3600, d: 86400, day: 86400, wk: 604800, week: 604800, month: 2629800, yr: 31557600, year: 31557600 },
  { mm: 1e-3, cm: 1e-2, m: 1, km: 1e3 },
  { mg: 1e-3, g: 1, kg: 1e3 }
];
const familyOf = (unit: string): Record<string, number> | undefined => FAMILIES.find((f) => unit in f);
/** The other units bars may be drawn for. Anything else (7pm, 4th, 330i, 1080p) is a figure without bars. */
const MEASURES = new Set(
  ("% ‰ pp pt bp x × ★ ° °c °f mo y t lb oz nm µm in inch \" ″ ft mi yd l ml cl gal ha acre m² km² m³ ft² sqft w kw mw gw wh kwh mwh v mv a ma mah kj j hp hz khz mhz ghz rpm fps tps qps rps px dpi ppi db dba tok bit star " +
    'kbps mbps gbps tbps')
    .split(' ')
    .concat('sq ft', 'sq m', 'sq mi', 'sq km', 'fl oz', 'percentage point', 'basis point')
);

const oneSpaced = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** A footnote or citation after a figure: 8*, 12¹, 61.9 [1]. */
const NOTE = /(?: ?(?:\[\d{1,3}\]|[*†‡])){1,3}$|(?<=\d)[¹²³⁰⁴-⁹]{1,3}$/;
const MONTH = /^(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec|january|february|march|april|august|september|october|november|december)$/i;

const readUnit = (raw: string): string => {
  const unit = raw.trim().replace(/ ?\/ ?| per /gi, '/').replace(/^per /i, '/').replace(/μ/g, 'µ').replace(/° ?/, '°');
  const [head, ...rest] = unit.split('/');
  // 9950X is a chip, 4x is four times: an X is a unit only in lower case.
  const lower = head === 'X' ? 'X' : head.toLowerCase();
  const one = /^[a-z ]+[^s]s$/.test(lower) && !/^[kmgt]bps$|^[fqrt]ps$/.test(lower) ? lower.slice(0, -1) : lower;
  return [one, ...rest.map((r) => r.toLowerCase())].join('/');
};

const readDigits = (digits: string, currency: string): number => {
  if (/,\d{1,2}$/.test(digits)) return Number(digits.replace(/[. '’]/g, '').replace(',', '.'));
  // €1.299 is a price in thousands: euro prices have two decimals, not three.
  if (currency === '€' && /^\d{1,3}(?:\.\d{3})+$/.test(digits)) return Number(digits.replace(/\./g, ''));
  return Number(digits.replace(/[, '’]/g, ''));
};

/** The cell as one number, or null when it is a name, a sentence, a date or several numbers. */
export function readNumber(text: string): ReadNumber | null {
  const cell = oneSpaced(text);
  if (!cell || cell.length > LONGEST) return null;
  const m = NUMBER.exec(cell.replace(NOTE, ''));
  if (!m || Boolean(m[1]) !== Boolean(m[10])) return null;
  const [, open, arrow, before, front, inside, digits, scale, back, rawUnit] = m;
  const spelled = before || inside || (arrow ? (arrow === '▲' || arrow === '↑' ? '+' : '-') : '');
  const sign = spelled === '+' ? '+' : spelled || open ? '-' : '';
  const currency = (front || back || '').toUpperCase();
  let unit = readUnit(rawUnit);
  let size = readDigits(digits, currency);
  if (scale) {
    const word = scale.length > 1;
    // A lone m or b is a million only beside money ($900m); 5m is five metres. 14900K is a chip.
    if (!word && !/[KMBTk]/.test(scale) && !currency) unit = scale + unit;
    else if (/^\d{5,}$/.test(digits) && !word) return null;
    else size *= SCALE[scale.toLowerCase().replace(/^(lakh|crore)s$/, '$1')];
  }
  if (/^1\d\d0$|^20\d0$/.test(digits) && unit === 's' && !/ s/.test(rawUnit)) return null; // the 1990s
  if (MONTH.test(rawUnit.trim())) return null; // 5 March
  if (/^\/1[km]/.test(unit) && !currency) return null; // 1M / 1M is a pair, $3 / 1M tokens a price
  size *= familyOf(unit)?.[unit] ?? 1;
  return { value: sign === '-' ? -size : size, sign, currency, unit };
}

const PAIR = /^(.+?) ?(\/|–|—|→|±|\(|\bto\b|-) ?(.+)$/;

/** The first number of a pair or a range ("$4 / $20", "3–5 days", "120 (12%)"), or null. */
function readPair(text: string): number | null {
  const cell = oneSpaced(text);
  if (cell.length > LONGEST) return null;
  const m = PAIR.exec(cell);
  if (!m || !readNumber(m[2] === '(' ? m[3].replace(/\)$/, '') : m[3])) return null;
  // $1–2M starts at 1M: a range says its unit once, at the end.
  const shared = !/^[-–—t]/.test(m[2]) || !/\d$/.test(m[1]) ? '' : m[3].replace(/^[^\d.]*[\d.,]+/, '');
  return (readNumber(m[1] + shared) ?? readNumber(m[1]))?.value ?? null;
}

/** A number, a pair or a range: kept on one line. */
export const isFigure = (text: string): boolean => readNumber(text) !== null || readPair(text) !== null;

const BLANK = /^(?:|[-–—−?]+|n\/?a|n\.a\.?|tb[acd])$/i;
const NO_FIGURE =
  /^(?:none|nil|no data|unknown|undisclosed|unconfirmed|pending|(?:not|un)[ -]?(?:yet )?(?:confirmed|available|applicable|disclosed|reported|published|listed|given|stated|known|announced|tested|rated))$/i;
/** An empty cell, however it is spelled. In a column of words "Pending" and "None" are answers, not gaps. */
export const isMissing = (text: string, kind?: ColumnKind): boolean => BLANK.test(text.trim()) || (kind !== 'text' && NO_FIGURE.test(text.trim()));

// ── Reading a column ─────────────────────────────────────────────────────────────────────────────

const NAMES = /^(?:model|name|product|cpu|gpu|chip|processor|aircraft|car|vehicle|title|sku|part|drivetrain)s?\b/i;
/** Digits that measure nothing, whatever is written with them. */
const CODES = /\b(?:phone|tel|telephone|mobile|fax|dial(?:l?ing)?|code|zip|postcode|utc|gmt|time ?zone|offset|version|release)$/i;
/** Digits that measure nothing when they stand alone: a Level of 80% and a Day of +1.2% are measures. */
const PLACES = /^#|#$|\b(?:no|nr|id|rank|ranking|pos|position|place|seed|number|port|order|step|phase|round|chapter|page|level)\.?$|^(?:year|yr|day|week|month|quarter|season)$/i;
const DATED = /\b(?:year|yr|released?|launch(?:ed)?|founded|established|built|born|introduced|debut|since|season)\b/i;
const MOVED = /[Δ∆±]|\b(?:changed?|changes|chg|delta|gains?|gained|loss(?:es)?|returns?|growth|difference|diff|vs|versus|yoy|mom|qoq|wow|ytd|mtd)\b|\bp ?& ?l\b/i;
const WINDOW = /\b(?:1d|5d|7d|30d|1w|1m|3m|6m|1y|24h|7 ?days?|30 ?days?)\b/i;
/** Below zero is not bad news here. */
const LEVELS = /\b(?:low|lowest|high|highest|min|max|avg|average|mean|median|temp|temps|temperature|charge|voltage|elevation|altitude|depth|latitude|longitude|lat|lon|balance|against)\b/i;

/** 1, 2, 3 … or 2024, 2025 …: plain whole numbers that count or date the rows. */
function countsTheRows(header: string, cells: ReadNumber[]): boolean {
  if (!cells.every((c) => Number.isInteger(c.value) && !c.sign && !c.currency && !c.unit)) return false;
  const dated = DATED.test(header);
  if ((dated || cells.length > 2) && cells.every((c) => c.value >= (dated ? 1000 : 1900) && c.value <= 2100)) return true;
  return cells.length > 2 && cells[0].value === 1 && cells.every((c, i) => c.value === cells[0].value + i);
}

/** Bars may be drawn for it: no unit, a known one, something per something, a score out of a round number, or a counted word (12 wins). */
const measurable = (unit: string): boolean => {
  const [head, ...per] = unit.split('/');
  if (per.some((p) => /^\d+$/.test(p) && !/^(?:5|10|20|50|100|1000)$/.test(p))) return false; // 09/27
  return !head || MEASURES.has(head) || familyOf(head) !== undefined || /^[a-z]{3,}$/.test(head);
};

/** One unit and one currency throughout, or sizes of one family (MB and GB). A bare number (a 0 in a column of %) goes with any. */
const comparable = (cells: ReadNumber[]): boolean => {
  const units = [...new Set(cells.map((c) => c.unit).filter(Boolean))];
  if (new Set(cells.map((c) => c.currency).filter(Boolean)).size > 1 || !units.every(measurable)) return false;
  if (units.length < 2) return true;
  const family = familyOf(units[0]);
  return family !== undefined && units.every((u) => u in family) && cells.every((c) => c.unit || c.value === 0);
};

/** How many of a column's filled cells must be numbers. The rest ("varies") are left without a bar. */
const MOSTLY = 0.6;

const plain = (kind: ColumnKind): TableColumn => ({ kind, low: 0, high: 0, bars: false });

export function describeColumn(header: string, texts: string[]): TableColumn {
  const title = oneSpaced(header.replace(/\([^)]*\)/g, ' '));
  const filled = texts.filter((t) => !isMissing(t));
  if (!filled.length || NAMES.test(title)) return plain('text');
  const read = filled.map(readNumber);
  const numbers = read.filter((n): n is ReadNumber => n !== null);
  if (numbers.length / filled.length < MOSTLY) {
    const figures = filled.filter((t, i) => read[i] || readPair(t) !== null).length;
    return plain(figures / filled.length >= MOSTLY ? 'figures' : 'text');
  }
  const alone = numbers.every((n) => !n.unit && !n.currency && !n.sign);
  const phones = numbers.every((n) => !n.unit && !n.currency && Math.abs(n.value) >= 1e7 && n.sign);
  if (CODES.test(title) || phones || (alone && PLACES.test(title)) || countsTheRows(title, numbers)) return plain('order');
  if (!comparable(numbers)) return plain('figures');
  const values = numbers.map((n) => n.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const level = LEVELS.test(title) || numbers.some((n) => /^(?:°|m?v$)/.test(n.unit));
  const moved = MOVED.test(title) ? min < 0 || numbers.some((n) => n.sign) : !level && (numbers.some((n) => n.sign === '+') || (min < 0 && WINDOW.test(title)));
  return { kind: moved ? 'change' : 'measure', low: Math.min(0, min), high: Math.max(0, max), bars: numbers.length > 1 && min !== max };
}

/** Where a bar sits on its column's scale, as fractions of the plot: it starts at zero and ends at the number. */
export function barSpan(column: TableColumn, value: number): { zero: number; left: number; width: number } {
  const range = column.high - column.low || 1;
  const zero = (0 - column.low) / range;
  const end = (value - column.low) / range;
  return { zero, left: Math.min(zero, end), width: Math.abs(end - zero) };
}

// ── Sorting ──────────────────────────────────────────────────────────────────────────────────────

const byWords = (a: string, b: string): number => {
  const bare = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  return bare(a).localeCompare(bare(b), undefined, { numeric: true, sensitivity: 'base' });
};

const LEAD = new RegExp(`^(?:[<>~≈≤≥(]+ ?|about |around |from |over |under |up to )?(?:${CURRENCY})? ?(?:${DIGITS})(?!\\d)(?: ?(?:${SCALE_WORDS}|[KMBT])(?![A-Za-z]))?(?![.:/-]\\d)`, 'i');
/** The figure a phrase opens with ("$1,200 a month, billed yearly"), or null. A date, a time or a version is not one. */
const leadFigure = (text: string): number | null => {
  const m = LEAD.exec(oneSpaced(text.slice(0, 200)));
  return m ? readNumber(m[0].replace('(', ''))?.value ?? null : null;
};

const amount = (text: string): number | null => (/^free$/i.test(text.trim()) ? 0 : readNumber(text)?.value ?? readPair(text));

/** Sorts a column by what it holds. An empty cell, or a word in a column of numbers, stays last both ways. */
export function compareCells(column: TableColumn, a: string, b: string, dir: 'asc' | 'desc'): number {
  const turn = dir === 'asc' ? 1 : -1;
  if (column.kind === 'text' || column.kind === 'order') {
    const [noA, noB] = [isMissing(a, column.kind), isMissing(b, column.kind)];
    if (noA || noB) return noA === noB ? 0 : noA ? 1 : -1;
    const read = column.kind === 'text' ? leadFigure : (t: string) => (/^[+\-−–]?\d+$/.test(t.trim()) ? readNumber(t)?.value ?? null : null);
    const [fa, fb] = [read(a), read(b)];
    return ((fa !== null && fb !== null && fa - fb) || byWords(a, b)) * turn;
  }
  const [na, nb] = [amount(a), amount(b)];
  if (na === null || nb === null) return na === nb ? byWords(a, b) : na === null ? 1 : -1;
  return (na - nb || byWords(a, b)) * turn;
}
