// A bank or card export, read on the device. Every row is either kept or listed with the reason it was not.
import { deviceOrder, findDate, makeDay, monthIndex, shortDay } from '../data/dates.js';
import { categorize, cleanPayee, parseAmount, money } from '../data/money.js';
import { MAX_LEDGER_ROWS, type LedgerData, type MoneyRule, type MoneyTx } from '../data/types.js';
import { readTable, type Table } from './csv.js';
import { hashId, type ColumnMap, type ColumnRole, type ImportResult, type ReadContext, type Skipped } from './types.js';

const HEADERS: [ColumnRole, RegExp][] = [
  ['date', /^(?:transaction |trans\.? |trans |posting |posted |post |booking |value |effective |purchase )?date(?: posted| of transaction| processed)?$|^(?:buchungstag|valuta|datum|fecha|data|date op[e\u00e9]ration|completed date|started date|time|when)$/i],
  ['debit', /^(?:debit(?:s| amount)?|withdrawals?(?: amount)?|money out|paid out|amount debit|out|d[e\u00e9]bit|soll|charges?)$/i],
  ['credit', /^(?:credit(?:s| amount)?|deposits?(?: amount)?|money in|paid in|amount credit|in|cr[e\u00e9]dit|haben|payments?)$/i],
  ['amount', /^(?:amount|transaction amount|amt|value|sum|betrag|montant|importe|importo|amount \(.*\)|net|billing amount|total|umsatz)$/i],
  ['payee', /^(?:description|payee|merchant(?: name)?|name|details?|transaction(?: details| description)?|narrative|memo|counter ?party|beneficiary|original description|empf[a\u00e4]nger|libell[e\u00e9]|concepto|verwendungszweck|reference|statement description|particulars|to\/from)$/i],
  ['type', /^(?:type|transaction type|debit\/credit|dr\/cr|cr\/dr|credit debit indicator|credit\/debit|d\/c|direction|details type)$/i],
  ['category', /^(?:category|categories|spending category|kategorie|cat[e\u00e9]gorie)$/i],
  ['note', /^(?:notes?|memo|comment|reference)$/i]
];
const roleOf = (h: string): ColumnRole | null => HEADERS.find(([, re]) => re.test(h.replace(/\s+/g, ' ').trim()))?.[0] ?? null;

const mapHeader = (header: string[]): ColumnMap => {
  const map: ColumnMap = {};
  header.forEach((h, i) => {
    const role = roleOf(h);
    if (role && map[role] === undefined) map[role] = i;
    // "Transaction Date" and "Post Date": the day it happened is the one people remember, and it comes first.
    else if (role === 'payee' && /^(?:description|merchant|payee)/i.test(h) && !/^(?:description|merchant|payee)/i.test(header[map.payee ?? 0])) map.payee = i;
    else if (role === 'payee' && map.note === undefined && /memo|reference|narrative/i.test(h)) map.note = i;
  });
  // "Details,Posting Date,Description,Amount,Type": Details holds DEBIT or CREDIT there.
  if (map.note !== undefined && map.note === map.payee) delete map.note;
  return map;
};
const isBankHeader = (cells: string[]): boolean => {
  const m = mapHeader(cells);
  return m.date !== undefined && (m.amount !== undefined || m.debit !== undefined || m.credit !== undefined) && cells.every((c) => parseAmount(c) === null || c === '');
};

/** 2026-12-03, 12/03/2026, 3.12.26, 03-Dec-26, 20261203, with or without a time after it. */
export const parseBankDate = (raw: string, order: 'mdy' | 'dmy'): string | null => {
  const s = raw.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return makeDay(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [a, b] = [+m[1], +m[2]];
    if (a > 12) return makeDay(y, b, a);
    if (b > 12) return makeDay(y, a, b);
    return order === 'dmy' ? makeDay(y, b, a) : makeDay(y, a, b);
  }
  m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})\.?[-\s,]+(\d{4}|\d{2})$/.exec(s);
  if (m && monthIndex(m[2]) >= 0) return makeDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], monthIndex(m[2]) + 1, +m[1]);
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m && monthIndex(m[1]) >= 0) return makeDay(+m[3], monthIndex(m[1]) + 1, +m[2]);
  return null;
};
const isDateCell = (s: string) => parseBankDate(s, 'mdy') !== null || parseBankDate(s, 'dmy') !== null;

/** Which part is the day, from any value over 12. 'ask' when nothing in the file says. */
export const dateOrder = (cells: readonly string[]): 'mdy' | 'dmy' | 'ask' | 'none' => {
  let mdy = 0;
  let dmy = 0;
  let numeric = 0;
  for (const c of cells) {
    const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](?:\d{4}|\d{2})/.exec(c);
    if (!m) continue;
    numeric++;
    if (+m[1] > 12) dmy++;
    else if (+m[2] > 12) mdy++;
  }
  if (!numeric) return 'none';
  if (dmy > mdy) return 'dmy';
  if (mdy > dmy) return 'mdy';
  // Exports run in order: if one reading is sorted and spans less, that is the one, but it is still worth asking.
  return 'ask';
};

/** A file with no header: find the date, the amount and the longest text by what the cells hold. */
const guessColumns = (t: Table): ColumnMap => {
  const width = Math.max(...t.rows.slice(0, 50).map((r) => r.cells.length));
  const stat = Array.from({ length: width }, (_, i) => {
    const cells = t.rows.slice(0, 50).map((r) => r.cells[i] ?? '').filter(Boolean);
    const n = cells.length || 1;
    return {
      i,
      date: cells.filter(isDateCell).length / n,
      amount: cells.filter((c) => /[.,]\d{2}\)?-?$/.test(c) && parseAmount(c) !== null).length / n,
      text: cells.filter((c) => /[A-Za-z]{3}/.test(c) && !isDateCell(c)).reduce((s, c) => s + Math.min(40, c.length), 0) / n
    };
  });
  const top = (k: 'date' | 'amount' | 'text', min: number) => {
    const b = stat.reduce((a, x) => (x[k] > a[k] ? x : a), stat[0]);
    return b && b[k] >= min ? b.i : undefined;
  };
  const map: ColumnMap = { date: top('date', 0.5), amount: top('amount', 0.5), payee: top('text', 3) };
  return Object.fromEntries(Object.entries(map).filter(([, v]) => v !== undefined)) as ColumnMap;
};

export const looksLikeBank = (text: string): number => {
  const t = readTable(text, isBankHeader);
  if (!t) return 0;
  if (t.header) return 0.95;
  const m = guessColumns(t);
  return m.date !== undefined && m.amount !== undefined && t.rows.length > 1 ? 0.7 : 0;
};

const MONEY_IN = /^(?:cr|credit|c|in|deposit|money in|received|refund)$/i;
const MONEY_OUT = /^(?:dr|debit|d|out|withdrawal|purchase|sale|payment|money out|fee|check|cheque|pos|dd|so|bp|cpt|deb)$/i;

const CATEGORY_ALIASES: [RegExp, string][] = [
  [/grocer|supermarket/i, 'Groceries'], [/restaurant|dining|food & drink|food and drink|eating out|cafe|coffee/i, 'Eating out'], [/gas|fuel|auto|transport|taxi|parking|transit/i, 'Transport'],
  [/rent|mortgage|housing|home$/i, 'Housing'], [/bills?|utilit|insurance|phone|internet/i, 'Bills'], [/subscription|streaming/i, 'Subscriptions'], [/health|medical|pharmacy|personal care/i, 'Health'],
  [/entertainment|leisure|fun/i, 'Fun'], [/travel|hotel|airline|holiday/i, 'Travel'], [/education|school/i, 'Education'], [/shopping|merchandise|clothing/i, 'Shopping'], [/income|payroll|salary/i, 'Income'], [/transfer|payment/i, 'Transfers']
];

export const readBank = (text: string, ctx: ReadContext): ImportResult<'ledger'> | null => {
  const table = readTable(text, isBankHeader);
  if (!table || !table.rows.length) return null;
  const ledger = (ctx.current ?? null) as LedgerData | null;
  const rules: readonly MoneyRule[] = ledger?.rules ?? [];
  const currency = ledger?.currency ?? ctx.currency;
  const map: ColumnMap = ctx.choices?.columns ?? (table.header ? mapHeader(table.header) : guessColumns(table));
  const width = Math.max(table.header?.length ?? 0, ...table.rows.slice(0, 50).map((r) => r.cells.length));
  const header = table.header ?? Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const cell = (r: { cells: string[] }, role: ColumnRole) => (map[role] === undefined ? '' : (r.cells[map[role]!] ?? ''));

  const dates = table.rows.map((r) => cell(r, 'date'));
  const found = dateOrder(dates);
  // Not settled by the file: start with day first for dates written with dots, else the way this device writes them.
  const order = ctx.choices?.order ?? (found === 'dmy' || found === 'mdy' ? found : dates.some((d) => /^\s*\d{1,2}\.\d{1,2}\./.test(d)) ? 'dmy' : deviceOrder());
  const amounts = table.rows.flatMap((r) => [cell(r, 'amount'), cell(r, 'debit'), cell(r, 'credit')]).filter(Boolean);
  // One value like "12,50" or "1.234,56" settles how the whole file writes decimals.
  const decimalComma = amounts.some((a) => /\d,\d{1,2}\D*$/.test(a)) && !amounts.some((a) => /\d\.\d{1,2}\D*$/.test(a));

  const skipped: Skipped[] = [];
  const kept: { date: string; amount: number; payee: string; raw: string; category?: string }[] = [];
  let typed = 0;
  for (const r of table.rows) {
    const line = r.cells.filter(Boolean).join('  ').slice(0, 120);
    const skip = (why: string) => skipped.push({ line: r.line, text: line, why });
    const rawDate = cell(r, 'date');
    const rawPayee = cell(r, 'payee') || cell(r, 'note');
    if (/^(?:total|subtotal|(?:opening|closing|starting|ending|beginning) balance|balance (?:brought|carried)|sum)\b/i.test(rawPayee) || /^(?:total|subtotal|.*balance)\b/i.test(rawDate)) {
      skip('A total or a balance, not a payment');
      continue;
    }
    if (/^pending$/i.test(rawDate) || r.cells.some((c) => /^pending$/i.test(c))) {
      skip('Still pending at the bank');
      continue;
    }
    if (r.cells.some((c) => /^(?:reverted|reversed|declined|failed|cancell?ed)$/i.test(c.trim()))) {
      skip('This payment did not go through');
      continue;
    }
    const date = parseBankDate(rawDate, order) ?? (rawDate && /[A-Za-z]/.test(rawDate) ? (findDate(rawDate, { today: ctx.today, lean: 'past', order })?.day ?? null) : null);
    if (!date) {
      skip(rawDate ? 'No date we could read' : 'No date');
      continue;
    }
    let amount: number | null = null;
    if (map.debit !== undefined || map.credit !== undefined) {
      const out = parseAmount(cell(r, 'debit'), decimalComma);
      const into = parseAmount(cell(r, 'credit'), decimalComma);
      if (out) amount = -Math.abs(out);
      else if (into) amount = Math.abs(into);
      else if (map.amount !== undefined) amount = parseAmount(cell(r, 'amount'), decimalComma);
    } else {
      amount = parseAmount(cell(r, 'amount'), decimalComma);
      const type = cell(r, 'type').trim();
      if (amount !== null && amount > 0 && MONEY_OUT.test(type) && !MONEY_IN.test(type)) {
        amount = -amount;
        typed++;
      } else if (amount !== null && MONEY_IN.test(type)) {
        typed++;
      }
    }
    if (amount === null) {
      skip('No amount we could read');
      continue;
    }
    if (amount === 0) {
      skip('The amount is zero');
      continue;
    }
    const payee = cleanPayee(rawPayee) || 'No name';
    const theirs = cell(r, 'category');
    kept.push({ date, amount, payee, raw: rawPayee, category: theirs ? CATEGORY_ALIASES.find(([re]) => re.test(theirs))?.[1] : undefined });
  }
  if (!kept.length && !skipped.length) return null;

  // Card statements often write purchases as positive numbers. Money mostly going "in" is the sign of one.
  const positive = kept.filter((k) => k.amount > 0).length;
  const oneColumn = map.debit === undefined && map.credit === undefined;
  const guessFlip = oneColumn && !typed && kept.length >= 3 && positive / kept.length > 0.7;
  const flip = ctx.choices?.flip ?? guessFlip;
  if (flip) for (const k of kept) k.amount = -k.amount;

  const seen = new Map<string, number>();
  const tx: MoneyTx[] = kept.map((k) => {
    const same = `${k.date}|${Math.abs(k.amount).toFixed(2)}|${k.raw.toLowerCase().replace(/\s+/g, ' ')}`;
    const n = (seen.get(same) ?? 0) + 1;
    seen.set(same, n);
    const mine = categorize(k.payee, k.amount, rules);
    const byRule = rules.length > 0 && categorize(k.payee, k.amount) !== mine;
    return { id: hashId('b', `${same}|${n}`), date: k.date, amount: Math.round(k.amount * 100) / 100, payee: k.payee, category: byRule || mine !== 'Other' && mine !== 'Income' ? mine : (k.category ?? mine) };
  });
  tx.sort((a, b) => b.date.localeCompare(a.date));
  const from = tx[tx.length - 1]?.date;
  const to = tx[0]?.date;
  return {
    kind: 'ledger', format: 'bank', count: `${tx.length} ${tx.length === 1 ? 'row' : 'rows'}`,
    headings: ['Date', 'Payee', 'Category', 'Amount'],
    rows: tx.map((t) => ({ id: t.id, cells: [`${shortDay(t.date)}${t.date.slice(0, 4) === ctx.today.slice(0, 4) ? '' : ` ${t.date.slice(0, 4)}`}`, t.payee, t.category, money(t.amount, currency, { whole: false })] })),
    skipped, from, to,
    table: { header, map, roles: oneColumn && map.debit === undefined ? ['date', 'payee', 'amount'] : ['date', 'payee', 'debit', 'credit'] },
    choices: { order, flip, columns: map },
    ask: { order: found === 'ask', flip: guessFlip || (oneColumn && !typed && positive / Math.max(1, kept.length) > 0.4) },
    apply: (data, leaveOut) => {
      const have = new Set(data.tx.map((t) => t.id));
      const wanted = tx.filter((t) => !leaveOut?.has(t.id));
      const fresh = wanted.filter((t) => !have.has(t.id));
      const all = [...fresh, ...data.tx].sort((a, b) => b.date.localeCompare(a.date));
      return { data: { ...data, tx: all.slice(0, MAX_LEDGER_ROWS) }, added: fresh.length, already: wanted.length - fresh.length };
    }
  };
};
