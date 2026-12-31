// A number, a date or words as a spreadsheet's own format writes them: "#,##0.00;[Red](#,##0.00)", "d mmm yyyy",
// "# ??/??", "[>=1000000]0.0,,\" M\"". A format is read once and kept (`numberFormat`); writing a cell with it is cheap.
//
// It follows what Excel shows, with one thing done better: a whole number of up to 15 digits in the format "General" is
// written out, where Excel turns an order number of twelve digits into 1.23457E+11.

export interface Written {
  text: string;
  /** The colour the format asks for ("[Red]"), as #rrggbb. */
  color?: string;
  /** Where an accounting format puts the room between the sign of the money and the number: a place in `text`. */
  gap?: number;
}

export interface FormatOptions {
  /** Days are counted from 1904 (old Mac files). */
  date1904?: boolean;
  /** For the formats that follow the reader's own computer (the short date): a language tag. American when left out. */
  locale?: string;
}

export interface NumberFormat {
  code: string;
  /** It writes a day or a time. */
  isDate: boolean;
  /** Nothing but a time or a stretch of time: no day in it. */
  isTime: boolean;
  /** A length of time ("[h]:mm" writes 30:15): it is added up like a number, and stands for no day. */
  isLength: boolean;
  isPercent: boolean;
  /** The money it names: "$", "€", "CHF". */
  money?: string;
  /** The smallest difference it shows: 0.01 for "0.00", 0.01 for "0%", 1000 for "0,". None for General, fractions and powers. */
  step?: number;
  write(value: string | number | boolean | null, options?: FormatOptions): Written;
}

/** The formats every spreadsheet program knows by number. Those a system writes its own way carry `[$-F14]`. */
const BUILT_IN: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00',
  5: '"$"#,##0;\\-"$"#,##0', 6: '"$"#,##0;[Red]\\-"$"#,##0', 7: '"$"#,##0.00;\\-"$"#,##0.00', 8: '"$"#,##0.00;[Red]\\-"$"#,##0.00',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: '[$-F14]m/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: '[$-F14]m/d/yyyy h:mm',
  27: 'yyyy"年"m"月"', 28: 'm"月"d"日"', 29: 'm"月"d"日"', 30: 'm-d-yy', 31: 'yyyy"年"m"月"d"日"', 32: 'h"时"mm"分"', 33: 'h"时"mm"分"ss"秒"', 34: 'yyyy"年"m"月"', 35: 'm"月"d"日"', 36: 'yyyy"年"m"月"',
  37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
  50: 'yyyy"年"m"月"', 51: 'm"月"d"日"', 52: 'yyyy"年"m"月"', 53: 'm"月"d"日"', 54: 'm"月"d"日"', 55: 'yyyy"年"m"月"', 56: 'm"月"d"日"', 57: 'yyyy"年"m"月"', 58: 'm"月"d"日"'
};
export const builtInFormat = (id: number): string => BUILT_IN[id] ?? 'General';

const COLOURS: Record<string, string> = { black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00a000', magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#ffff00' };
/** The numbered colours of a format ("[Color10]"): the first table of 56, as every workbook starts with it. */
const NUMBERED =
  '000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff800080800000008080' +
  '0000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333';
const numbered = (n: number): string | undefined => (n >= 1 && n <= 56 ? `#${NUMBERED.slice((n - 1) * 6, n * 6)}` : undefined);

/** The languages a format may ask for month and day names in, by the number Windows gives them. */
const LANGUAGES: Record<string, string> = {
  401: 'ar', 402: 'bg', 403: 'ca', 404: 'zh-TW', 405: 'cs', 406: 'da', 407: 'de', 408: 'el', 409: 'en-US', '40a': 'es', '40b': 'fi', '40c': 'fr', '40d': 'he', '40e': 'hu', '40f': 'is', 410: 'it', 411: 'ja', 412: 'ko', 413: 'nl', 414: 'nb', 415: 'pl', 416: 'pt-BR',
  418: 'ro', 419: 'ru', '41a': 'hr', '41b': 'sk', '41d': 'sv', '41e': 'th', '41f': 'tr', 420: 'ur', 421: 'id', 422: 'uk', 424: 'sl', 425: 'et', 426: 'lv', 427: 'lt', 429: 'fa', '42a': 'vi', 439: 'hi', 445: 'bn', 804: 'zh-CN', 807: 'de-CH', 809: 'en-GB', '80a': 'es-MX', '80c': 'fr-BE',
  810: 'it-CH', 813: 'nl-BE', 816: 'pt-PT', '81d': 'sv-FI', c07: 'de-AT', c09: 'en-AU', c0a: 'es-ES', c0c: 'fr-CA', 1009: 'en-CA', '100c': 'fr-CH', 1409: 'en-NZ', 1809: 'en-IE', '2c0a': 'es-AR', '340a': 'es-HN', 4009: 'en-IN'
};

type Token =
  | { is: 'words'; text: string }
  | { is: 'digit'; sign: '0' | '#' | '?' }
  | { is: 'point' }
  | { is: 'comma' }
  | { is: 'exponent'; plus: boolean }
  /** `under`: a lower number that is written out ("/16"). */
  | { is: 'slash'; under?: number }
  | { is: 'percent' }
  | { is: 'any' }
  | { is: 'general' }
  | { is: 'fill' }
  | { is: 'room' }
  | { is: 'date'; what: string; count: number; elapsed?: true }
  | { is: 'half'; long: boolean; upper: boolean }
  | { is: 'part'; count: number };

interface Section {
  tokens: Token[];
  color?: string;
  when?: { op: string; value: number };
  language?: string;
  /** It follows the reader's own computer: the short date, the long date, the time. */
  system?: 'short' | 'long' | 'time';
  money?: string;
  date: boolean;
}

const sectionsOf = (code: string): string[] => {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (c === '\\' || c === '_' || c === '*') i += 1;
    else if (c === '"') {
      const end = code.indexOf('"', i + 1);
      i = end < 0 ? code.length : end;
    } else if (c === '[') {
      const end = code.indexOf(']', i + 1);
      if (end > 0) i = end;
    } else if (c === ';') {
      out.push(code.slice(from, i));
      from = i + 1;
    }
  }
  out.push(code.slice(from));
  return out.slice(0, 4);
};

const readSection = (code: string): Section => {
  const tokens: Token[] = [];
  const section: Section = { tokens, date: false };
  const words = (text: string): void => {
    const last = tokens[tokens.length - 1];
    if (last?.is === 'words') last.text += text;
    else if (text) tokens.push({ is: 'words', text });
  };
  const run = (i: number): number => {
    let n = 1;
    while (code[i + n]?.toLowerCase() === code[i].toLowerCase()) n += 1;
    return n;
  };
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    const low = c.toLowerCase();
    if (c === '"') {
      const end = code.indexOf('"', i + 1);
      words(code.slice(i + 1, end < 0 ? undefined : end));
      i = end < 0 ? code.length : end;
    } else if (c === '\\') {
      words(code[i + 1] ?? '');
      i += 1;
    } else if (c === '_') {
      tokens.push({ is: 'room' });
      i += 1;
    } else if (c === '*') {
      tokens.push({ is: 'fill' });
      i += 1;
    } else if (c === '[') {
      const end = code.indexOf(']', i + 1);
      if (end < 0) {
        words(c);
        continue;
      }
      const inside = code.slice(i + 1, end);
      const plain = inside.toLowerCase();
      i = end;
      if (/^(?:h+|m+|s+)$/.test(plain)) {
        tokens.push({ is: 'date', what: plain[0], count: plain.length, elapsed: true });
        section.date = true;
      } else if (COLOURS[plain]) section.color = COLOURS[plain];
      else if (/^colou?r\s*\d+$/.test(plain)) section.color = numbered(Number(/\d+/.exec(plain)?.[0]));
      else if (/^[<>=]/.test(plain)) {
        const m = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+(?:e[+-]?\d+)?)$/.exec(plain);
        if (m) section.when = { op: m[1], value: Number(m[2]) };
      } else if (plain[0] === '$') {
        const m = /^\$([^-]*)(?:-([0-9a-f]+))?/i.exec(inside);
        if (m?.[1]) {
          words(m[1]);
          section.money = m[1].trim();
        }
        const id = m?.[2]?.toLowerCase().replace(/^0+/, '') ?? '';
        if (id === 'f800') section.system = 'long';
        else if (id === 'f400') section.system = 'time';
        else if (id === 'f14') section.system = 'short';
        // The last four are the language; what stands before them is a calendar or a kind of digit.
        else if (id) section.language = LANGUAGES[id] ?? LANGUAGES[id.slice(-4).replace(/^0+/, '')] ?? LANGUAGES[id.slice(-3)];
      }
    } else if (/^general/i.test(code.slice(i, i + 7))) {
      tokens.push({ is: 'general' });
      i += 6;
    } else if (c === '0' || c === '#' || c === '?') tokens.push({ is: 'digit', sign: c });
    else if (c === '@') tokens.push({ is: 'any' });
    else if (c === '%') tokens.push({ is: 'percent' });
    else if (c === '/') {
      const under = tokens[tokens.length - 1]?.is === 'digit' ? /^[1-9]\d{0,4}/.exec(code.slice(i + 1))?.[0] : undefined;
      tokens.push({ is: 'slash', ...(under ? { under: Number(under) } : {}) });
      i += under?.length ?? 0;
    }
    else if (c === ',') tokens.push({ is: 'comma' });
    else if (c === '.') {
      const zeros = /^0+/.exec(code.slice(i + 1))?.[0].length ?? 0;
      const last = [...tokens].reverse().find((t) => t.is !== 'words');
      if (last?.is === 'date' && last.what === 's' && zeros) {
        tokens.push({ is: 'part', count: Math.min(zeros, 3) });
        i += zeros;
      } else tokens.push({ is: 'point' });
    } else if (low === 'e' && (code[i + 1] === '+' || code[i + 1] === '-')) {
      tokens.push({ is: 'exponent', plus: code[i + 1] === '+' });
      i += 1;
    } else if (low === 'a' && /^(?:am\/pm|a\/p)/i.test(code.slice(i, i + 5))) {
      const long = /^am/i.test(code.slice(i, i + 2));
      tokens.push({ is: 'half', long, upper: c === 'A' });
      section.date = true;
      i += long ? 4 : 2;
    } else if (/[ymdhs]/.test(low) || ((low === 'e' || low === 'g' || low === 'b') && /[ymd]/i.test(code))) {
      const count = run(i);
      // Eras and Buddhist years are written as the plain year.
      if (low !== 'g') tokens.push({ is: 'date', what: low === 'e' || low === 'b' ? 'y' : low, count: low === 'e' || low === 'b' ? 4 : count });
      section.date = true;
      i += count - 1;
    } else words(c);
  }
  // "m" is a month, except beside hours or seconds: then it is minutes.
  const times = tokens.filter((t): t is Extract<Token, { is: 'date' }> => t.is === 'date');
  times.forEach((t, i) => {
    if (t.what !== 'm' || t.elapsed) return;
    if (t.count <= 2 && (times[i - 1]?.what === 'h' || times[i + 1]?.what === 's')) t.what = 'n';
  });
  for (const t of times) if (t.what === 'm' && t.elapsed) t.what = 'n';
  if (!section.money) {
    const sign = tokens.find((t): t is Extract<Token, { is: 'words' }> => t.is === 'words' && /^\s*(?:\p{Sc}|[A-Z]{3}(?![a-z]))\s*$/u.test(t.text));
    if (sign && tokens.some((t) => t.is === 'digit')) section.money = sign.text.trim();
  }
  return section;
};

// ── Numbers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A number as its decimal digits, to the 15 a spreadsheet keeps: 1.005 is [1005] with the point after the first. */
const digitsOf = (value: number): { digits: string; point: number } => {
  if (!value) return { digits: '0', point: 1 };
  const [mantissa, power] = Math.abs(value).toExponential(14).split('e');
  return { digits: mantissa.replace('.', '').replace(/0+$/, '') || '0', point: Number(power) + 1 };
};

/** Whole and decimal digits, rounded half up as a person does it (the machine's own numbers would make 1.005 into 1.00). */
const rounded = (value: number, places: number): { whole: string; decimals: string } => {
  const { digits, point } = digitsOf(value);
  let all = point <= 0 ? '0'.repeat(-point) + digits : digits;
  let wholeLength = Math.max(0, point);
  if (all.length < wholeLength) all = all.padEnd(wholeLength, '0');
  const keep = wholeLength + places;
  if (all.length > keep) {
    const up = all.charCodeAt(keep) >= 53;
    all = all.slice(0, keep);
    if (up) {
      let i = all.length - 1;
      const cs = all.split('');
      while (i >= 0 && cs[i] === '9') cs[i--] = '0';
      if (i >= 0) cs[i] = String(Number(cs[i]) + 1);
      else {
        cs.unshift('1');
        wholeLength += 1;
      }
      all = cs.join('');
    }
  }
  return { whole: all.slice(0, wholeLength).replace(/^0+/, ''), decimals: all.slice(wholeLength).padEnd(places, '0').slice(0, places) };
};

/** "General": the digits that say it, no more than eleven signs of a number that does not end. */
export const plainNumber = (value: number): string => {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (Number.isInteger(value) && size < 1e15) return String(value);
  const { digits, point } = digitsOf(value);
  const sign = value < 0 ? '-' : '';
  const scientific = (): string => {
    const [m, p] = size.toExponential(5).split('e');
    const n = Number(p);
    return `${sign}${m.includes('.') ? m.replace(/\.?0+$/, '') : m}E${n < 0 ? '-' : '+'}${String(Math.abs(n)).padStart(2, '0')}`;
  };
  if (size >= 1e11) return scientific();
  if (size < 1e-4 && (digits.length - point > 9 || size < 1e-9)) return scientific();
  // Eleven signs with the point, and nine places after "0." at most.
  const places = Math.max(0, Math.min(9, 10 - Math.max(1, point)));
  const { whole, decimals } = rounded(value, places);
  const end = decimals.replace(/0+$/, '');
  return `${sign}${whole || '0'}${end ? `.${end}` : ''}`;
};

/** The fraction nearest to `x` (0 to 1) whose lower number has no more than `most`. */
const nearest = (x: number, most: number): [number, number] => {
  let [a, b, c, d] = [0, 1, 1, 1];
  if (x <= 0) return [0, 1];
  // Between two fractions the one in their middle is tried, until the lower number is too large.
  let best: [number, number] = x < 0.5 ? [0, 1] : [1, 1];
  while (b + d <= most) {
    const [p, q] = [a + c, b + d];
    if (Math.abs(p / q - x) < Math.abs(best[0] / best[1] - x) - 1e-12) best = [p, q];
    if (Math.abs(p / q - x) < 1e-12) return [p, q];
    if (p / q < x) [a, b] = [p, q];
    else [c, d] = [p, q];
  }
  return best;
};

/** Digits put into the places a format keeps for them, from the last place to the first; the first takes what is left. */
const place = (tokens: readonly Token[], digits: string, commas: boolean): string => {
  const places = tokens.filter((t) => t.is === 'digit').length;
  const out: string[] = [];
  let at = digits.length;
  let nth = 0;
  let written = 0;
  const put = (d: string): void => {
    if (commas && written && written % 3 === 0) out.push(',');
    out.push(d);
    written += 1;
  };
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const t = tokens[i];
    if (t.is === 'digit') {
      nth += 1;
      if (at > 0) put(digits[(at -= 1)]);
      else if (t.sign === '0') put('0');
      else if (t.sign === '?') out.push(' ');
      if (nth === places) while (at > 0) put(digits[(at -= 1)]);
    } else if (t.is === 'words') out.push([...t.text].reverse().join(''));
    else if (t.is === 'room') out.push(' ');
  }
  return [...out.join('')].reverse().join('');
};

const wordsIn = (tokens: readonly Token[]): string => tokens.map((t) => (t.is === 'words' ? t.text : t.is === 'percent' ? '%' : t.is === 'room' ? ' ' : t.is === 'fill' ? '\u0000' : '')).join('');
const isDigit = (t: Token): boolean => t.is === 'digit';

const writeNumber = (section: Section, value: number): string => {
  const { tokens } = section;
  const first = tokens.findIndex(isDigit);
  if (first < 0) {
    // No place for a digit: only its words ("Done", "-").
    return tokens.map((t) => (t.is === 'general' || t.is === 'any' ? plainNumber(value) : t.is === 'point' ? '.' : t.is === 'comma' ? ',' : t.is === 'slash' ? '/' : wordsIn([t]))).join('');
  }
  let last = tokens.length - 1;
  while (!isDigit(tokens[last])) last -= 1;
  const next = tokens[last + 1];
  if (next?.is === 'slash' && next.under) last += 1;
  const before = tokens.slice(0, first);
  // A point may stand before the first digit (".00").
  let start = first;
  while (start > 0 && (tokens[start - 1].is === 'point' || tokens[start - 1].is === 'comma')) start -= 1;
  let stop = last + 1;
  let scale = 0;
  while (stop < tokens.length && (tokens[stop].is === 'comma' || tokens[stop].is === 'point')) {
    if (tokens[stop].is === 'comma') scale += 1;
    stop += 1;
  }
  const lead = wordsIn(before.slice(0, start));
  const tail = wordsIn(tokens.slice(stop));
  const body = tokens.slice(start, stop);
  const percent = tokens.filter((t) => t.is === 'percent').length;
  // Commas right before the point make it smaller too ("0,.0").
  const pointAt = body.findIndex((t) => t.is === 'point');
  const whole = pointAt < 0 ? body : body.slice(0, pointAt);
  if (pointAt >= 0) for (let i = whole.length - 1; i >= 0 && whole[i].is === 'comma'; i -= 1) scale += 1;
  let number = Math.abs(value) * 100 ** percent;
  if (scale) number /= 1000 ** scale;

  const power = body.findIndex((t) => t.is === 'exponent');
  const slash = body.findIndex((t) => t.is === 'slash');
  if (power >= 0) {
    const head = body.slice(0, power);
    const point = head.findIndex((t) => t.is === 'point');
    const wholePart = point < 0 ? head : head.slice(0, point);
    const places = point < 0 ? 0 : head.slice(point).filter(isDigit).length;
    const step = Math.max(1, wholePart.filter(isDigit).length);
    let exponent = number ? digitsOf(number).point - 1 : 0;
    exponent = step > 1 ? Math.floor(exponent / step) * step : exponent;
    let part = rounded(number / 10 ** exponent, places);
    if (part.whole.length > step) {
      exponent += step;
      part = rounded(number / 10 ** exponent, places);
    }
    const sign = exponent < 0 ? '-' : (body[power] as Extract<Token, { is: 'exponent' }>).plus ? '+' : '';
    return `${lead}${place(wholePart, part.whole, false)}${point < 0 ? '' : `.${decimalsIn(head.slice(point + 1), part.decimals)}`}E${sign}${place(body.slice(power + 1), String(Math.abs(exponent)), false)}${tail}`;
  }
  if (slash >= 0) {
    const over = body.slice(0, slash);
    // "# ?/?": the last run of places before the line is the upper number, and what stands before it the whole one.
    let cut = over.length;
    while (cut > 0 && over[cut - 1].is !== 'digit') cut -= 1;
    while (cut > 0 && over[cut - 1].is === 'digit') cut -= 1;
    const wholes = over.slice(0, cut);
    const mixed = wholes.some(isDigit);
    const fixed = (body[slash] as Extract<Token, { is: 'slash' }>).under;
    const most = 10 ** Math.min(4, Math.max(1, body.slice(slash + 1).filter(isDigit).length)) - 1;
    let base = mixed ? Math.floor(number + 1e-12) : 0;
    const rest = number - base;
    let [upper, lower] = [0, 1];
    if (fixed) [upper, lower] = [Math.round(rest * fixed), fixed];
    else if (mixed) [upper, lower] = nearest(rest, most);
    else {
      const floor = Math.floor(rest);
      const [p, q] = nearest(rest - floor, most);
      [upper, lower] = [p + floor * q, q];
    }
    if (mixed && upper === lower && upper) {
      base += 1;
      upper = 0;
    }
    if (mixed && !upper) return `${lead}${place(wholes, String(base || 0), false)}${tail}`.trimEnd() || '0';
    return `${lead}${mixed && base ? `${place(wholes, String(base), false).trimEnd()} ` : ''}${upper}/${lower}${tail}`;
  }

  const decimalTokens = pointAt < 0 ? [] : body.slice(pointAt + 1);
  const places = decimalTokens.filter(isDigit).length;
  const parts = rounded(number, places);
  const lastWhole = whole.map(isDigit).lastIndexOf(true);
  const commas = whole.slice(0, lastWhole + 1).some((t) => t.is === 'comma') && lastWhole > 0;
  const wholeText = place(whole, parts.whole, commas);
  return `${lead}${wholeText}${pointAt < 0 ? '' : `.${decimalsIn(decimalTokens, parts.decimals)}`}${tail}`;
};

/** Decimal places: a "#" writes nothing for a zero at the end, a "?" writes room for it. */
const decimalsIn = (tokens: readonly Token[], digits: string): string => {
  let left = digits.replace(/0+$/, '').length;
  let out = '';
  let at = 0;
  for (const t of tokens) {
    if (t.is === 'digit') {
      if (at < left || t.sign === '0') out += digits[at] ?? '0';
      else if (t.sign === '?') out += ' ';
      at += 1;
      if (t.sign === '0') left = Math.max(left, at);
    } else out += wordsIn([t]);
  }
  return out;
};

// ── Dates and times ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface Moment {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Thousandths of a second. */
  part: number;
  /** 0 is Sunday. */
  weekday: number;
}

const DAY_MS = 86_400_000;
/**
 * The day and time a spreadsheet's number stands for; null for one that stands for none. Day 60 of the first calendar is
 * the 29th of February 1900, a day there never was and that every spreadsheet has kept since.
 */
export const momentOf = (serial: number, date1904 = false, step = 1): Moment | null => {
  if (!Number.isFinite(serial) || serial < 0 || serial >= 2_958_466) return null;
  const all = Math.round((serial * DAY_MS) / step) * step;
  let days = Math.floor(all / DAY_MS);
  const ms = all - days * DAY_MS;
  const time = { hour: Math.floor(ms / 3_600_000), minute: Math.floor(ms / 60_000) % 60, second: Math.floor(ms / 1000) % 60, part: ms % 1000 };
  if (date1904) days += 1462;
  if (!date1904 && days === 60) return { year: 1900, month: 2, day: 29, weekday: 3, ...time };
  if (!date1904 && days === 0) return { year: 1900, month: 1, day: 0, weekday: 6, ...time };
  const date = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * DAY_MS);
  // Before the day that never was, the days of the week are one off in every spreadsheet too.
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: (date.getUTCDay() + (days < 60 ? 6 : 0)) % 7, ...time };
};
/** The number a spreadsheet gives a day written as year, month and day (and a time). */
export const serialOf = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number => {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  const days = Math.round((at.getTime() - Date.UTC(1899, 11, 30)) / DAY_MS);
  return (days < 61 ? days - 1 : days) + (hour * 3600 + minute * 60 + second) / 86_400;
};
/** "2024-12-31", "2024-12-31 14:05", "14:05:30": a day nobody can misread, for the assistant. */
export const isoMoment = (serial: number, date1904 = false, timeOnly = false): string | null => {
  const m = momentOf(serial, date1904, 1000);
  if (!m) return null;
  const two = (n: number): string => String(n).padStart(2, '0');
  const clock = `${two(m.hour)}:${two(m.minute)}${m.second ? `:${two(m.second)}` : ''}`;
  if (timeOnly && serial < 1) return clock;
  return `${String(m.year).padStart(4, '0')}-${two(m.month)}-${two(m.day)}${m.hour || m.minute || m.second ? ` ${clock}` : ''}`;
};

const names = new Map<string, readonly string[]>();
const namesOf = (language: string, what: 'month' | 'weekday', long: boolean): readonly string[] => {
  const key = `${language}|${what}|${long}`;
  let list = names.get(key);
  if (!list) {
    const make = (tag: string): string[] => {
      const format = new Intl.DateTimeFormat(tag, { [what]: long ? 'long' : 'short', timeZone: 'UTC' });
      // The 7th of January 2024 was a Sunday.
      return Array.from({ length: what === 'month' ? 12 : 7 }, (_, i) => format.format(what === 'month' ? new Date(Date.UTC(2024, i, 15)) : new Date(Date.UTC(2024, 0, 7 + i))));
    };
    try {
      list = make(language);
    } catch {
      list = make('en-US');
    }
    if (language.startsWith('en') && !long) list = list.map((n) => n.slice(0, 3));
    names.set(key, list);
  }
  return list;
};

const bySystem = (section: Section, serial: number, options: FormatOptions): string | null => {
  const locale = options.locale;
  if (!section.system || (section.system === 'short' && (!locale || locale === 'en-US'))) return null;
  const m = momentOf(serial, options.date1904, 1000);
  if (!m) return null;
  const at = new Date(Date.UTC(m.year, m.month - 1, m.day, m.hour, m.minute, m.second));
  const asks: Intl.DateTimeFormatOptions = section.system === 'long' ? { dateStyle: 'full' } : section.system === 'time' ? { timeStyle: 'medium' } : { year: 'numeric', month: '2-digit', day: '2-digit', ...(section.tokens.some((t) => t.is === 'date' && t.what === 'h') ? { hour: 'numeric', minute: '2-digit' } : {}) };
  try {
    return new Intl.DateTimeFormat(locale ?? 'en-US', { ...asks, timeZone: 'UTC' }).format(at);
  } catch {
    return null;
  }
};

const writeDate = (section: Section, serial: number, options: FormatOptions): string | null => {
  const own = bySystem(section, serial, options);
  if (own !== null) return own;
  const { tokens } = section;
  const elapsed = tokens.some((t) => t.is === 'date' && t.elapsed);
  const parts = tokens.find((t): t is Extract<Token, { is: 'part' }> => t.is === 'part')?.count ?? 0;
  const seconds = tokens.some((t) => t.is === 'date' && t.what === 's');
  const negative = serial < 0;
  // A stretch of time may be less than nothing, a day may not.
  if (negative && !elapsed) return null;
  const size = Math.abs(serial);
  const step = parts ? 10 ** (3 - parts) : seconds ? 1000 : 1;
  const m = momentOf(size, options.date1904 && !elapsed, step);
  if (!m) return null;
  const half = tokens.some((t) => t.is === 'half');
  const total = Math.round((size * DAY_MS) / step) * step;
  const pad = (n: number, count: number): string => String(n).padStart(count, '0');
  const language = section.language ?? 'en-US';
  let out = negative ? '-' : '';
  for (const t of tokens) {
    if (t.is === 'words') out += t.text;
    else if (t.is === 'point') out += '.';
    else if (t.is === 'comma') out += ',';
    else if (t.is === 'slash') out += '/';
    else if (t.is === 'room') out += ' ';
    else if (t.is === 'percent') out += '%';
    else if (t.is === 'part') out += `.${pad(m.part, 3).slice(0, t.count)}`;
    else if (t.is === 'half') out += t.long ? (m.hour < 12 ? 'AM' : 'PM') : (m.hour < 12 ? 'A' : 'P')[t.upper ? 'toUpperCase' : 'toLowerCase']();
    else if (t.is === 'digit') out += t.sign === '0' ? '0' : '';
    else if (t.is === 'date') {
      const { what, count } = t;
      if (t.elapsed) out += pad(Math.floor(total / (what === 'h' ? 3_600_000 : what === 'n' ? 60_000 : 1000)), count);
      else if (what === 'y') out += count <= 2 ? pad(m.year % 100, 2) : pad(m.year, 4);
      else if (what === 'm') out += count <= 2 ? pad(m.month, count) : count === 5 ? namesOf(language, 'month', true)[m.month - 1].slice(0, 1) : namesOf(language, 'month', count === 4 || count > 5)[m.month - 1];
      else if (what === 'd') out += count <= 2 ? pad(m.day, count) : namesOf(language, 'weekday', count > 3)[m.weekday];
      else if (what === 'h') out += pad(half ? m.hour % 12 || 12 : m.hour, Math.min(count, 2));
      else if (what === 'n') out += pad(m.minute, Math.min(count, 2));
      else if (what === 's') out += pad(m.second, Math.min(count, 2));
    }
  }
  return out;
};

// ── A format ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const holds = (when: { op: string; value: number }, value: number): boolean => {
  switch (when.op) {
    case '<': return value < when.value;
    case '<=': return value <= when.value;
    case '>': return value > when.value;
    case '>=': return value >= when.value;
    case '=': return value === when.value;
    default: return value !== when.value;
  }
};

/** Which part of the format is for this number, and whether the part says by itself that it is less than nothing. */
const pick = (sections: readonly Section[], value: number): { section: Section; signed: boolean } | null => {
  const numbers = sections.length > 3 ? sections.slice(0, 3) : sections;
  if (numbers.some((s) => s.when)) {
    for (const [i, section] of numbers.entries()) {
      const { when } = section;
      const fits = when ? holds(when, value) : i === numbers.length - 1 || (i === 0 ? value > 0 : numbers.length === 3 && i === 1 ? value < 0 : true);
      if (fits) return { section, signed: Boolean(when && when.value <= 0 && (when.op === '<' || (when.op === '<=' && when.value < 0) || (when.op === '=' && when.value < 0))) || (!when && i === 1 && numbers.length === 3) };
    }
    return null;
  }
  if (value < 0 && numbers.length > 1) return { section: numbers[1], signed: true };
  if (value === 0 && numbers.length > 2) return { section: numbers[2], signed: true };
  return { section: numbers[0], signed: false };
};

/** The room kept for a sign or a digit is for lining up under each other; a cell alone needs one space at most. */
const tidy = (text: string): Written => {
  const at = text.indexOf('\u0000');
  if (at < 0) return { text: text.replace(/ {2,}/g, ' ').trim() };
  const left = text.slice(0, at).replace(/ {2,}/g, ' ').trim();
  const right = text.slice(at + 1).replace(/\u0000/g, '').replace(/ {2,}/g, ' ').trim();
  if (!left || !right) return { text: left || right };
  return { text: `${left} ${right}`, gap: left.length };
};

const stepOf = ({ tokens, date }: Section): number | undefined => {
  const last = tokens.map(isDigit).lastIndexOf(true);
  if (date || last < 0 || tokens.some((t) => t.is === 'slash' || t.is === 'exponent' || t.is === 'general')) return undefined;
  const point = tokens.findIndex((t) => t.is === 'point');
  const whole = point < 0 ? tokens : tokens.slice(0, point);
  const lastWhole = whole.map(isDigit).lastIndexOf(true);
  // Commas after the last digit write thousands, or millions.
  const commas = [...whole.slice(lastWhole + 1), ...(point < 0 ? [] : tokens.slice(last + 1))].filter((t) => t.is === 'comma').length;
  return (1000 ** commas * 10 ** -(point < 0 ? 0 : tokens.slice(point).filter(isDigit).length)) / 100 ** tokens.filter((t) => t.is === 'percent').length;
};

const cache = new Map<string, NumberFormat>();
const MOST_KEPT = 2000;

const compile = (code: string): NumberFormat => {
  const general = /^(?:general)?$/i.test(code.trim());
  const sections = general ? [] : sectionsOf(code.slice(0, 1000)).map(readSection);
  const wordsSection = sections.length > 3 ? sections[3] : sections.length === 1 && sections[0].tokens.some((t) => t.is === 'any') ? sections[0] : undefined;
  const dates = sections.filter((s) => s.date);
  const isDate = Boolean(sections[0]?.date);
  const money = sections.map((s) => s.money).find(Boolean);
  const step = sections.length ? stepOf(sections[0]) : undefined;
  return {
    code,
    isDate,
    isTime: isDate && dates.every((s) => s.system === 'time' || (!s.system && s.tokens.every((t) => t.is !== 'date' || /[hns]/.test(t.what)))),
    isLength: isDate && sections[0].tokens.some((t) => t.is === 'date' && t.elapsed),
    ...(step === undefined ? {} : { step }),
    isPercent: Boolean(sections[0]?.tokens.some((t) => t.is === 'percent')),
    ...(money ? { money } : {}),
    write(value, options = {}) {
      if (value === null || value === '') return { text: '' };
      if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE' };
      if (typeof value === 'string') {
        if (!wordsSection) return { text: value };
        if (!wordsSection.tokens.length) return { text: '' };
        if (!wordsSection.tokens.some((t) => t.is === 'any')) return { text: sections.length > 3 ? tidy(wordsIn(wordsSection.tokens)).text : value, ...(wordsSection.color ? { color: wordsSection.color } : {}) };
        const text = wordsSection.tokens.map((t) => (t.is === 'any' ? value : t.is === 'words' ? t.text : '')).join('');
        return { text, ...(wordsSection.color ? { color: wordsSection.color } : {}) };
      }
      if (general || !Number.isFinite(value)) return { text: plainNumber(value) };
      const found = pick(sections, value);
      if (!found) return { text: '#######' };
      const { section, signed } = found;
      const colour = section.color ? { color: section.color } : {};
      // An empty part hides the number: ";;;" shows nothing.
      if (!section.tokens.length) return { text: value < 0 && !signed ? '-' : '', ...colour };
      if (section.date) {
        const text = writeDate(section, value, options);
        return text === null ? { text: plainNumber(value) } : { ...tidy(text), ...colour };
      }
      const words = section.tokens.length === 1 && section.tokens[0].is === 'any' ? plainNumber(value) : writeNumber(section, section.tokens.some((t) => t.is === 'digit') || signed ? Math.abs(value) : value);
      const minus = value < 0 && !signed && section.tokens.some(isDigit);
      const out = tidy(words);
      if (!minus) return { ...out, ...colour };
      return { text: `-${out.text}`, ...(out.gap === undefined ? {} : { gap: out.gap + 1 }), ...colour };
    }
  };
};

export const numberFormat = (code: string): NumberFormat => {
  let format = cache.get(code);
  if (!format) {
    if (cache.size >= MOST_KEPT) cache.clear();
    format = compile(code);
    cache.set(code, format);
  }
  return format;
};
export const writeWith = (code: string, value: string | number | boolean | null, options?: FormatOptions): string => numberFormat(code).write(value, options).text;
