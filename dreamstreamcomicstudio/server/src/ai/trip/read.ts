// Reading figures out of words. A model copies "from US$520" off a page; this turns it into 520 USD. The model
// never does the arithmetic, so it cannot slip a figure of its own in.

/** Letters that are no letter with a mark, so taking marks off does not change them: Wrocław, Tromsø, Đà Nẵng. */
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };
/** Letters and digits only, lower case, accents folded, single spaces: how a quote is looked up on its page. */
export const plain = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    // Marks of other scripts are letters there: without them Bali and Paris are one word in Japanese.
    .normalize('NFC')
    .toLowerCase()
    .replace(/[łøđðıßæœþ]/g, (c) => LETTERS[c])
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();

/** Letters of languages that put no space between words: there a word may begin or end inside a run of letters. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}ー々]/u;
const wordEnds = (a: string, b: string): boolean => a === ' ' || UNSPACED.test(a) || UNSPACED.test(b);

/** Is `words` on the page? Case, accents, spaces and punctuation do not matter; the words and their order do. */
export const isOnPage = (page: string, words: string): boolean => {
  const w = plain(words);
  if (!w) return false;
  const text = ` ${plain(page)} `;
  for (let at = text.indexOf(w); at >= 0; at = text.indexOf(w, at + 1)) {
    if (wordEnds(text[at - 1], w[0]) && wordEnds(text[at + w.length], w[w.length - 1])) return true;
  }
  return false;
};

// ----------------------------------------------------------------- money ------

/** Written signs and words, longest first, with the currency they mean. */
const SIGNS: [RegExp, string][] = [
  [/US\s?\$|U\.S\.\s?\$|\bUSD\b|\bUS dollars?\b/i, 'USD'],
  [/A\$|AU\$|\bAUD\b/i, 'AUD'],
  [/CA\$|C\$|\bCAD\b/i, 'CAD'],
  [/NZ\$|\bNZD\b/i, 'NZD'],
  [/HK\$|\bHKD\b/i, 'HKD'],
  [/NT\$|\bTWD\b/i, 'TWD'],
  [/S\$|\bSGD\b/, 'SGD'],
  [/R\$|\bBRL\b|\breais\b/i, 'BRL'],
  [/MX\$|\bMXN\b/i, 'MXN'],
  [/\bS\/\.?|\bPEN\b|\bsoles?\b/i, 'PEN'],
  [/€|\bEUR\b|\beuros?\b/i, 'EUR'],
  [/₹|\bINR\b|\brupees?\b/i, 'INR'],
  [/₩|\bKRW\b|\bwon\b|원/i, 'KRW'],
  [/฿|\bTHB\b|\bbaht\b/i, 'THB'],
  [/₫|\bVND\b|\bdong\b/i, 'VND'],
  [/₱|\bPHP\b/i, 'PHP'],
  [/₺|\bTRY\b/, 'TRY'],
  [/₪|\bILS\b/i, 'ILS'],
  [/₴|\bUAH\b/i, 'UAH'],
  [/\bRM\s?(?=\d)|\bMYR\b/, 'MYR'],
  [/\bRp\.?\s?(?=\d)|\bIDR\b|\brupiah\b/i, 'IDR'],
  [/\bCHF\b/i, 'CHF'],
  [/\bAED\b|\bdirhams?\b/i, 'AED'],
  [/\bJPY\b|\byen\b|円/i, 'JPY'],
  [/\bCNY\b|\bRMB\b|\byuan\b/i, 'CNY'],
  [/\bGBP\b|\bpounds?\b(?! of)/i, 'GBP'],
  [/zł|\bPLN\b/i, 'PLN'],
  [/Kč|\bCZK\b/i, 'CZK'],
  [/\bHUF\b|\bFt\b/, 'HUF'],
  [/\bSEK\b/i, 'SEK'],
  [/\bNOK\b/i, 'NOK'],
  [/\bDKK\b/i, 'DKK'],
  [/\bISK\b/i, 'ISK'],
  [/\bZAR\b/i, 'ZAR'],
  [/\bMAD\b/, 'MAD'],
  [/\bEGP\b/i, 'EGP'],
  [/\bKES\b|\bKSh\b/i, 'KES'],
  [/\bTZS\b/i, 'TZS'],
  [/\bLKR\b/i, 'LKR'],
  [/\bNPR\b/i, 'NPR'],
  [/\bCOP\b/, 'COP'],
  [/\bCLP\b/i, 'CLP'],
  [/\bARS\b/i, 'ARS'],
  [/\bBOB\b|\bBs\.?\s?(?=\d)/, 'BOB'],
  [/\bSAR\b/i, 'SAR'],
  [/\bQAR\b/i, 'QAR'],
  [/\bGEL\b/i, 'GEL'],
  [/\bRON\b/, 'RON']
];

/** Every currency that is written with a "$", US dollars first. */
export const DOLLAR_CODES: readonly string[] = ['USD', 'AUD', 'CAD', 'NZD', 'HKD', 'TWD', 'SGD', 'MXN', 'CLP', 'COP', 'ARS', 'UYU', 'FJD', 'JMD', 'BBD', 'BSD', 'BZD', 'NAD', 'XCD', 'TTD'];
/** Signs several currencies share. The page's own currency decides, when it is one of these. */
const SHARED: [RegExp, readonly string[]][] = [
  [/\$/, DOLLAR_CODES],
  [/£/, ['GBP', 'EGP', 'LBP', 'GIP', 'FKP']],
  [/[¥￥]/, ['JPY', 'CNY']],
  [/\bRs\.?\s?(?=\d)/i, ['INR', 'LKR', 'NPR', 'PKR', 'MUR']],
  [/\bkr\.?(?=\s|\d|$)/i, ['SEK', 'NOK', 'DKK', 'ISK']],
  [/\bR\s?(?=\d)/, ['ZAR']]
];

/** Currencies with no small coin: "1.200" is one thousand two hundred. */
const NO_CENTS = new Set(['JPY', 'KRW', 'VND', 'IDR', 'CLP', 'ISK', 'HUF', 'COP', 'TZS']);

export interface Money {
  low: number;
  high?: number;
  currency: string;
}

/** 1,05,500 the Indian way, then 1,234.50 and 1.234,50 and 1 234 and 1’234, then a plain one. */
const FIGURE = /\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?(?!\d)|\d{1,3}(?:[.,\u00a0\u2009\u202f'’ ]\d{3})+(?!\d)(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?/g;

/**
 * Words and letters that make a figure larger, as prices are written around the world: "150k", "1,5 juta", "2 lakh",
 * "150 mil", "3万". Longest first, each with the thousands or millions it means.
 */
const SCALES: [string, number][] = [
  ['tausend|thousand|thousands|tsd|mille|mil|bin|ribu|rb|nghìn|ngàn|тысяч|тысячи|тыс|ألف|آلاف|हज़ार|हजार|k', 1_000],
  ['hundred', 100],
  ['lakhs|lakh|lacs|lac|लाख', 100_000],
  ['crores|crore|cr|करोड़', 10_000_000],
  ['millionen|millions|million|millones|millón|milhões|milhão|milioni|milione|milyon|mio|mln|juta|jt|triệu|миллионов|миллиона|миллион|млн|مليون', 1_000_000]
];
const SCALE = new RegExp(`^[\\s\\u00a0]?(?:${SCALES.map(([words]) => `(${words})`).join('|')})(?![\\p{L}\\p{M}\\d])`, 'iu');
/** The same without a space between words: 3万円, 5만원. "1万5千" is two figures in one, so it stays unread. */
const CJK_SCALE = /^[\s\u00a0]?([千천万萬만億억])(?![\d千천万萬만])/u;
const CJK_VALUE: Record<string, number> = { 千: 1_000, 천: 1_000, 万: 10_000, 萬: 10_000, 만: 10_000, 億: 100_000_000, 억: 100_000_000 };
/** Letters that make the figure something nobody can be sure of: "1.5m", "2bn", "1万5千". */
const UNSURE = /^(?:[\s\u00a0]?(?:bn|billion|[千천万萬만億억])|m(?![\p{L}\d²]))/iu;

interface Written {
  /** The figure and the word that makes it larger, as written. */
  text: string;
  at: number;
  digits: string;
  /** 1 without such a word; null when it cannot be told. */
  times: number | null;
}
const figuresIn = (words: string): Written[] =>
  [...words.matchAll(FIGURE)].map((m) => {
    const after = words.slice(m.index + m[0].length, m.index + m[0].length + 14);
    const scale = SCALE.exec(after);
    const cjk = scale ? null : CJK_SCALE.exec(after);
    const times = scale ? SCALES[scale.slice(1).findIndex((s) => s !== undefined)][1] : cjk ? CJK_VALUE[cjk[1]] : UNSURE.test(after) ? null : 1;
    return { text: m[0] + (scale ?? cjk ?? [''])[0], at: m.index, digits: m[0], times };
  });

/** Every figure of `part` as a whole one of `quote`: "$200" is no part of "$1,200", nor "5 hours" of "1.5 hours". */
export const sameFigures = (quote: string, part: string): boolean => {
  const mine = figuresIn(part);
  if (!mine.length) return true;
  const key = (w: Written) => `${plain(w.text)}|${w.times}`;
  const theirs = new Set(figuresIn(quote).map(key));
  return mine.every((w) => theirs.has(key(w)));
};

const FIGURE_SIGN = /[\d.,'’\s\u00a0]/;
/** The start of a long text. What was cut in the middle of a figure would be a figure of its own, so it goes too. */
export const startOf = (text: string, max: number): string => {
  if (text.length < max) return text;
  let end = max;
  while (end > 0 && FIGURE_SIGN.test(text[end - 1])) end -= 1;
  return text.slice(0, end);
};

/** One written figure: 1,234.50 and 1.234,50 and 1 234 are all read the way a person would. */
export const figure = (written: string, currency = ''): number | null => {
  const s = written.replace(/[\u00a0\u2009\u202f'’ ]/g, '');
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let out: string;
  if (lastDot >= 0 && lastComma >= 0) {
    out = lastDot > lastComma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else {
    const at = Math.max(lastDot, lastComma);
    if (at < 0) out = s;
    else {
      const sep = s[at];
      const after = s.length - at - 1;
      const many = s.split(sep).length > 2;
      // Three digits after one separator: thousands ("1,200"), and always so where there are no cents.
      out = many || after === 3 || (after > 2 && NO_CENTS.has(currency)) ? s.split(sep).join('') : s.replace(sep, '.');
    }
  }
  const n = Number(out);
  return Number.isFinite(n) ? n : null;
};

/** The currency some words are in, or null when they do not settle it. `local` is the page's or the place's own. */
export const currencyOf = (words: string, local?: string): string | null => {
  for (const [sign, code] of SIGNS) if (sign.test(words)) return code;
  for (const [sign, codes] of SHARED) {
    if (!sign.test(words)) continue;
    if (local && codes.includes(local)) return local;
    if (codes.length === 1) return codes[0];
    // A bare "$" in a country with another money sign is US dollars; the rest stay open.
    return codes[0] === 'USD' ? 'USD' : codes[0] === 'GBP' ? 'GBP' : null;
  }
  return null;
};

const RANGE_OF_ONE = /\d\s?(?:-|–|—|to|a|bis)\s?\d/i;
/** "from US$520", "€30 to €45", "120-180 soles". Null when there is no figure or no currency. */
export const moneyFrom = (words: string, local?: string): Money | null => {
  const currency = currencyOf(words, local);
  if (!currency) return null;
  // Counts beside the money ("2 adults", "7 nights", "3 star") are not prices.
  const money = words.replace(/\b\d+(?:[.,]\d+)?\s*-?\s*(?:adults?|people|persons?|pax|nights?|days?|hours?|hrs?|h|min(?:ute)?s?|km|kilomet\w+|miles?|stars?|%|kg)\b/gi, ' ').replace(/\d+(?:[.,]\d+)?\s?%/g, ' ');
  const written = figuresIn(money).map((w) => ({ raw: figure(w.digits, currency) ?? 0, times: w.times })).filter((w) => w.raw > 0);
  // A figure nobody can be sure of is no price: a hole is better than a price a thousand times too low.
  if (!written.length || written.slice(0, 2).some((w) => w.times === null)) return null;
  // "150-200k": the word behind the second figure counts for both.
  const [one, two] = written;
  const [a, b] = [one.raw * (one.times === 1 && two && two.times !== 1 && one.raw < two.raw && RANGE_OF_ONE.test(money) ? two.times! : one.times!), two && two.raw * two.times!];
  // A range is two figures joined by a dash or "to"; anything else is one price followed by something else.
  const joined = b !== undefined && b > a && /\d[^\d]{0,14}(?:-|–|—|\bto\b|\band\b|\ba\b|\bbis\b)[^\d]{0,10}\d/i.test(money);
  return joined ? { low: a, high: b, currency } : { low: a, currency };
};

// ------------------------------------------------------------- durations ------

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5
};
const amount = (w: string): number => NUMBER_WORDS[w.toLowerCase()] ?? Number(w.replace(',', '.'));
const N = '(\\d+(?:[.,]\\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half)';
const HOURS = new RegExp(`${N}\\s*-?\\s*(?:an\\s+)?(?:hours?|hrs?|h)(?![a-z])(\\s+and\\s+a\\s+half)?`, 'i');
const MINUTES = new RegExp(`${N}\\s*-?\\s*(?:minutes?|mins?|m(?!\\w|il|et))`, 'i');
const RANGE = new RegExp(`${N}\\s*(?:-|–|to)\\s*${N}\\s*-?\\s*(hours?|hrs?|h|minutes?|mins?)(?![a-z])`, 'i');

/** Minutes from "3 h 20 min", "3h20", "about two hours", "20 to 30 minutes" (the middle). Null when unsaid. */
export const minutesFrom = (words: string): number | null => {
  const range = RANGE.exec(words);
  if (range) {
    const [a, b] = [amount(range[1]), amount(range[2])];
    if (b > a) return Math.round(((a + b) / 2) * (/^h/i.test(range[3]) ? 60 : 1));
  }
  const tight = /(\d+)\s*h\s*(\d{1,2})(?!\d)/i.exec(words) ?? /\b(\d{1,2}):(\d{2})\s*(?:h|hrs?|hours)\b/i.exec(words);
  if (tight) return Number(tight[1]) * 60 + Number(tight[2]);
  const h = HOURS.exec(words);
  const rest = h ? words.slice(h.index + h[0].length) : words;
  const m = MINUTES.exec(rest);
  if (!h && !m) return null;
  const total = (h ? (amount(h[1]) + (h[2] ? 0.5 : 0)) * 60 : 0) + (m ? amount(m[1]) : 0);
  return total > 0 ? Math.round(total) : null;
};

/** "8.7/10", "4.5 out of 5", "4.5 stars". Null when the scale is not said. */
export const ratingFrom = (words: string): { value: number; outOf: number } | null => {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:\/|out of|of)\s*(5|10)\b/i.exec(words);
  if (m) {
    const value = Number(m[1].replace(',', '.'));
    const outOf = Number(m[2]);
    return value > 0 && value <= outOf ? { value, outOf } : null;
  }
  const stars = /(\d(?:[.,]\d)?)\s*[- ]?stars?\b/i.exec(words);
  const value = stars ? Number(stars[1].replace(',', '.')) : 0;
  return value > 0 && value <= 5 ? { value, outOf: 5 } : null;
};

/** "412 reviews", "(1,204 ratings)". */
export const reviewCountFrom = (words: string): number | null => {
  const m = /(\d[\d.,]*)\s*(?:verified\s+|guest\s+|google\s+)?(?:reviews?|ratings?|opinions?)\b/i.exec(words);
  const n = m ? Number(m[1].replace(/[.,]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** The months some words name, 1 to 12: "June to August" is 6, 7, 8. "May" counts only as a month name in capitals. */
export const monthsFrom = (words: string): number[] => {
  const hits = [...words.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/g)].map((m) => ({
    month: MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3))) + 1,
    at: m.index!,
    end: m.index! + m[0].length
  }));
  const out = new Set<number>();
  hits.forEach((h, i) => {
    out.add(h.month);
    const next = hits[i + 1];
    if (next && /^[^.;]{0,6}(?:-|–|to|through|until|till)[^.;]{0,6}$/i.test(words.slice(h.end, next.at))) {
      for (let m = h.month; m !== next.month; m = (m % 12) + 1) out.add(m);
    }
  });
  return [...out].sort((a, b) => a - b);
};
