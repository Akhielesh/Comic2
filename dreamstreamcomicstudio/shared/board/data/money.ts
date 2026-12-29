// Spending, computed only from the person's own rows. Nothing here gives advice, and nothing can pay for anything.
import { addDays, addMonths, atNoon, dayOf, daysBetween, daysInMonth, findDate, monthOf, sameDayMonths, without } from './dates.js';
import { TOTAL_BUDGET, type BillEvery, type LedgerData, type MoneyRule, type MoneyTx } from './types.js';

export const CATEGORIES = [
  'Groceries', 'Eating out', 'Transport', 'Housing', 'Bills', 'Subscriptions', 'Shopping', 'Health', 'Fun', 'Travel', 'Education', 'Cash', 'Other', 'Income', 'Transfers'
] as const;
export const SPENDING_CATEGORIES: readonly string[] = CATEGORIES.filter((c) => c !== 'Income' && c !== 'Transfers');

const KEYWORDS: [string, RegExp][] = [
  ['Transfers', /\b(transfer|xfer|zelle|venmo|cash app|payment thank you|autopay|credit card (?:payment|pmt)|card payment|online payment|epayment|to savings|from savings|brokerage|payment received)\b/i],
  ['Income', /\b(payroll|salary|direct dep(?:osit)?|paycheck|wages|interest (?:paid|payment|earned)|dividend|tax refund|irs treas|employer|stipend)\b/i],
  ['Subscriptions', /\b(netflix|spotify|hulu|disney ?(?:plus|\+)|hbo|max\.com|youtube ?(?:premium|tv)|apple\.com\/bill|icloud|google (?:one|storage)|dropbox|adobe|patreon|audible|kindle unltd|prime video|notion|github|1password|nytimes|new york times|substack|gym|fitness|peloton|membership|subscription)\b/i],
  ['Housing', /\b(rent|mortgage|hoa|landlord|property m(?:gmt|anagement)|apartments?|realty|home insurance)\b/i],
  ['Bills', /\b(electric|electricity|energy|power|gas co|water|sewer|utility|utilities|internet|broadband|comcast|xfinity|verizon|at&t|t-?mobile|vodafone|o2|ee limited|insurance|geico|allstate|council tax|phone bill|pg&e|con ?ed)\b/i],
  ['Groceries', /\b(grocer(?:y|ies)|supermarket|safeway|kroger|trader joe'?s?|whole ?foods|wholefds|aldi|lidl|tesco|sainsbury'?s?|asda|morrisons|waitrose|publix|h-?e-?b|wegmans|costco|instacart|market|greengrocer|butcher|rewe|edeka|carrefour|sprouts|meijer|hannaford)\b/i],
  ['Eating out', /\b(coffee|cafe|caf\u00e9|starbucks|dunkin|blue bottle|peet'?s|restaurant|pizza|pizzeria|burger|mcdonald'?s?|chipotle|sushi|ramen|taco|taqueria|bakery|deli|diner|grill|bar|pub|brewery|doordash|uber ?eats|grubhub|deliveroo|just eat|lunch|dinner|breakfast|brunch|snack|kitchen|bistro|subway|sweetgreen|panera|drinks?|beer|wine|takeaway|takeout|bagels?|donuts?|ice cream|noodles?|thai|bbq)\b/i],
  ['Travel', /\b(airlines?|airways|delta air|united air|ryanair|easyjet|hotel|motel|inn|marriott|hilton|hyatt|airbnb|booking\.com|expedia|hostel|flight|resort)\b/i],
  ['Transport', /\b(uber|lyft|taxi|cab|metro|subway fare|bus|train|rail|amtrak|transit|mta|tfl|bart|caltrain|parking|toll|e-?zpass|fuel|petrol|gas(?:oline)?|shell|chevron|exxon|mobil|bp|arco|sunoco|car wash|bike share|citi ?bike|scooter|lime|bird)\b/i],
  ['Health', /\b(pharmacy|cvs|walgreens|rite aid|boots|doctor|dr\.?|dental|dentist|clinic|hospital|medical|optical|vision|therapy|chemist|prescription|haircut|barber|salon)\b/i],
  ['Education', /\b(tuition|university|college|school|course|udemy|coursera|textbooks?|bookstore|exam fee)\b/i],
  ['Fun', /\b(cinema|movies?|theat(?:er|re)|concert|ticketmaster|eventbrite|steam|playstation|xbox|nintendo|museum|zoo|bowling|games?|books?|tickets?)\b/i],
  ['Cash', /\b(atm|cash withdrawal|withdrawal|cashpoint)\b/i],
  ['Shopping', /\b(amazon|amzn|target|walmart|wal-mart|ikea|best buy|etsy|ebay|h&m|zara|uniqlo|nike|adidas|apple store|home depot|lowe'?s|macy'?s|tj ?maxx|marshalls|clothes|shoes|gift|argos|john lewis|decathlon|sephora)\b/i]
];

/** A bank's payee cleaned for reading: "SQ *BLUE BOTTLE 0423 OAKLAND CA" becomes "Blue Bottle". */
/** " OAKLAND CA" or " SAN FRANCISCO CA 94110" at the end of a card line. */
const CITY_STATE = /\s+((?:(?:SAN|LOS|LAS|NEW|SANTA|FORT|FT|ST|SAINT|EL|PALO|MOUNTAIN|WEST|EAST|NORTH|SOUTH|DALY|SALT LAKE)\s+)?[A-Z][A-Z.]+)\s+(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])(\s+\d{5})?(?:\s+USA?)?$/;
export const cleanPayee = (raw: string): string => {
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s
    .replace(/^(?:online|web)\s+(?:purchase|payment)\s+(?!thank)(?:to\s+)?/i, '')
    .replace(/^(?:pos|debit|credit|visa|checkcard|check card|card|purchase|recurring|contactless|ach|ppd)(?:\s+(?:pos|debit|credit|card|purchase|payment|withdrawal|authorized on|\d{2}\/\d{2}))*[\s:*-]+(?!thank)/i, '')
    .replace(/^(?:sq|tst|sp|py|pp|paypal|ic|dd|zsk|ckc)\s?\*\s?/i, '')
    .replace(/\b(?:authorized on|on)\s+\d{2}\/\d{2}\b/gi, '')
    .replace(/\b(?:x{2,}|\*{2,}|#)\s?\d{2,}\b/gi, '')
    .replace(/#\s?\d+/g, '')
    .replace(/\b\d{2}[/-]\d{2}(?:[/-]\d{2,4})?\b/g, '')
    .replace(/\s\*[A-Z0-9]{5,}\b.*$/, '')
    .replace(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{7,}\b/g, '')
    .replace(/\s+\d{3,}\b.*$/, '')
    .replace(CITY_STATE, (tail, _city, _zip, at: number) => (at >= 3 ? '' : tail))
    .replace(/[\s,;*:-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) s = raw.replace(/\s+/g, ' ').trim();
  if (/[A-Z]/.test(s) && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s&/(-])([a-z\u00e0-\u00ff])/g, (_, a: string, b: string) => a + b.toUpperCase());
  return s.slice(0, 80);
};
/** The same shop written two ways gives the same key. */
export const payeeKey = (payee: string): string =>
  cleanPayee(payee).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The person's own rule first, then a known word, then "Other". */
export const categorize = (payee: string, amount: number, rules: readonly MoneyRule[] = []): string => {
  const key = payeeKey(payee);
  const rule = rules.find((r) => r.match && (r.match === key || (r.match.length > 3 && key.startsWith(`${r.match} `))));
  if (rule) return rule.category;
  const hit = KEYWORDS.find(([, re]) => re.test(payee) || re.test(key))?.[0];
  if (hit) return hit === 'Income' && amount < 0 ? 'Other' : hit;
  return amount > 0 ? 'Income' : 'Other';
};

/** A number the way people and banks write it: 1,234.56 / 1.234,56 / (12.00) / 12.00- / 12,00 CR. Null when it is not one. */
export const parseAmount = (raw: string, decimalComma?: boolean): number | null => {
  let s = raw.replace(/[\u2212\u2013]/g, '-').replace(/[\u00a0\u202f]/g, ' ').trim();
  if (!s) return null;
  let sign = 1;
  // Only on its own: the D of "12.50 USD" is not the bank's mark for money out.
  const mark = /(?:^|[^A-Za-z])(CR|DR|C|D)$/i.exec(s);
  if (mark && /\d/.test(s)) {
    if (/^D/i.test(mark[1])) sign = -1;
    s = s.slice(0, -mark[1].length);
  }
  s = s.replace(/\s/g, '');
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  s = s.replace(/^(?:[A-Z]{1,3}\$|[A-Z]{3}|[$\u20ac\u00a3\u00a5\u20b9\u20a9]|kr|z\u0142)+|(?:[A-Z]{1,3}\$|[A-Z]{3}|[$\u20ac\u00a3\u00a5\u20b9\u20a9]|kr|z\u0142)+$/gi, '');
  if (/-$/.test(s)) {
    sign *= -1;
    s = s.slice(0, -1);
  }
  if (/^[+-]/.test(s)) {
    if (s[0] === '-') sign *= -1;
    s = s.slice(1);
  }
  s = s.replace(/^(?:[A-Z]{1,3}\$|[A-Z]{3}|[$\u20ac\u00a3\u00a5\u20b9\u20a9]|kr|z\u0142)/i, '');
  if (!/^\d[\d.,']*$|^[.,]\d+$/.test(s)) return null;
  s = s.replace(/'/g, '');
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  let point = -1;
  if (dot >= 0 && comma >= 0) point = Math.max(dot, comma);
  else if (dot >= 0 || comma >= 0) {
    const at = Math.max(dot, comma);
    const many = s.split(s[at]).length > 2;
    const after = s.length - at - 1;
    // One separator with three digits after it is a thousands mark, unless the file writes decimals with it.
    if (many) point = -1;
    else if (comma >= 0) point = decimalComma === true || (decimalComma === undefined && after !== 3) ? at : -1;
    else point = decimalComma === true && after === 3 ? -1 : at;
  }
  const digits = point >= 0 ? `${s.slice(0, point).replace(/[.,]/g, '')}.${s.slice(point + 1).replace(/[.,]/g, '')}` : s.replace(/[.,]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? sign * n : null;
};

export const CURRENCY_SIGNS: Record<string, string> = { $: 'USD', '\u20ac': 'EUR', '\u00a3': 'GBP', '\u00a5': 'JPY', '\u20b9': 'INR', '\u20a9': 'KRW' };

const CURRENCY_WORDS: [RegExp, string][] = [
  [/^euros?$/i, '\u20ac'], [/^(?:dollars?|bucks)$/i, '$'], [/^(?:pounds?|quid)$/i, '\u00a3'], [/^yen$/i, '\u00a5'], [/^rupees?$/i, '\u20b9'], [/^won$/i, '\u20a9']
];
const signOf = (word: string): string => CURRENCY_WORDS.find(([re]) => re.test(word))![1];
/** "42 euros" as "€42": the amount readers know signs and codes. A pound of apples is left alone. */
export const signedAmounts = (text: string): string =>
  text.replace(/(\d[\d.,]*(?:\s?k)?)\s*(euros?|dollars?|bucks|pounds?|quid|yen|rupees?|won)\b(?!\s+of\b)/gi, (_, n: string, word: string) => `${signOf(word)}${n}`);
/** The currency an amount in the text was given in, or undefined when it does not say. A plain dollar is `$`: whose, only the person's own currency tells. */
export const currencySaid = (text: string): string | undefined => {
  const s = signedAmounts(text);
  const code = /\b(eur|usd|gbp|cad|aud|nzd|sgd|hkd|inr|jpy|chf|sek|nok|dkk)\b\s?\d|\d\s?(eur|usd|gbp|cad|aud|nzd|sgd|hkd|inr|jpy|chf|sek|nok|dkk)\b/i.exec(s);
  if (code) return (code[1] ?? code[2]).toUpperCase();
  const abroad = /\b(US|CA|C|AU|A|NZ|SG|S|HK)\$\s?\d/i.exec(s);
  if (abroad) return { US: 'USD', CA: 'CAD', C: 'CAD', AU: 'AUD', A: 'AUD', NZ: 'NZD', SG: 'SGD', S: 'SGD', HK: 'HKD' }[abroad[1].toUpperCase()];
  const sign = /([$\u20ac\u00a3\u00a5\u20b9\u20a9])\s?\d|\d\s?([$\u20ac\u00a3\u00a5\u20b9\u20a9])/.exec(s);
  const found = sign && (sign[1] ?? sign[2]);
  return !found ? undefined : found === '$' ? '$' : CURRENCY_SIGNS[found];
};

/**
 * What the currency of an amount means for a list of money. Every amount in one list is in one currency, so a list
 * with nothing in it takes the first one it is given, and after that another one is not counted as if it were the same.
 */
export const currencyFor = (d: { currency: string } | null | undefined, empty: boolean, text: string): { currency?: string; clash?: string } => {
  const said = currencySaid(text);
  if (!said || said === d?.currency || (said === '$' && /^(?:USD|CAD|AUD|NZD|SGD|HKD|MXN)$/.test(d?.currency ?? ''))) return {};
  const code = said === '$' ? 'USD' : said;
  return empty ? { currency: code } : { clash: code };
};
export const clashWords = (currency: string, clash: string): string => `This list counts in ${currency}, not ${clash}. Give the amount in ${currency}`;
export const noMoneyYet = (d: LedgerData | null | undefined): boolean => !d || (!d.tx.length && !d.bills.length && !d.budgets.length);

/** An amount in the person's currency. Whole when it is large or asked for. */
export const money = (n: number, currency: string, o: { whole?: boolean; sign?: boolean; locale?: string } = {}): string => {
  const whole = o.whole ?? Math.abs(n) >= 1000;
  try {
    return new Intl.NumberFormat(o.locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      signDisplay: o.sign ? 'exceptZero' : 'auto',
      ...(whole ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {})
    }).format(whole ? Math.round(n) : n);
  } catch {
    return `${n.toFixed(whole ? 0 : 2)} ${currency}`;
  }
};

export interface QuickMoney { amount: number; payee: string; category: string; date: string; dated: boolean }

/** "12.50 coffee", "rent 1450 on Dec 1", "+2000 salary": read before it is added, so the person sees what it became. */
export const parseQuickMoney = (text: string, o: { today: string; rules?: readonly MoneyRule[] }): QuickMoney | null => {
  const raw = signedAmounts(text.trim());
  if (!raw) return null;
  const date = findDate(raw, { today: o.today, lean: 'past' });
  const rest = date ? `${raw.slice(0, date.start)} ${raw.slice(date.end)}` : raw;
  const numbers = [...rest.matchAll(/(?:^|\s)([+\u2212-]?\s?(?:[a-z]{1,2}\$|[$\u20ac\u00a3\u00a5\u20b9\u20a9])?\s?\d[\d.,]*(?:\s?(?:k|eur|usd|gbp|cad|aud|nzd|sgd|hkd|inr|jpy|chf|sek|nok|dkk|[$\u20ac\u00a3]))?)(?=\s|$)/gi)];
  // The amount carries a sign or a cents part when there is a choice ("2 coffees 9.50"); otherwise the first number.
  const best = numbers.find((m) => /[$\u20ac\u00a3\u00a5\u20b9\u20a9+\u2212-]/.test(m[1])) ?? numbers.find((m) => /[.,]\d{1,2}(?!\d)/.test(m[1])) ?? numbers[0];
  if (!best) return null;
  const token = best[1].trim();
  // "2k", but not "100 sek".
  const thousands = /\d\s?k$/i.test(token);
  const value = parseAmount(thousands ? token.slice(0, -1) : token);
  if (value === null || value === 0) return null;
  const at = (best.index ?? 0) + best[0].indexOf(best[1]);
  const payee = without(rest, [{ start: at, end: at + best[1].length }]) || '';
  const label = payee ? payee[0].toUpperCase() + payee.slice(1) : 'Spending';
  const size = Math.abs(value) * (thousands ? 1000 : 1);
  const signed = /^[+]/.test(token);
  const category = categorize(payee || 'Spending', signed ? size : -size, o.rules);
  const income = signed || (category === 'Other' && /\b(?:salary|payroll|paycheck|wages|refund|cashback|dividend)\b/i.test(payee));
  return {
    amount: income ? size : -size,
    payee: label.slice(0, 80),
    category: income && (category === 'Other' || /\b(?:salary|payroll|paycheck|wages)\b/i.test(payee)) ? 'Income' : category,
    date: date && date.day <= addDays(o.today, 31) ? date.day : o.today,
    dated: !!date
  };
};

const isSpend = (t: MoneyTx) => t.category !== 'Transfers' && t.category !== 'Income';
const cents = (n: number) => Math.round(n * 100) / 100;

export interface CategorySpend { category: string; spent: number; limit?: number; count: number; share: number }
export interface MonthView {
  month: string;
  spent: number;
  income: number;
  /** The total limit, or the sum of category limits when only those are set. */
  limit?: number;
  left?: number;
  categories: CategorySpend[];
  /** Spent on each day of the month, 1st first. */
  daily: number[];
  /** Day of the month today, or the last day for a past month. */
  day: number;
  days: number;
  /** Spent by the same day last month; undefined when last month has no rows. */
  lastMonthByNow?: number;
  count: number;
}

export const monthView = (d: LedgerData, month: string, today: string): MonthView => {
  const rows = d.tx.filter((t) => t.date.startsWith(month));
  const days = daysInMonth(month);
  const daily = Array.from({ length: days }, () => 0);
  const by = new Map<string, { spent: number; count: number }>();
  let spent = 0;
  let income = 0;
  for (const t of rows) {
    if (t.category === 'Income') income += t.amount;
    if (!isSpend(t)) continue;
    spent -= t.amount;
    daily[Number(t.date.slice(8)) - 1] -= t.amount;
    const c = by.get(t.category) ?? { spent: 0, count: 0 };
    by.set(t.category, { spent: c.spent - t.amount, count: c.count + 1 });
  }
  const limits = new Map(d.budgets.filter((b) => b.limit > 0).map((b) => [b.category, b.limit]));
  const total = limits.get(TOTAL_BUDGET);
  const summed = [...limits].filter(([c]) => c !== TOTAL_BUDGET).reduce((s, [, l]) => s + l, 0);
  const limit = total ?? (summed || undefined);
  for (const c of limits.keys()) if (c !== TOTAL_BUDGET && !by.has(c)) by.set(c, { spent: 0, count: 0 });
  const categories = [...by]
    .map(([category, c]) => ({ category, spent: cents(c.spent), count: c.count, limit: limits.get(category), share: spent > 0 ? Math.max(0, c.spent) / spent : 0 }))
    .filter((c) => c.count || c.limit)
    .sort((a, b) => b.spent - a.spent || a.category.localeCompare(b.category));
  const current = monthOf(today) === month;
  const day = current ? Number(today.slice(8)) : days;
  const prev = addMonths(month, -1);
  const before = d.tx.filter((t) => t.date.startsWith(prev) && isSpend(t));
  const lastMonthByNow = before.length ? cents(-before.filter((t) => Number(t.date.slice(8)) <= day).reduce((s, t) => s + t.amount, 0)) : undefined;
  return {
    month, spent: cents(spent), income: cents(income), limit, left: limit === undefined ? undefined : cents(limit - spent),
    categories, daily: daily.map(cents), day, days, lastMonthByNow, count: rows.length
  };
};

export type Cadence = 'week' | 'fortnight' | 'month' | 'quarter' | 'year';
export const CADENCE_WORDS: Record<Cadence, string> = { week: 'every week', fortnight: 'every 2 weeks', month: 'monthly', quarter: 'every 3 months', year: 'yearly' };
export interface Recurring {
  key: string;
  payee: string;
  /** The latest charge, as a positive number. */
  amount: number;
  every: Cadence;
  last?: string;
  next: string;
  perMonth: number;
  category: string;
  /** The charge before the latest, when it was a different amount. */
  was?: number;
  /** Typed by the person rather than found in their rows. */
  billId?: string;
}

const cadenceOf = (gap: number): Cadence | null =>
  gap >= 6 && gap <= 8 ? 'week' : gap >= 13 && gap <= 16 ? 'fortnight' : gap >= 26 && gap <= 35 ? 'month' : gap >= 84 && gap <= 98 ? 'quarter' : gap >= 350 && gap <= 380 ? 'year' : null;
const PER_MONTH: Record<Cadence, number> = { week: 52 / 12, fortnight: 26 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 };
const after = (day: string, every: Cadence, anchor: number): string =>
  every === 'week' ? addDays(day, 7) : every === 'fortnight' ? addDays(day, 14) : sameDayMonths(day, every === 'month' ? 1 : every === 'quarter' ? 3 : 12, anchor);
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const BILL_WORDS = new Set(['Subscriptions', 'Housing', 'Bills']);

/** Charges that come back on a rhythm: three in a row about as far apart (two for rent, bills and subscriptions). */
export const recurringCharges = (d: LedgerData, today: string): Recurring[] => {
  const hidden = new Set(d.notBills.map((n) => n.match));
  const groups = new Map<string, MoneyTx[]>();
  for (const t of d.tx) {
    if (t.amount >= 0 || !isSpend(t)) continue;
    const key = payeeKey(t.payee);
    if (!key || hidden.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out: Recurring[] = [];
  for (const [key, all] of groups) {
    const rows = [...all].sort((a, b) => a.date.localeCompare(b.date));
    const latest = rows[rows.length - 1];
    if (rows.length < (BILL_WORDS.has(latest.category) ? 2 : 3)) continue;
    const gaps = rows.slice(1).map((r, i) => daysBetween(rows[i].date, r.date));
    const every = cadenceOf(median(gaps));
    if (!every || gaps.filter((g) => cadenceOf(g) === every).length < gaps.length * 0.7) continue;
    const sizes = rows.map((r) => -r.amount);
    const typical = median(sizes);
    // A coffee shop visited weekly is not a bill: the amount has to repeat too.
    if (sizes.filter((s) => Math.abs(s - typical) <= typical * 0.2).length < sizes.length * 0.7) continue;
    const anchor = Math.max(...rows.slice(-3).map((r) => Number(r.date.slice(8))));
    const next = after(latest.date, every, every === 'week' || every === 'fortnight' ? 0 : anchor);
    // Well past due and never seen again: it ended.
    if (daysBetween(next, today) > 12) continue;
    const amount = -latest.amount;
    const before = sizes[sizes.length - 2];
    out.push({ key, payee: latest.payee, amount, every, last: latest.date, next, perMonth: cents(amount * PER_MONTH[every]), category: latest.category, ...(Math.abs(before - amount) >= 0.01 ? { was: before } : {}) });
  }
  const seen = new Set(out.map((r) => r.key));
  for (const b of d.bills) {
    const key = payeeKey(b.payee);
    if (seen.has(key)) continue;
    const every: Cadence = b.every;
    let next = b.next;
    for (let i = 0; next < today && i < 600; i++) next = after(next, every, Number(b.next.slice(8)));
    out.push({ key, payee: b.payee, amount: b.amount, every, next, perMonth: cents(b.amount * PER_MONTH[every]), category: categorize(b.payee, -b.amount, d.rules), billId: b.id });
  }
  return out.sort((a, b) => b.perMonth - a.perMonth);
};

/** Charges expected from today on, soonest first. One already due but not seen yet is kept and dated as it is. */
export const upcomingCharges = (d: LedgerData, today: string, days = 30): Recurring[] =>
  recurringCharges(d, today)
    .flatMap((r) => {
      const list: Recurring[] = [];
      let next = r.next;
      for (let i = 0; i < 6 && next <= addDays(today, days); i++) {
        list.push({ ...r, next });
        next = after(next, r.every, Number(next.slice(8)));
      }
      return list;
    })
    .sort((a, b) => a.next.localeCompare(b.next));

/** "rent 1450 on the 1st", "Netflix 15.49 monthly from Jan 3". */
export const parseQuickBill = (text: string, today: string): { payee: string; amount: number; every: BillEvery; next: string } | null => {
  let s = text;
  let every: BillEvery = 'month';
  const word = /\b(?:(?:every|each|per|an?)\s+)?(week(?:ly)?|month(?:ly)?|year(?:ly)?|annual(?:ly)?)\b/i.exec(s);
  if (word) {
    every = /^w/i.test(word[1]) ? 'week' : /^m/i.test(word[1]) ? 'month' : 'year';
    s = s.replace(word[0], ' ');
  }
  const nth = /\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i.exec(s);
  let next: string | null = null;
  if (nth && !findDate(s, { today })) {
    const d = Number(nth[1]);
    if (d < 1 || d > 31) return null;
    const here = `${monthOf(today)}-01`;
    next = sameDayMonths(here, 0, d);
    if (next < today) next = sameDayMonths(here, 1, d);
    s = s.replace(nth[0], ' ');
  }
  const quick = parseQuickMoney(s, { today });
  if (!quick || quick.payee === 'Spending') return null;
  if (!next) {
    const found = findDate(s, { today, lean: 'future' });
    next = found?.day ?? today;
  }
  return { payee: without(quick.payee, []).replace(/\s+(?:from|on|every)$/i, ''), amount: Math.abs(quick.amount), every, next };
};

/** A monthly limit for one category or for everything. Nothing or less takes it away. */
export const setLimit = (d: LedgerData, category: string, limit: number): LedgerData => ({
  ...d, budgets: limit > 0 ? [...d.budgets.filter((b) => b.category !== category), { id: category, category, limit }] : d.budgets.filter((b) => b.category !== category)
});

/** Budget lines at 80% or more of their limit, worst first. */
export const nearLimit = (v: MonthView): CategorySpend[] => v.categories.filter((c) => c.limit && c.spent >= c.limit * 0.8).sort((a, b) => b.spent / (b.limit ?? 1) - a.spent / (a.limit ?? 1));

/** Every month that has rows, newest first, always with the current one. */
export const monthsIn = (d: LedgerData, today: string): string[] => [...new Set([monthOf(today), ...d.tx.map((t) => monthOf(t.date))])].sort().reverse();
export const newestDay = (d: LedgerData): string | null => d.tx.reduce<string | null>((m, t) => (!m || t.date > m ? t.date : m), null);
export const todayOf = (now: Date): string => dayOf(now);
export const isWeekend = (day: string): boolean => [0, 6].includes(atNoon(day).getDay());
