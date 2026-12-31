/**
 * What each column of a chat table holds, so a table only colours, measures and right-aligns real numbers.
 *
 * A cell is a number only when the WHOLE cell is one: "F-16 Falcon" is a name (its dash is not a minus sign), and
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

/**
 * What a column sorts by.
 *
 * number    its figures. Words among them go last.
 * order     whole or signed numbers, and versions group by group (1.10 after 1.9).
 * date      the time it names: "November 2022", "Fall 2021", "Q3 2025".
 * opening   the number after an opening every cell shares: "UTC-8", "f/1.78", "Mach 2.25".
 * brackets  the figure after a verdict: "Low (3.1)", "Hard (8/10)".
 * lead      the figure a phrase starts with, or else its words.
 * words     its words.
 */
type Sort = 'number' | 'order' | 'date' | 'opening' | 'brackets' | 'lead' | 'words';

/** What a cell cannot say alone, learned from its whole column. */
export interface Reading {
  /** The mark before its decimals, once a cell shows it: beside €0.95, €1.299 is not 1,299; beside 0,95, nor is 1,299. */
  decimal: '.' | ',' | '';
  /** Sizes stand here (KB, litres), so a lone B or T is a unit too, not a billion or a trillion. */
  sizes: boolean;
  /** What a number without a unit counts for: 3,600 (seconds) beside "8 h". */
  base: number;
  /** What a K is: a kelvin in a column of temperatures, a thousand beside 950K. Alone, 14900K is a chip. */
  k: 'kelvin' | 'thousand' | '';
  /** The title says money, so R120 is rand and not a name. */
  money: boolean;
  /** Every cell stands in brackets, so (320) is a count and not a loss. */
  wrapped: boolean;
}

export interface TableColumn extends Reading {
  kind: ColumnKind;
  sort: Sort;
  /** The bars' scale. It always includes zero, so a bar twice as long is a number twice as big. */
  low: number;
  high: number;
  /** Bars say something here: two or more numbers, and not all the same. */
  bars: boolean;
}

// ── Reading one cell ─────────────────────────────────────────────────────────────────────────────

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, cr: 1e7, crore: 1e7, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
const SCALE_WORDS = 'thousand|lakhs?|million|crores?|billion|trillion|mn|bn|tn|Cr|MM';
const CURRENCY =
  '(?:[A-Z]{0,3}\\p{Sc}|(?:USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|CNY|SEK|NOK|DKK|AED|SGD|THB|MYR|RM|PLN|zł|ZAR|MXN|BRL|IDR|Rp|VND|KRW|HKD|NZD|TWD|SAR|ILS|NGN|KES|KSh|PKR|CZK|Kč|HUF|RON|kr|Rs\\.?)(?!\\p{L}))';
/** 0,285 · 1,234.5 · 1 234 · 1,20,000 · 1.234,50 · 1.234.567 · 12,50 · 65. (half typed while the answer streams) · .5 */
const DIGITS = "(?:0,\\d+|[1-9]\\d{0,2}(?:,\\d{3})+(?:\\.\\d*)?|\\d{1,3}(?:[ '’]\\d{3})+(?:[.,]\\d*)?|\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d*)?|\\d{1,3}(?:\\.\\d{3})+,\\d{1,2}|[1-9]\\d{0,2}(?:\\.\\d{3}){2}(?![.\\d])|\\d+,\\d{1,2}|\\d+(?:\\.\\d*)?|\\.\\d+)";
const PER = '(?: ?/ ?| per )(?:1[KM](?: [a-z]{1,8})?|\\d+(?![\\dKMB.])|[A-Za-z²³]{1,8})';
const UNIT = `(?:[%‰°×★"″µμA-Za-z²³]{1,16}(?: (?:points?|ft|m|mi|in|km|oz)(?![a-z]))?)?(?:${PER}){0,2}`;
// Every space here is one optional space, and spaces are collapsed first, so no cell can make it slow.
const NUMBER = new RegExp(
  `^(\\()?[<>~≈≤≥]?(?:(▲|↑|▼|↓) ?)?(?:([+\\-−–‑]) ?)?(${CURRENCY})? ?([+\\-−–‑])?` +
    `(${DIGITS})(?!\\d)(?: ?(${SCALE_WORDS}|[KMBTkmbt])(?![A-Za-z²³]))?(?: ?(${CURRENCY}))?( ?${UNIT})\\+?(\\))?$`,
  'iu'
);
/** No figure is longer than this; a longer cell is a sentence. */
const LONGEST = 48;

const LENGTHS: Record<string, number> = { mm: 1e-3, cm: 1e-2, m: 1, km: 1e3 };
/** Sizes of one thing in different units, so 2 GB sorts above 500 MB. */
const FAMILIES: Array<Record<string, number>> = [
  { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
  { ns: 1e-9, µs: 1e-6, us: 1e-6, ms: 1e-3, s: 1, sec: 1, second: 1, min: 60, minute: 60, h: 3600, hr: 3600, hour: 3600, d: 86400, day: 86400, wk: 604800, week: 604800, month: 2629800, yr: 31557600, year: 31557600 },
  LENGTHS,
  { mcg: 1e-6, µg: 1e-6, mg: 1e-3, g: 1, kg: 1e3 },
  { ml: 1e-3, cl: 1e-2, l: 1, litre: 1, liter: 1 },
  { milliwatt: 1e-3, w: 1, kw: 1e3, mw: 1e6, gw: 1e9 },
  { kbps: 1e3, mbps: 1e6, gbps: 1e9, tbps: 1e12 }
];
const familyOf = (unit: string): Record<string, number> | undefined => FAMILIES.find((f) => unit in f);
/** What one of a unit counts for in its family. "12 min per side" is minutes; a speed is not a length. */
const sizeOf = (unit: string): number | undefined => {
  const [head, ...per] = unit.split('/');
  return per.length && head in LENGTHS ? undefined : familyOf(head)?.[head];
};
/** The other units bars may be drawn for. Anything else (7pm, 4th, 330i, 1080p) is a figure without bars. */
const MEASURES = new Set(
  ("% ‰ pp pt bp x × ★ ° °c °f k mo y t lb oz nm µm in inch \" ″ ft mi yd l ml cl gal ha acre m² km² m³ ft² sqft w kw mw gw wh kwh mwh v mv a ma mah kj j hp hz khz mhz ghz rpm fps tps qps rps px dpi ppi db dba tok bit star " +
    'kbps mbps gbps tbps')
    .split(' ')
    .concat('sq ft', 'sq m', 'sq mi', 'sq km', 'fl oz', 'percentage point', 'basis point')
);
const isKnown = (unit: string): boolean => {
  const [head] = unit.split('/');
  return MEASURES.has(head) || familyOf(head) !== undefined;
};

const oneSpaced = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** A footnote or citation after a figure: 8*, 12¹, 61.9 [1]. */
const NOTE = /(?: ?(?:\[\d{1,3}\]|[*†‡])){1,3}$|(?<=\d)[¹²³⁰⁴-⁹]{1,3}$/;
const MONTH = /^(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec|january|february|march|april|august|september|october|november|december)$/i;

/** Emoji and marks beside a figure (✅ 88%, 4.5 ⭐): they say nothing about its size. */
const STICKER = '[\\p{Extended_Pictographic}\\p{RI}✓✗✘●○◐◯■□◆•][\\p{EMod}\\uFE0E\\uFE0F\\u200D]*';
const STICKERS = new RegExp(`^(?:${STICKER} ?)+|(?: ?${STICKER})+$`, 'gu');
/** What stands before a figure, by where the cell belongs: just below the figure, just above it, or at it. */
const BELOW = '[<≤]=? ?|(?:(?:just )?(?:under|below)|(?:less|fewer|lower|younger|no more) than|up to|at most|max(?:imum)?\\.?|within) ';
const ABOVE = '[>≥]=? ?|(?:(?:just )?(?:over|above)|(?:more|higher|greater|older|no less) than|at least|from|min(?:imum)?\\.?|start(?:ing|s) (?:at|from)|as low as) ';
const ABOUT = '(?:[~≈±×]|\\+/[-−]|c\\.|ca\\.) ?|(?:about|around|approx(?:\\.|imately)?|roughly|circa|ca|nearly|almost|est(?:\\.|imated)?|avg\\.?|average|only|just) ';
const OPENS = new RegExp(`^(?:(${BELOW})|(${ABOVE})|${ABOUT})(?=(?:[~≈(+\\-−–‑▲▼↑↓ ]|${CURRENCY}){0,4}\\.?\\d)`, 'iu');
const CLOSES = / (?:or|and) (?:(more|higher|above|over|up|greater|older|later|longer)|less|lower|below|under|fewer|younger|earlier|shorter)$/i;

/** The figure without what surrounds it, and the side of it the cell is on: -1 for "under $300", 1 for "10+ years". */
function tidy(text: string): { cell: string; side: number } {
  let cell = oneSpaced(text.slice(0, 200))
    .replace(NOTE, '')
    .replace(/[⬆🔺📈🔼↗]\uFE0F?/gu, '▲')
    .replace(/[⬇🔻📉🔽↘]\uFE0F?/gu, '▼')
    .replace(STICKERS, '')
    .replace(/^([^▲▼↑↓]*\d[^▲▼↑↓]*?) ?([▲▼↑↓])$/, '$2$1')
    .replace(/(?<=%) ?(?:yoy|qoq|mom|ytd|p\.? ?a\.?)$/i, '')
    .replace(/(?<=\d )(?:business|working|calendar|school|full) (?=[a-z])/i, '')
    // 1/2 tsp is half of one. 3/10 may be a date.
    .replace(/^([1-7])\/([2348]) (?=[a-z])/i, (all, a: string, b: string) => (a < b ? `${(Number(a) / Number(b)).toFixed(3)} ` : all));
  let side = 0;
  for (let i = 0; i < 2; i++) {
    const m = OPENS.exec(cell);
    if (!m) break;
    side ||= m[1] ? -1 : m[2] ? 1 : 0;
    cell = cell.slice(m[0].length);
  }
  const close = CLOSES.exec(cell);
  if (close) {
    side ||= close[1] ? 1 : -1;
    cell = cell.slice(0, close.index);
  }
  const plus = cell.replace(/(\d(?: ?(?:[KMBTkmbt%]|bn))?)\+(?= ?\p{L}|[/,;.]| ?\(|$)/u, '$1');
  if (plus !== cell || /\d.*\+$/.test(cell)) side ||= 1;
  return { cell: plus, side };
}

const readUnit = (raw: string): string => {
  const unit = raw.trim().replace(/ ?\/ ?| per /gi, '/').replace(/^per /i, '/').replace(/μ/g, 'µ').replace(/° ?/, '°');
  const [head, ...rest] = unit.split('/');
  // Case tells two pairs apart: 9950X is a chip and 4x is four times; mW is a thousandth of a watt and MW a million.
  const lower = head === 'X' ? 'X' : head === 'mW' ? 'milliwatt' : head.toLowerCase();
  const one = /^[a-z ]+[^s]s$/.test(lower) && !/^[kmgt]bps$|^[fqrt]ps$/.test(lower) ? lower.slice(0, -1) : lower;
  return [one, ...rest.map((r) => r.toLowerCase())].join('/');
};

/** Sold in small amounts: €1.659/L is under two euros. */
const SMALL = /(?:\/|\bper) ?(?:l|lit(?:re|er)|kwh|km|min(?:ute)?)\b/i;
/** A euro amount that can only have a decimal point: €0.95, €1.72, 0.285 €. */
const POINT = /€ ?(?:0\.\d|\d+\.\d{1,2}(?!\d))|(?:(?<!\d)0\.\d+|\.\d{1,2}) ?€/;
/** 0,285 · 12,50 · 4,5. */
const COMMA = /(?<![\d.,])(?:0,\d|\d+,\d{1,2}(?![\d,]))/;
/** After these a comma parts the thousands: $2,4 is on its way to $2,499. Brazil's R$ is the other way round. */
const COMMA_PARTS = /(?<!R)[$£¥₹] ?\d/;
/** These part the thousands with a point: €1.299, Rp15.000. Their prices have two decimals, not three. */
const POINT_PARTS = /^(?:€|R\$|RP|IDR|₫|VND|KR|₺)$/;

const readDigits = (digits: string, thousands: boolean, comma: boolean, never: boolean): number => {
  if (/^0,\d+$/.test(digits) || (!never && (/,\d{1,2}$/.test(digits) || (comma && /^\d+,\d+$/.test(digits))))) return Number(digits.replace(/[. '’]/g, '').replace(',', '.'));
  if ((thousands && /^[1-9]\d{0,2}\.\d{3}$/.test(digits)) || /\..*\./.test(digits)) return Number(digits.replace(/\./g, ''));
  return Number(digits.replace(/[, '’]/g, ''));
};

/** 1h 30m, 1 hr 30 min. */
const HOURS = /^(\d+) ?h(?:rs?|ours?)?,? ?(\d{1,2}) ?m(?:ins?|inutes?)?$/i;
/** Short names of money that are also names of other things. */
const ALSO_MONEY: Record<string, string> = { R: 'ZAR ', PHP: '₱', TRY: '₺' };

const ALONE: Reading = { decimal: '', sizes: false, base: 1, k: '', money: false, wrapped: false };

/** The cell as one number, or null when it is a name, a sentence, a date or several numbers. */
export function readNumber(text: string, how: Reading = ALONE): ReadNumber | null {
  let { cell } = tidy(text);
  if (!cell || cell.length > LONGEST) return null;
  if (how.money) cell = cell.replace(/^([+\-−–]?)(R|PHP|TRY) ?(?=\d)/, (_, sign: string, name: string) => sign + ALSO_MONEY[name]);
  const hours = HOURS.exec(cell);
  if (hours) return { value: Number(hours[1]) * 3600 + Number(hours[2]) * 60, sign: '', currency: '', unit: 'min' };
  const m = NUMBER.exec(cell);
  if (!m || Boolean(m[1]) !== Boolean(m[10])) return null;
  const [, open, arrow, before, front, inside, digits, scale, back, rawUnit] = m;
  const spelled = before || inside || (arrow ? (arrow === '▲' || arrow === '↑' ? '+' : '-') : '');
  const sign = spelled === '+' ? '+' : spelled || (open && !how.wrapped) ? '-' : '';
  const currency = (front || back || '').toUpperCase();
  let unit = readUnit(rawUnit);
  const thousands = POINT_PARTS.test(currency) && how.decimal !== '.' && !scale && !SMALL.test(cell);
  let size = readDigits(digits, thousands, how.decimal === ',', COMMA_PARTS.test(cell));
  let counted = false;
  if (scale) {
    const word = scale.length > 1;
    const kelvin = how.k === 'kelvin' && /^k$/i.test(scale);
    // A lone m or b is a million only beside money ($900m), and so is mm; 5m is five metres. 14900K is a chip.
    if ((scale === 'mm' || kelvin || (!word && !(how.sizes ? /[KMk]/ : /[KMBTk]/).test(scale))) && !currency) unit = scale.toLowerCase() + unit;
    else if (/^\d{5,}$/.test(digits) && !word && how.k !== 'thousand') return null;
    else {
      size *= SCALE[scale.toLowerCase().replace(/^(lakh|crore)s$/, '$1')];
      counted = true;
    }
  }
  if (/^1\d\d0$|^20\d0$/.test(digits) && unit === 's' && !/ s/.test(rawUnit)) return null; // the 1990s
  if (MONTH.test(rawUnit.trim())) return null; // 5 March
  if (/^\/1[km]/.test(unit) && !currency) return null; // 1M / 1M is a pair, $3 / 1M tokens a price
  // ₹85 L is 85 lakh, not litres.
  if (/^(?:₹|RS\.?|INR)$/.test(currency) && /^(?:l|lac|lpa)$/.test(unit)) [size, unit] = [size * 1e5, ''];
  // A "$25 day pass" is $25, not a day. 5K beside 21.1 km is already in metres.
  size *= currency ? 1 : sizeOf(unit) ?? (counted ? 1 : how.base);
  return { value: sign === '-' ? -size : size, sign, currency, unit };
}

const PAIR = /^(.+?) ?(\/|–|—|→|±|\(|\bto\b|-) ?(.+)$/;

/** The first number of a pair or a range ("$4 / $20", "3–5 days", "120 (12%)"), or null. */
function readPair(text: string, how: Reading = ALONE): number | null {
  const { cell } = tidy(text);
  if (cell.length > LONGEST) return null;
  const m = PAIR.exec(cell);
  if (!m || !readNumber(m[2] === '(' ? m[3].replace(/\)$/, '') : m[3], how)) return null;
  const alone = readNumber(m[1], how);
  if (/^[-–—→t]/.test(m[2]) && /\d$/.test(m[1])) {
    // $1–2M starts at 1M: a range says its unit once, at the end. $500–$1K does not start at 500K.
    const start = readNumber(m[1] + m[3].replace(/^[^\d.]*[\d.,]+/, ''), how);
    const end = readNumber((/^\d/.test(m[3]) ? alone?.currency ?? '' : '') + m[3], how);
    if (start && end && start.value < end.value) return start.value;
  }
  return alone?.value ?? null;
}

const BLANK = /^(?:|[-–—−?]+|n\/?a|n\.a\.?|tb[acd])$/i;
const NO_FIGURE =
  /^(?:none|nil|no data|unknown|undisclosed|unconfirmed|pending|(?:not|un)[ -]?(?:yet )?(?:confirmed|available|applicable|disclosed|reported|published|listed|given|stated|known|announced|tested|rated))$/i;
/** An empty cell, however it is spelled. In a column of words "Pending" and "None" are answers, not gaps. */
export const isMissing = (text: string, kind?: ColumnKind): boolean => BLANK.test(text.trim()) || (kind !== 'text' && NO_FIGURE.test(text.trim()));

// ── Finding the figure inside a longer cell ──────────────────────────────────────────────────────

const SIGNED = `(?:[▲▼↑↓] ?)?(?:[+\\-−–‑] ?)?(?:${CURRENCY})? ?${DIGITS}(?!\\d)`;
/** The M of 5M, but not the T of "5 T-shirts". */
const SCALED = `(?: ?(?:${SCALE_WORDS}|[KMBT])(?!-?\\p{L}|[²³]))?`;

/** Hours and minutes with a sign: UTC's +5:30 is five and a half. */
const offsetOf = (cell: string): number | null => {
  const m = /^([+\-−–‑])(\d{1,2}):([0-5]\d)(?![\d.:])/.exec(cell);
  return m && !/\d/.test(cell.slice(m[0].length)) ? (Number(m[2]) + Number(m[3]) / 60) * (m[1] === '+' ? 1 : -1) : null;
};

/** A date, a time and a version go on after their first number. 4.5/5, 4.54:1 and "2-3 hours" do start with a figure. */
const LEAD = new RegExp(`^\\(?${SIGNED}${SCALED}(?!\\.\\d|:(?!1(?!\\d))\\d|-\\d(?![\\d.,]* ?\\p{L})|/(?!(?:5|10|100)(?![\\d/]))\\d)`, 'iu');
/** The figure a phrase opens with ("$1,200 a month, billed yearly"), or null. */
const leadFigure = (text: string, how: Reading): number | null => {
  const { cell } = tidy(text);
  const m = LEAD.exec(cell);
  if (!m) return offsetOf(cell);
  return readNumber(m[0].replace('(', ''), { ...ALONE, decimal: how.decimal })?.value ?? null;
};

/** What a longer cell opens with, unit and all: "$8 (promo)", "2 GB on request", "5-6 min per side". */
const OPENING = new RegExp(`^${SIGNED}${SCALED}(?: ?[-–—] ?(?:${CURRENCY})? ?${DIGITS}(?!\\d)${SCALED})?(?: ?[%°A-Za-z]{1,16}(?:/[A-Za-z]{1,8})?(?!\\p{L}))?`, 'iu');
const FIRST = new RegExp(`(?:[+\\-−–‑] ?)?(?:${CURRENCY})? ?\\.?\\d`, 'iu');
/** The number after these is a place to look, not an amount. */
const REFERS = /\b(?:see|notes?|pages?|refs?|tables?|figures?|sections?|since|until|as of)\b/i;

/** Where a cell of a column of numbers sorts, or null when it holds words. */
function amount(text: string, how: Reading): number | null {
  if (/^free$/i.test(text.trim())) return 0;
  const whole = readNumber(text, how)?.value ?? readPair(text, how);
  if (whole !== null) return whole;
  const { cell } = tidy(text);
  const at = cell.search(FIRST);
  if (at < 0 || REFERS.test(cell.slice(0, at))) return null;
  const opening = OPENING.exec(cell.slice(at).trim())?.[0] ?? '';
  return readNumber(opening, how)?.value ?? readPair(opening, how);
}

/** The one number a cell holds, whatever words follow it, or null when it holds more. */
function onlyNumber(text: string, how: Reading): number | null {
  const { cell } = tidy(text);
  const whole = offsetOf(cell) ?? readNumber(cell, how)?.value ?? readPair(cell, how);
  if (whole !== null) return whole;
  const opening = OPENING.exec(cell)?.[0] ?? '';
  return !opening || /\d/.test(cell.slice(opening.length)) ? null : readNumber(opening, how)?.value ?? readPair(opening, how);
}

/** A rank as it is written: =4, T3, #12. */
const RANK = /^(?:=|T-?|#) ?(?=\d)|(?<=\d)=$/;
/** Where a rank, a year or a UTC offset sorts. A version (1.10) is null: its groups are compared one by one. */
const orderOf = (text: string, how: Reading): number | null => {
  const { cell } = tidy(text.trim().replace(RANK, ''));
  return /^\d+\.\d/.test(cell) ? null : onlyNumber(cell, how);
};

/** A number, a pair or a range: kept on one line. */
export const isFigure = (text: string, column?: TableColumn): boolean =>
  readNumber(text, column) !== null || readPair(text, column) !== null || (column?.kind === 'order' && orderOf(text, column) !== null);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The month a part of a year starts in. */
const PARTS: Record<string, number> = { winter: 1, spring: 3, summer: 6, fall: 9, autumn: 9, early: 1, mid: 6, late: 11, q1: 1, q2: 4, q3: 7, q4: 10, h1: 1, h2: 7 };
const BESIDE_DATES = /^(?:st|nd|rd|th|of|the|in|by|on|from|since|until|expected|est|around|about|circa|c|ca|fy|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?)$/;

/** The date a cell names, as a number that sorts, or null when it says anything else. */
function dateOf(text: string): number | null {
  const cell = tidy(text).cell.toLowerCase();
  const iso = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(cell);
  if (iso) return Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3] ?? 0);
  if (!cell || cell.length > LONGEST || /[^\p{L}\d .,'’/–—-]/u.test(cell)) return null;
  // "March 2020 – May 2021" starts in March 2020.
  const start = cell.split(/ ?[–—] ?| - | to /)[0];
  let [year, month, part, day] = [0, 0, 0, 0];
  for (const token of (/\d{4}/.test(start) ? start : cell).match(/[qh][1-4](?!\d)|\p{L}+|\d+/gu) ?? []) {
    if (MONTH.test(token)) month ||= MONTHS.indexOf(token.slice(0, 3)) + 1;
    else if (token in PARTS) part ||= PARTS[token];
    else if (/^[12]\d{3}$/.test(token) && !year) year = Number(token);
    else if (/^\d{1,2}$/.test(token) && Number(token) <= 31) day ||= Number(token);
    else if (!BESIDE_DATES.test(token)) return null;
  }
  if ((day && !month) || !(year || month || part)) return null;
  return year * 10000 + (month || part) * 100 + day;
}
/** Says more than a year: "March 2023", "Q3 2025". */
const namesDate = (text: string): boolean => /\p{L}/u.test(text) && dateOf(text) !== null && dateOf(text)! % 10000 > 0;

const OPENING_ENDS = new RegExp(`(?:[<>=~≈≤≥±+\\-−–‑ ]|${CURRENCY}|\\.)*$`, 'iu');
/** "UTC-8" as "UTC" and "-8", "p < 0.05" as "p" and "< 0.05". */
function splitOpening(text: string): [string, string] {
  const { cell } = tidy(text);
  const before = cell.slice(0, Math.max(0, cell.search(/\d/)) || (/\d/.test(cell) ? 0 : cell.length));
  const opening = before.replace(OPENING_ENDS, '');
  return [opening, cell.slice(opening.length).trim().replace(/^[=:] ?/, '')];
}
const afterOpening = (text: string, how: Reading): number | null => {
  const [opening, rest] = splitOpening(text);
  return !rest && /^(?:utc|gmt)$/i.test(opening) ? 0 : onlyNumber(rest, how);
};

/** Every cell opens the same way and then holds one number, so the number can be read with its sign and decimals. */
function sharesOpening(filled: string[], how: Reading): boolean {
  const split = filled.map(splitOpening);
  const opening = split[0][0].toLowerCase();
  if (split.length < 2 || !opening || !split.every(([o]) => o.toLowerCase() === opening) || /^v(?:er(?:sion)?)?$/.test(opening)) return false;
  if (!filled.every((t) => afterOpening(t, how) !== null)) return false;
  // UTC-8 and T-7 are minus signs. F-16 has a hyphen, unless a plus stands beside it.
  if (!/^(?:utc|gmt|t)$/.test(opening) && filled.some((t) => /[\p{L}\d][-−–‑]\d/u.test(t)) && !split.some(([, r]) => r.startsWith('+'))) return false;
  // After a name, 3.9 and 3.12 are versions; 2.5 and 2.25 are decimals.
  const decimals = split.map(([, r]) => /\.(\d+)/.exec(r)?.[1] ?? '');
  const versions = /\p{L}{3}/u.test(opening) && opening !== 'mach' && new Set(decimals.map((d) => d.length)).size > 1 && decimals.every((d) => d.length < 2 || /^1\d$|0$/.test(d));
  return !versions;
}

const VERDICT = /^([^\d()]+) ?\(([^()]*\d[^()]*)\)$/;
const GRADES =
  /^(?:(?:very|extremely|mostly) )?(?:none|minimal|low|mild|minor|easy|light|weak|poor|bad|slow|small|fair|ok|okay|average|medium|mid|moderate|good|great|strong|hard|difficult|hot|high|severe|major|critical|excellent|extreme|large|big|fast)$/i;
const inBrackets = (text: string, how: Reading): number | null => {
  const inside = VERDICT.exec(oneSpaced(text.slice(0, 200)))?.[2];
  return inside === undefined ? null : amount(inside, how);
};

// ── Reading a column ─────────────────────────────────────────────────────────────────────────────

/** The whole title, or its last word: a Model is a name, a Model size is a measure. So is a Cost per model. */
const NAMES = /^(?:model|name|product|cpu|gpu|chip|processor|aircraft|car|vehicle|title|sku|part|drivetrain)$|^(?!.*\b(?:vs|versus|per|by)\b).*\b(?:model|name|sku|type)$/i;
/** Digits that measure nothing, unless their cells say of what (1.85 s, $4) or the header says they moved. */
const CODES = /\b(?:phone|tel|telephone|mobile|fax|dial(?:l?ing)?|(?:pin|zip|bar|post)?code|zip|utc|gmt|time ?zone|(?:utc|gmt|time|zone) offset|version|release)\.?$/i;
/** Digits that measure nothing when they stand alone: a Level of 80% and a Day of +1.2% are measures. */
const PLACES = /^#|#$|\b(?:no|nr|id|rank|ranking|pos|position|place|seed|number|port|order|step|phase|round|chapter|page|level)\.?$|^(?:year|yr|day|week|month|quarter|season)$/i;
/** Of those, the ones that are always whole: a Code of 62.4 is a score. A version, a step or a UTC offset may have a point. */
const WHOLE = /(?:code|phone|mobile|number|\bno|\bnr|\bid|rank|ranking|pos|position|place|seed|round|port|page|level|order|year|yr|day|week|month|quarter|season)\.?$/i;
/** Of those, the ones that count the rows: the next column names them. */
const COUNTS = /^#|#$|\b(?:no|nr|rank|ranking|pos|position|place|seed|number|order|step|phase|round|chapter)\.?$/i;
const DATED =
  /\b(?:year|yr|dates?|when|released?|launch(?:ed)?|founded|established|built|born|birth|introduced|debut|since|season|published|completed|opened|died|death|discovered|invented|formed|painted|written|composed|first)\b/i;
const MONEY = /\b(?:prices?|costs?|fees?|rent|fares?|salary|salaries|wages?|pay|budget|income|total|deposit|value)\b/i;

/** It moved, says the title: every signed number here is a change. */
const MOVED = /[Δ∆]|\b(?:changed?|changes|chg|growth|yoy|mom|qoq|wow|ytd|mtd|uplift|speed-?up)\b|\bp ?[&/] ?l\b/i;
/** Two things side by side. That is news when some are above and some below, or when it is a percentage. */
const COMPARED = /[±]|\b(?:vs|versus|diff(?:erence)?|delta|gains?|gained|loss(?:es)?|returns?)\b/i;
/** A quarter's +3.1% is how it did. */
const QUARTER = /\bq[1-4]\b/i;
/** 24h, 7d, 1Y. The M of a month is a capital: 10 m is a depth. */
const WINDOW = /\b(?:\d{1,2}[ -]?(?:[hdwyHDWYM]|(?:hour|day|week|month|year|yr|Hour|Day|Week|Month|Year|Yr)s?)|[Tt]oday)\b/;
/** A plus or a minus here is a side, a place or an amount, never good or bad news, even beside "difference" or "gain". */
const NEUTRAL = new RegExp(
  '°|\\b(?:' +
    [
      'time(?: ?zone)? diff(?:erence)?|gaps?|intervals?|odds|money ?line|ml|spreads?|handicap|par|surcharges?|extras?',
      'elev(?:ation)?|altitude|ascent|descent|climb|vertical|latitude|longitude|lat|lon|coordinates?|wind|tide|torque',
      'utc|gmt|dst|time ?zone|standard time|offset|hours? (?:from|ahead|behind|diff(?:erence)?)|vs\\.? (?:et|est|edt|ct|mt|pt|pst|pdt|bst|cet|your time|local time)',
      'temp(?:erature)?s?|celsius|fahrenheit|(?:return|insertion|path|hearing) loss|(?:standard|reduction|cell|electrode) potential|potential diff(?:erence)?',
      'oxidation|valence|sphere|sph|cyl(?:inder)?|eyes?|prescription|diopters?|weight class|magnitude|tolerance|exposure|transpose|semitones?'
    ].join('|') +
    ')\\b|^(?:(?!top|bottom)[a-z]+ )?line$|^(?:over|under|level|floor|category|division|zone|od|os|round \\d+)$',
  'i'
);
/** ΔG and ΔH are energies. */
const ENERGY = /[Δ∆][A-Z](?![a-z])/;
/** Falling is the good news here, so green and red would say the opposite. */
const LOWER =
  /\b(?<!(?:after|before|net of|incl\.|excl\.|including|excluding) )(?:costs?|fees?|msrp|list price|tax(?:es)?|tariffs?|inflation|latency|(?<!all[ -]|over )time|delays?|errors?|defects?|bugs|risks?|weight|bmi|body fat|emissions?|co2|co₂|carbon|pollution|ldl|cholesterol|a1c|glucose|blood pressure|pain|crime|deaths?|mortality|cases|injuries|accidents|unemployment|poverty|debt|deficit|churn|downtime|noise|draw|consumption|calories)\b(?!-)/i;
/** Dearer is not better, and a price that rose and fell is a market. */
const PRICE = /\b(?:prices?|pricing|rents?)\b/i;
/** Below zero is not bad news here, unless the header says it moved. */
const LEVELS = /\b(?:low|lowest|high|highest|min|max|avg|average|mean|median|charge|voltage|depth|balance|against|yield|rate)\b/i;
/** A weight, a length, a speed: above or below zero is where it stands, not news. */
const STANDS = /^(?:°.*|k|[mk]?v|ev|dba?|h|hr|hour|[mc]?m|km|ft|in|inch|mi|yd|g|kg|lb|oz|[kmg]?hz|mph|k?m\/[sh])$/;

/** Degrees, volts, decibels and a clock's hours are not even news beside another: "vs New York: +5 h". */
const STAYS = /^(?:°.*|[mk]?v|dba?|h|hr|hour)$/;

/** The unit a title gives for its whole column: "Seed ($M)", "Round (s)". "Day(s)" gives none. */
function titleUnit(header: string): string {
  const said = /\s\(([^()]{1,12})\)/.exec(header)?.[1] ?? '';
  if (!said) return '';
  if (new RegExp(`^${CURRENCY} ?(?:[KMBT]|${SCALE_WORDS})?$`, 'iu').test(said)) return '$';
  const unit = readUnit(said);
  return isKnown(unit) ? unit : '';
}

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
  return !head || isKnown(head) || /^[a-z]{3,}$/.test(head);
};

/** One unit and one currency throughout, or sizes of one family (MB and GB). Beside a unit, only a 0 may go without one. */
const comparable = (cells: ReadNumber[]): boolean => {
  const units = [...new Set(cells.map((c) => c.unit).filter(Boolean))];
  const currencies = new Set(cells.map((c) => c.currency).filter(Boolean)).size;
  // $15 an hour and $90 a day are two prices, not two sizes of one.
  if (currencies > 1 || (currencies && units.length > 1) || !units.every(measurable)) return false;
  if (!units.length) return true;
  const family = familyOf(units[0]);
  return (units.length === 1 || (family !== undefined && units.every((u) => u in family))) && cells.every((c) => c.unit || c.value === 0);
};

/** In a column of names 4090 and 330d are names. A price, a percentage or a clear unit (4h 30m, 2 GB) is not. */
const isAmount = (n: ReadNumber | null): boolean => {
  const head = n?.unit.split('/')[0] ?? '';
  return n !== null && Boolean(n.currency || /^[%h]$/.test(head) || (head.length > 1 && isKnown(head)));
};

/** How many of a column's filled cells must be numbers. The rest ("varies") are left without a bar. */
const MOSTLY = 0.6;

function readingOf(header: string, filled: string[]): Reading {
  // The last cell may be half typed: "2,4" is no decimal until something follows it.
  const comma = (t: string, i: number) => COMMA.test(t) && !COMMA_PARTS.test(t) && (i < filled.length - 1 || !/\d$/.test(t) || /(?<!\d)0,/.test(t)) && isFigure(t);
  const decimal = filled.some(comma) ? ',' : SMALL.test(header) || filled.some((t) => POINT.test(t) && isFigure(t)) ? '.' : '';
  // The unit of "3–5 days", or of "2 days (weekdays)".
  const opens = (t: string) => {
    const figure = OPENING.exec(tidy(t).cell)?.[0] ?? '';
    return readNumber(figure) ?? readNumber(PAIR.exec(figure)?.[3] ?? '');
  };
  // A lone m says nothing about its neighbours: beside 1.4B it is a million.
  const sizes = filled.map((t) => readNumber(t) ?? opens(t)).flatMap((n) => (n && !n.currency && n.unit !== 'm' && sizeOf(n.unit)) || []);
  const k = /\b(?:temps?|temperatures?|kelvin)\b/i.test(header) ? 'kelvin' : filled.some((t) => /^\D{0,3}(?:\d{1,3}|\d+\.\d+) ?k$/i.test(t.trim())) ? 'thousand' : '';
  return { decimal, sizes: sizes.length > 0, base: sizes.length ? Math.max(...sizes) : 1, k, money: MONEY.test(header), wrapped: filled.every((t) => /^\(.*\)$/.test(t.trim())) };
}

/** What a column of words sorts by. */
function sortOfWords(title: string, filled: string[], how: Reading): Sort {
  if (NAMES.test(title)) return 'lead';
  if (!/\b(?:version|release)\b/i.test(title) && sharesOpening(filled, how)) return 'opening';
  if (filled.every((t) => /^\+?[\d ()./-]{7,}$/.test(t.trim()))) return 'words'; // phone numbers
  const verdicts = filled.map((t) => VERDICT.exec(oneSpaced(t.slice(0, 200)))?.[1].trim());
  const graded = verdicts.some((v) => v !== undefined && GRADES.test(v)) && filled.filter((t) => inBrackets(t, how) !== null).length / filled.length >= MOSTLY;
  return graded ? 'brackets' : 'lead';
}

export function describeColumn(header: string, texts: string[]): TableColumn {
  const title = oneSpaced(header.replace(/\([^)]*\)/g, ' ')).replace(NOTE, '');
  const filled = texts.filter((t) => !isMissing(t));
  const how = readingOf(header, filled);
  const names = NAMES.test(title);
  const dates = !names && filled.some(namesDate) && filled.filter((t) => dateOf(t) !== null).length / filled.length >= MOSTLY;
  const plain = (kind: ColumnKind): TableColumn => {
    const sort = dates ? 'date' : kind === 'text' ? (filled.length ? sortOfWords(title, filled, how) : 'words') : kind === 'order' ? 'order' : 'number';
    return { ...how, kind, sort, low: 0, high: 0, bars: false };
  };
  if (!filled.length) return plain('text');
  const read = filled.map((t) => readNumber(PLACES.test(title) ? t.trim().replace(RANK, '') : t, how));
  // The last cell may be half typed: a 45 on its way to 45%.
  if (names && !read.every((n, i) => isAmount(n) || (i > 0 && i === read.length - 1))) return plain('text');
  const numbers = read.filter((n): n is ReadNumber => n !== null);
  if (numbers.length / filled.length < MOSTLY) {
    const figures = filled.filter((t, i) => read[i] || readPair(t, how) !== null).length;
    return plain(figures / filled.length >= MOSTLY ? 'figures' : 'text');
  }
  const [moves, compared] = [MOVED.test(header), COMPARED.test(header)];
  const said = titleUnit(header);
  const bare = !said && numbers.every((n) => !n.unit && !n.currency) && (!WHOLE.test(title) || numbers.every((n) => Number.isInteger(n.value)));
  const code = bare && !moves && !compared && (CODES.test(title) || filled.every((t, i) => !read[i] || /^\+\d{8,}$/.test(t.trim())));
  const place = bare && PLACES.test(title) && !numbers.some((n) => n.sign);
  if (code || place || (!said && countsTheRows(title, numbers))) return plain('order');
  // Bands ("under $25", "$25–$50", "$50+") are not amounts to set side by side.
  const bands = filled.some((t) => tidy(t).side !== 0) && filled.some((t, i) => !read[i] && readPair(t, how) !== null);
  if (bands || !comparable(numbers)) return plain('figures');
  const values = numbers.map((n) => n.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const signed = numbers.some((n) => n.sign);
  const plus = numbers.some((n) => n.sign === '+');
  const both = min < 0 && max > 0;
  const percent = numbers.every((n) => n.unit === '%' || !n.value);
  const stands = numbers.some((n) => STANDS.test(n.unit)) || (said !== '' && STANDS.test(said));
  // A plus sign alone may be a tax, a tip or a gap: without a word that says it moved, it counts only beside a minus.
  const moved = moves
    ? signed
    : compared
      ? both || (signed && percent)
      : !stands && !LEVELS.test(title) &&
        ((min < 0 && (plus || (WINDOW.test(header) && numbers.some((n) => n.currency)))) ||
          (percent && ((signed && WINDOW.test(header)) || (plus && QUARTER.test(header)))));
  // Betting odds (-150, +130). The last may be half typed.
  const odds = both && values.every((v, i) => Number.isInteger(v) && (Math.abs(v) >= 100 || (i > 0 && i === values.length - 1)));
  const neutral =
    NEUTRAL.test(title) || /°|\bpar\b/i.test(header) || ENERGY.test(header) || LOWER.test(header) || (PRICE.test(header) && !both) ||
    numbers.some((n) => n.unit.startsWith('°')) || (!moves && (STAYS.test(said) || numbers.some((n) => STAYS.test(n.unit)))) ||
    // Days counted from an event, and golf, where E is even.
    (!moves && bare && (PLACES.test(title) || filled.some((t) => t.trim() === 'E') || (!compared && odds)));
  return { ...plain(moved && !neutral ? 'change' : 'measure'), low: Math.min(0, min), high: Math.max(0, max), bars: numbers.length > 1 && min !== max };
}

/** Where a bar sits on its column's scale, as fractions of the plot: it starts at zero and ends at the number. */
export function barSpan(column: TableColumn, value: number): { zero: number; left: number; width: number } {
  const range = column.high - column.low || 1;
  const zero = (0 - column.low) / range;
  const end = (value - column.low) / range;
  return { zero, left: Math.min(zero, end), width: Math.abs(end - zero) };
}

/** Past this a cell is a sentence. */
export const LONG_TEXT = 40;

/** The column that names the rows: the first, or the second when the first only counts them (#, Rank). -1 when neither holds names. */
export function labelColumn(headers: string[], columns: TableColumn[], rows: string[][]): number {
  const cells = (ci: number) => rows.map((r) => r[ci] ?? '').filter((t) => !isMissing(t, 'text'));
  const counts = columns[0]?.kind === 'order' && (COUNTS.test(oneSpaced(headers[0])) || cells(0).every((t, i) => Number(t) === i + 1));
  const at = counts ? 1 : 0;
  if (columns.length < 2 || columns[at].kind !== 'text') return -1;
  const names = cells(at);
  return names.filter((t) => t.length > LONG_TEXT).length > names.length / 2 ? -1 : at;
}

// ── Sorting ──────────────────────────────────────────────────────────────────────────────────────

const byWords = (a: string, b: string): number => {
  const bare = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  return bare(a).localeCompare(bare(b), undefined, { numeric: true, sensitivity: 'base' });
};

/** Where a cell sorts by its column's rule, or null when the rule finds nothing in it. */
function placeOf(column: TableColumn, text: string): number | null {
  switch (column.sort) {
    case 'number':
      return amount(text, column);
    case 'order':
      return orderOf(text, column);
    case 'date': {
      const years = text.match(/(?<!\d)[12]\d{3}(?!\d)/g) ?? [];
      return dateOf(text) ?? (years.length ? Number(years[0]) * 10000 : null);
    }
    case 'opening':
      return afterOpening(text, column);
    case 'brackets':
      return inBrackets(text, column);
    case 'lead':
      return leadFigure(text, column);
    case 'words':
      return null;
  }
}

/** Sorts a column by what it holds. An empty cell, or a word in a column of numbers, stays last both ways. */
export function compareCells(column: TableColumn, a: string, b: string, dir: 'asc' | 'desc'): number {
  const turn = dir === 'asc' ? 1 : -1;
  const [noA, noB] = [isMissing(a, column.kind), isMissing(b, column.kind)];
  if (noA || noB) return noA === noB ? 0 : noA ? 1 : -1;
  const [na, nb] = [placeOf(column, a), placeOf(column, b)];
  if (na === null || nb === null) {
    if (['lead', 'order', 'words'].includes(column.sort)) return byWords(a, b) * turn;
    return na === nb ? byWords(a, b) : na === null ? 1 : -1;
  }
  // "Under $300" comes before "$300–$600", and "$300+" after it.
  return (na - nb || tidy(a).side - tidy(b).side || byWords(a, b)) * turn;
}
