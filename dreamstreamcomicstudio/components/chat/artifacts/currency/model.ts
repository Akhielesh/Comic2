// The arithmetic of the currency card: reading what somebody typed, where today's rate stands in its own past, what a
// card or a bank adds, round amounts for a small table, and a rule to guess a price in your head. Pure.

export interface RatePoint {
  date: string;
  rate: number;
}

const finite = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** The kept points that can be drawn, turned around when the pair is. */
export const pointsOf = (points: readonly RatePoint[] | undefined, turned: boolean): RatePoint[] =>
  (points ?? []).flatMap((p) => (finite(p?.rate) && p.rate > 0 && typeof p.date === 'string' ? [{ date: p.date, rate: turned ? 1 / p.rate : p.rate }] : []));

/** The mark between whole and part where the reader is: "." or ",". */
export const decimalMark = (): string => (1.5).toLocaleString(undefined).replace(/[\d\u0660-\u0669\u06F0-\u06F9]/g, '').charAt(0) || '.';

/**
 * An amount as people type it: "1,234.50", "1.234,50", "1 234,5", "12'000". With one kind of mark only, three digits after
 * it are thousands when the reader's own decimal mark is the other one. NaN when it is no amount.
 */
export const readAmount = (text: string, mark = decimalMark()): number => {
  const plain = text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.')
    .replace(/[\s'\u2019\u066C\u00A0\u202F]/g, '');
  if (!/^[\d.,]*\d[\d.,]*$/.test(plain)) return NaN;
  const last = Math.max(plain.lastIndexOf('.'), plain.lastIndexOf(','));
  if (last < 0) return Number(plain);
  const sign = plain[last];
  const both = plain.includes('.') && plain.includes(',');
  const many = plain.split(sign).length > 2;
  const grouping = !both && (many || (sign !== mark && /^\d{1,3}[.,]\d{3}$/.test(plain)));
  const n = grouping ? plain.replace(/[.,]/g, '') : `${plain.slice(0, last).replace(/[.,]/g, '')}.${plain.slice(last + 1)}`;
  return Number(n);
};

/** How many decimals a currency has: 0 for the yen, 2 for most, 3 for the dinar. */
export const decimalsOf = (currency: string): number => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
};

/** A plain number for a field, in that currency's decimals. Tiny amounts keep the figures that count. */
export const fieldText = (n: number, currency: string): string => {
  const places = decimalsOf(currency);
  if (n > 0 && n < 0.5 * 10 ** -places) return n.toLocaleString(undefined, { maximumSignificantDigits: 3 });
  return n.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(n) ? 0 : places, maximumFractionDigits: places });
};

export interface Standing {
  low: RatePoint;
  high: RatePoint;
  average: number;
  /** How many of the earlier stretches had a lower rate, of how many. */
  above: number;
  of: number;
}

const week = (date: string, end: number): number => Math.floor((end - Date.parse(`${date}T00:00:00Z`)) / (7 * 86_400_000));

/** One point a week, the last of each: the highest and the lowest day in between must not count twice. */
export const weekly = (points: readonly RatePoint[]): RatePoint[] => {
  const end = Date.parse(`${points[points.length - 1]?.date}T00:00:00Z`);
  return points.filter((p, i) => i === points.length - 1 || week(p.date, end) !== week(points[i + 1].date, end));
};

/** Where a rate stands among the ones before it. `points` are its own past, oldest first. */
export const standingOf = (points: readonly RatePoint[], rate: number): Standing | null => {
  if (points.length < 2) return null;
  const low = points.reduce((a, b) => (b.rate < a.rate ? b : a));
  const high = points.reduce((a, b) => (b.rate > a.rate ? b : a));
  const before = points.slice(0, -1);
  return { low, high, average: points.reduce((sum, p) => sum + p.rate, 0) / points.length, above: before.filter((p) => p.rate < rate).length, of: before.length };
};

/** "1 USD buys more JPY now than in 41 of the past 52 weeks." The side that is easier to say is said. */
export const yearWords = (from: string, to: string, s: Standing | null): string => {
  if (!s || s.of < 12) return '';
  const below = s.of - s.above;
  if (s.above === s.of) return `1 ${from} buys more ${to} now than in any of the past ${s.of} weeks.`;
  if (s.above === 0) return `1 ${from} buys less ${to} now than in any of the past ${s.of} weeks.`;
  return s.above >= below ? `1 ${from} buys more ${to} now than in ${s.above} of the past ${s.of} weeks.` : `1 ${from} buys less ${to} now than in ${below} of the past ${s.of} weeks.`;
};

/** What `percent` on top does: abroad the same thing costs more at home, and the same money changed gives less there. */
export const withFee = (home: number, rate: number, percent: number): { pay: number; extra: number; get: number } => ({
  pay: home * (1 + percent / 100),
  extra: (home * percent) / 100,
  get: (home * rate) / (1 + percent / 100)
});

/** Six round amounts, starting where one unit of the other money is worth something: 1, 5, 10 dollars but 100, 500, 1,000 yen. */
export const roundAmounts = (rate: number): number[] => {
  const start = rate >= 0.2 ? 1 : 10 ** Math.ceil(Math.log10(0.2 / rate) - 1e-9);
  return [1, 5, 10, 20, 50, 100].map((n) => n * start);
};

export interface HeadRule {
  /** Zeros to take off (or, below 0, to add) first. */
  zeros: number;
  /** Then times this. 1: nothing more to do. */
  times: number;
  /** How far the guess is from the rate, in percent. */
  off: number;
}
const EASY = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10];
/** The easiest way to guess a price in your head at this rate. */
export const headRule = (rate: number): HeadRule | null => {
  if (!finite(rate) || rate <= 0) return null;
  const power = Math.floor(Math.log10(rate));
  const m = rate / 10 ** power;
  const near = EASY.reduce((a, b) => (Math.abs(Math.log(b / m)) < Math.abs(Math.log(a / m)) ? b : a));
  const [times, zeros] = near === 10 ? [1, -(power + 1)] : [near, -power];
  return { zeros, times, off: Math.round((times * 10 ** -zeros / rate - 1) * 100) };
};

const ZEROS = ['', 'one zero', 'two zeros', 'three zeros', 'four zeros', 'five zeros', 'six zeros'];
/** "To guess JPY prices in USD: take off two zeros, then times 7. That comes out 3% too high." */
export const headWords = (rate: number, price: string, inside: string): string => {
  const r = headRule(rate);
  if (!r || Math.abs(r.zeros) >= ZEROS.length) return '';
  const times = r.times === 1 ? '' : r.times === 1.5 ? 'add half' : `times ${r.times.toLocaleString(undefined)}`;
  const zeros = r.zeros > 0 ? `take off ${ZEROS[r.zeros]}` : r.zeros < 0 ? `add ${ZEROS[-r.zeros]}` : '';
  const steps = [zeros, times].filter(Boolean).join(', then ');
  if (!steps) return `${price} prices are about the same number in ${inside}${r.off ? `, within ${Math.abs(r.off)}%` : ''}.`;
  return `To guess ${price} prices in ${inside}: ${steps}.${r.off ? ` That comes out ${Math.abs(r.off)}% too ${r.off > 0 ? 'high' : 'low'}.` : ''}`;
};
