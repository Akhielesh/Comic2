// Sentences in the board bar that write something down in the person's own data: "add 10 AAPL at 150 to my
// holdings", "spent 12.50 on coffee", "a note: call Ana". They are read here with the readers the tiles use, all of
// it or none of it, and saved on this device. None of it goes to the planner: `ownWords` finds the ones that were
// not understood, so the person is asked first.
import type { Board, BoardTile } from '../../shared/board/types';
import type { DatasetKind, DatasetShapes } from '../../shared/board/data/types';
import { TOTAL_BUDGET } from '../../shared/board/data/types';
import { PERSONAL_TILE_KINDS, personalKindOf, personalTile, viewOf } from '../../shared/board/tileKinds';
import { blankData } from '../../shared/board/data/shapes';
import { clock, dayOf, dayWords, findDate, findTime, relativeDay, without } from '../../shared/board/data/dates';
import { CADENCE_WORDS, SPENDING_CATEGORIES, clashWords, currencyFor, money, noMoneyYet, parseQuickBill, parseQuickMoney, payeeKey, setLimit, signedAmounts } from '../../shared/board/data/money';
import { otherUnit, parseCountdown, parseHabit, parseItem, parseLot, parsePoint, withPoint } from '../../shared/board/data/life';
import { parseMeal, parseShopLine, recipeFor, shopKey, withMeal } from '../../shared/board/data/kitchen';
import { minutesWords, newCard, parseQuickDeadline, parseSession, splitCard } from '../../shared/board/data/study';
import { packGroup, parseQuickExpense, parseQuickStop } from '../../shared/board/data/trip';
import { resolveKnownSymbol } from '../symbolResolve';
import { cryptoOf } from '../widgetIntent';
import { COIN_SYMBOL, cleanCommand, isCreateSentence, withoutLead } from './commandGrammar';
import { datasetReader, defaultDataset, homeCurrency, listDatasets, newRowId } from './datasets';
import { tileName } from './resolveTiles';
import { makeTile } from './tileSpecs';

export type FieldKey = 'lot' | 'spend' | 'bill' | 'limit' | 'shop' | 'meal' | 'item' | 'count' | 'note' | 'habit' | 'point' | 'due' | 'card' | 'time' | 'pack' | 'stop' | 'cost' | 'fund';

export interface Entry {
  field: FieldKey;
  /** The words for the tile's own field, as typed. */
  words: string;
  /** The trip it is for, when the sentence names one. */
  trip?: string;
  /** Money that came in. */
  income?: boolean;
}
export interface EntryPlan {
  entries: Entry[];
  /** The rest of the sentence, for the board. */
  rest: string[];
}

// ------------------------------------------------------------------ reading ----

/** What a sentence changes in the data, and how to say it. */
interface Written<K extends DatasetKind> {
  change: (d: DatasetShapes[K]) => DatasetShapes[K];
  said: string[];
  /** Already there, so left alone. */
  there: string[];
  /** The whole sentence, when "Added X to Y" is not how it is said. */
  line?: (tile: string) => string;
  noteId?: string;
}
type Reading<K extends DatasetKind> = Written<K> | { hint: string };
interface Field<K extends DatasetKind> {
  kind: K;
  tool: string;
  /** The views that show it. The first is the one a new tile gets, and it has the field to type in. */
  views: string[];
  read: (e: Entry, d: DatasetShapes[K], today: string) => Reading<K>;
}
const field = <K extends DatasetKind>(f: Field<K>): Field<DatasetKind> => f as unknown as Field<DatasetKind>;

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const TOGETHER = /\b(mac and cheese|salt and (?:pepper|vinegar)|peanut butter and jelly|fish and chips|half and half|johnson (?:and|&) johnson|bits and bobs|barnes and noble|procter and gamble|ham and cheese|rice and beans|sweet and sour|black and white|odds and ends)\b/gi;
const JOIN = '\u0001';
/** The comma of "42,50" and "1,200" is part of the number. */
const COMMA = '\u0002';
/** "eggs, milk and bread" in its parts. `commas`: only a comma parts it, since "call Ana and pay rent" is one thing to do. */
const partsOf = (words: string, commas = false): string[] => {
  const s = words.replace(TOGETHER, (m) => m.replace(/ and /i, JOIN)).replace(/(\d),(?=\d)/g, `$1${COMMA}`);
  return s
    .split(commas && !/,/.test(s) ? /\s*[;\n]\s*/ : /\s*[,;\n]\s*(?:and\s+)?/)
    .flatMap((p) => (commas ? [p] : p.split(/\s+(?:and|plus|&)\s+/i)))
    .map((p) => p.replace(new RegExp(JOIN, 'g'), ' and ').replace(new RegExp(COMMA, 'g'), ',').trim())
    .filter(Boolean);
};
/** Every part of a list read on its own, or the words as one thing when that is how they read. */
const each = <T>(words: string, read: (part: string) => T | null, commas = false): T[] | null => {
  const parts = partsOf(words, commas);
  const all = parts.map(read);
  if (all.length && all.every((x) => x !== null)) return all as T[];
  const one = read(words);
  return one === null ? null : [one];
};
const on = (day: string, today: string) => (day === today ? '' : `, ${dayWords(day, today)}`);

/** What was saved, to the cent: a receipt does not round 1,200.50 to 1,201. */
const exact = (n: number, currency: string, o: { sign?: boolean } = {}): string => money(n, currency, { ...o, ...(Number.isInteger(n) ? {} : { whole: false }) });

const readLot = (part: string, today: string): { symbol: string; shares: number; costPerShare?: number; date?: string } | null => {
  let s = signedAmounts(part);
  const date = findDate(s, { today, lean: 'past' });
  if (date) s = without(s, [date]);
  let price = '';
  s = s.replace(/\s*(?:\bat\b|@)\s*((?:[a-z]{1,2}\$|[$\u20ac\u00a3\u00a5\u20b9\u20a9])?\s?\d[\d.,]*)\s*(?:each|apiece|a\s+share|per\s+share)?(?=\s|$)/i, (_, p: string) => {
    price = p.replace(/[^\d.,]/g, '').replace(/,(?=\d{3}\b)/g, '');
    return ' ';
  });
  s = s.replace(/\bshares?\b(?:\s+(?:of|in)\b)?/gi, ' ').replace(/\s+/g, ' ').trim();
  // The way the tile's own field takes it: "AAPL 10 150".
  if (!price && /^[A-Za-z][A-Za-z.^-]{0,9}\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/.test(s)) return parseLot(s);
  const m = /^(\d[\d.,]*)\s+(.+)$/.exec(s) ?? /^(.+?)\s+(\d[\d.,]*)$/.exec(s);
  if (!m) return null;
  const [count, name] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  const known = resolveKnownSymbol(name) ?? resolveKnownSymbol(name.toUpperCase());
  const coin = cryptoOf(name);
  const symbol = known?.symbol ?? (coin && COIN_SYMBOL[coin.coin]) ?? (/^[A-Za-z][A-Za-z.^-]{0,9}$/.test(name) && (name === name.toUpperCase() || name.length <= 4) ? name : null);
  if (!symbol || !/^(?:\d+|\d*\.\d+)$/.test(count.replace(/,(?=\d{3}\b)/g, '')) || (price && !(Number(price) > 0))) return null;
  // A symbol the holdings field would not take back is not one ("^GSPC").
  const lot = parseLot(`${count} ${symbol}${price ? ` @ ${price}` : ''}`);
  return lot && lot.symbol === symbol.toUpperCase() ? { ...lot, ...(date ? { date: date.day } : {}) } : null;
};

const PAYEE_LEAD = /^(?:(?:for|on|at|to|from|the|a|an|my)\s+)+/i;
const readSpend = (part: string, income: boolean | undefined, d: DatasetShapes['ledger'], today: string) => {
  const q = parseQuickMoney(part, { today, rules: d.rules });
  if (!q) return null;
  const whole = without(signedAmounts(part), [findDate(signedAmounts(part), { today, lean: 'past' })]);
  const named = q.payee.replace(PAYEE_LEAD, '');
  const payee = income && (!named || named === 'Spending') ? 'Income' : upper(named || 'Spending');
  const amount = income ? Math.abs(q.amount) : q.amount;
  return { date: q.date, amount, payee, category: income ? 'Income' : q.category, ...(whole.length > 90 ? { note: part.slice(0, 500) } : {}) };
};

const TIMES: Record<number, string> = { 1: 'once a week', 2: 'twice a week', 7: 'every day' };
const OTHER_CADENCE = /\b(?:fortnight(?:ly)?|bi-?(?:weekly|monthly|annual(?:ly)?)|quarter(?:ly)?|half[- ]yearly|daily|every\s+(?:\d+|two|three|four|six|other|few|day)\b|twice|(?:a|per|each)\s+day)\b/i;
const shortNote = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return `\u201c${line.length > 60 ? `${line.slice(0, 57).trimEnd()}...` : line}\u201d`;
};
const clash = (d: { currency: string }, empty: boolean, words: string): { currency?: string } | { hint: string } => {
  const c = currencyFor(d, empty, words);
  return c.clash ? { hint: clashWords(d.currency, c.clash) } : c.currency ? { currency: c.currency } : {};
};

const FIELDS: Record<FieldKey, Field<DatasetKind>> = {
  lot: field<'holdings'>({
    kind: 'holdings', tool: 'my_holdings', views: ['summary', 'lots'],
    read: (e, d, today) => {
      const cur = clash(d, !d.lots.length, e.words);
      if ('hint' in cur) return cur;
      const lots = each(e.words, (p) => readLot(p, today));
      if (!lots) return { hint: 'Give the shares and the symbol, like 10 AAPL at 150' };
      const rows = lots.map((l) => ({ id: newRowId('l'), ...l }));
      return { change: (x) => ({ ...x, ...cur, lots: [...x.lots, ...rows] }), said: lots.map((l) => `${l.shares} ${l.symbol}${l.costPerShare !== undefined ? ` at ${l.costPerShare}` : ''}`), there: [] };
    }
  }),
  spend: field<'ledger'>({
    kind: 'ledger', tool: 'my_money', views: ['month', 'activity', 'categories'],
    read: (e, d, today) => {
      const cur = clash(d, noMoneyYet(d), e.words);
      if ('hint' in cur) return cur;
      const spent = each(e.words, (p) => readSpend(p, e.income, d, today));
      if (!spent) return { hint: 'Give the amount too, like 12.50 coffee' };
      const rows = spent.map((t) => ({ id: newRowId('t'), ...t }));
      return { change: (x) => ({ ...x, ...cur, tx: [...rows, ...x.tx] }), said: spent.map((t) => `${t.payee}, ${exact(Math.abs(t.amount), cur.currency ?? d.currency, { sign: t.amount > 0 })}${on(t.date, today)}`), there: [] };
    }
  }),
  bill: field<'ledger'>({
    kind: 'ledger', tool: 'my_money', views: ['upcoming', 'recurring'],
    read: (e, d, today) => {
      if (OTHER_CADENCE.test(e.words)) return { hint: 'A bill here repeats every week, month or year. Give one of those' };
      const cur = clash(d, noMoneyYet(d), e.words);
      if ('hint' in cur) return cur;
      // "my rent of 1450" is the rent.
      const bills = each(e.words, (p) => parseQuickBill(p.replace(/^(?:my|our|the|an?)\s+/i, '').replace(/\s+(?:of|for|is|at)\s+(?=\S?\d)/i, ' '), today));
      if (!bills) return { hint: 'Name it and give the amount, like Rent 1450 on the 1st' };
      const known = (b: (typeof bills)[number]) => d.bills.some((x) => payeeKey(x.payee) === payeeKey(b.payee) && x.amount === b.amount && x.every === b.every);
      const rows = bills.filter((b) => !known(b)).map((b) => ({ id: newRowId('b'), ...b }));
      return {
        change: (x) => ({ ...x, ...cur, bills: [...x.bills, ...rows] }),
        said: rows.map((b) => `${b.payee}, ${exact(b.amount, cur.currency ?? d.currency)} ${CADENCE_WORDS[b.every]}, next ${dayWords(b.next, today)}`),
        there: bills.filter(known).map((b) => b.payee)
      };
    }
  }),
  limit: field<'ledger'>({
    kind: 'ledger', tool: 'my_money', views: ['month'],
    read: (e, d, today) => {
      const cur = clash(d, noMoneyYet(d), e.words);
      if ('hint' in cur) return cur;
      const category = limitCategory(e.words);
      const amount = Math.abs(parseQuickMoney(e.words, { today })?.amount ?? 0);
      if (!amount) return { hint: 'Give the amount for the month, like 2000' };
      const words = exact(amount, cur.currency ?? d.currency);
      if (d.budgets.some((b) => b.category === category && b.limit === amount)) return { change: (x) => x, said: [], there: [category === TOTAL_BUDGET ? `A monthly limit of ${words}` : `${words} a month for ${category}`] };
      return { change: (x) => ({ ...setLimit(x, category, amount), ...cur }), said: [words], there: [], line: (tile) => (category === TOTAL_BUDGET ? `Set the monthly limit to ${words} on ${tile}` : `Set the monthly limit for ${category} to ${words} on ${tile}`) };
    }
  }),
  shop: field<'kitchen'>({
    kind: 'kitchen', tool: 'my_kitchen', views: ['shopping'],
    read: (e, d) => {
      const lines = each(e.words, (p) => parseShopLine(p.replace(/^(?:some|a|an|the|more)\s+/i, '')));
      if (!lines) return { hint: 'Type one thing to buy, like 2 lemons' };
      const have = new Set(d.shopping.filter((s) => !s.done).map((s) => shopKey(s.item)));
      const fresh = lines.filter((l) => !have.has(shopKey(l.item)));
      const rows = fresh.map((l) => ({ id: newRowId('s'), done: false, ...l }));
      return { change: (x) => ({ ...x, shopping: [...x.shopping, ...rows] }), said: fresh.map((l) => (l.qty ? `${l.qty} ${l.item}` : l.item)), there: lines.filter((l) => !fresh.includes(l)).map((l) => l.item) };
    }
  }),
  meal: field<'kitchen'>({
    kind: 'kitchen', tool: 'my_kitchen', views: ['week'],
    read: (e, d, today) => {
      const parts = partsOf(e.words);
      // "Tacos friday and soup saturday" is two dinners; "fish and chips friday" is one.
      const meals = (parts.length > 1 && parts.every((p) => findDate(p, { today, lean: 'future' })) ? parts : [e.words]).map((p) => parseMeal(p, today));
      if (!meals.every((m) => m)) return { hint: 'Say what you are eating, like tacos friday' };
      const rows = meals.map((m) => {
        const recipe = recipeFor(d, m!.text);
        return { id: newRowId('m'), date: m!.date, meal: m!.meal, ...(recipe ? { recipeId: recipe.id } : { text: m!.text }) };
      });
      const nameOf = (m: { text?: string; recipeId?: string }) => d.recipes.find((r) => r.id === m.recipeId)?.title ?? m.text ?? '';
      return {
        change: (x) => rows.reduce(withMeal, x),
        said: rows.map((m) => {
          const was = d.plan.find((p) => p.date === m.date && p.meal === m.meal);
          return `${nameOf(m)}, ${m.meal} ${dayWords(m.date, today)}${was && nameOf(was) ? ` in place of ${nameOf(was)}` : ''}`;
        }),
        there: []
      };
    }
  }),
  item: field<'pad'>({
    kind: 'pad', tool: 'my_pad', views: ['checklist'],
    read: (e, d, today) => {
      const items = each(e.words, (p) => parseItem(p, today), true);
      if (!items) return { hint: 'Type one thing to do' };
      const known = (i: { text: string }) => d.checklist.some((c) => !c.done && same(c.text, i.text));
      const fresh = items.filter((i) => !known(i));
      const rows = fresh.map((i) => ({ id: newRowId('i'), done: false, ...i }));
      return { change: (x) => ({ ...x, checklist: [...x.checklist, ...rows] }), said: fresh.map((i) => `${i.text}${i.due ? `, ${dayWords(i.due, today)}` : ''}`), there: items.filter(known).map((i) => i.text) };
    }
  }),
  count: field<'pad'>({
    kind: 'pad', tool: 'my_pad', views: ['countdown'],
    read: (e, d, today) => {
      const date = findDate(e.words, { today, lean: 'future' });
      // "Countdown to 14 March": the day is all the name it has.
      const c = parseCountdown(e.words, today) ?? (date ? { title: relativeDay(date.day, today), date: date.day } : null);
      if (!c) return { hint: 'Give it a name and a date, like Exam 14 March' };
      if (d.countdowns.some((x) => same(x.title, c.title) && x.date === c.date)) return { change: (x) => x, said: [], there: [c.title] };
      return { change: (x) => ({ ...x, countdowns: [...x.countdowns, { id: newRowId('d'), ...c }] }), said: [`${c.title}${same(c.title, relativeDay(c.date, today)) ? '' : `, ${dayWords(c.date, today)}`}${c.time ? ` ${clock(c.time)}` : ''}`], there: [] };
    }
  }),
  note: field<'pad'>({
    kind: 'pad', tool: 'my_pad', views: ['note'],
    read: (e, d) => {
      const known = d.notes.find((n) => n.text.trim() === e.words);
      if (known) return { change: (x) => x, said: [], there: ['That note'], noteId: known.id };
      const id = newRowId('n');
      return { change: (x) => ({ ...x, notes: [...x.notes, { id, text: e.words }] }), said: [shortNote(e.words)], there: [], noteId: id };
    }
  }),
  habit: field<'habits'>({
    kind: 'habits', tool: 'my_habits', views: ['today', 'streaks'],
    read: (e, d) => {
      const h = parseHabit(e.words);
      if (!h) return { hint: 'Name it, like Read 5x a week' };
      if (d.habits.some((x) => !x.archived && same(x.name, h.name))) return { change: (x) => x, said: [], there: [h.name] };
      return { change: (x) => ({ ...x, habits: [...x.habits, { id: newRowId('h'), ...h }] }), said: [`${h.name}, ${TIMES[h.perWeek] ?? `${h.perWeek} times a week`}`], there: [] };
    }
  }),
  point: field<'habits'>({
    kind: 'habits', tool: 'my_habits', views: ['trend'],
    read: (e, d, today) => {
      const p = parsePoint(e.words, d, undefined, today);
      if (!p?.name) return { hint: 'Give the number, like Weight 81.5 kg' };
      const kept = otherUnit(p);
      if (kept) return { hint: `${p.measure!.name} is kept in ${kept} here. Give it in ${kept}` };
      const made = p.measure ?? { id: newRowId('m'), name: p.name, unit: p.unit };
      const unit = p.unit || made.unit;
      const row = { id: newRowId('p'), date: p.date, value: p.value };
      return { change: (x) => withPoint(x, made, row), said: [`${made.name} ${p.value}${unit ? ` ${unit}` : ''}${on(p.date, today)}`], there: [] };
    }
  }),
  due: field<'study'>({
    kind: 'study', tool: 'my_study', views: ['deadlines', 'next'],
    read: (e, d, today) => {
      const q = parseQuickDeadline(e.words, { today, courses: d.courses });
      if (!q) return { hint: 'Name it and say when it is due, like Bio essay Friday 5pm' };
      if (d.deadlines.some((x) => !x.done && same(x.title, q.title) && x.due === q.due)) return { change: (x) => x, said: [], there: [q.title] };
      return { change: (x) => ({ ...x, deadlines: [...x.deadlines, { id: newRowId('d'), done: false, ...q }] }), said: [`${q.title}, due ${dayWords(q.due, today)}${q.time ? ` ${clock(q.time)}` : ''}${q.weight ? `, ${q.weight}%` : ''}`], there: [] };
    }
  }),
  card: field<'study'>({
    kind: 'study', tool: 'my_study', views: ['cards'],
    read: (e, _d, today) => {
      const sides = splitCard(e.words);
      if (!sides) return { hint: 'Put = between the two sides, like mitosis = cell division' };
      const card = newCard(newRowId('c'), sides[0], sides[1], today);
      const deck = newRowId('k');
      return { change: (x) => ({ ...x, decks: x.decks.length ? x.decks.map((k, i) => (i ? k : { ...k, cards: [...k.cards, card] })) : [{ id: deck, title: 'My cards', cards: [card] }] }), said: [`a card, ${sides[0]}`], there: [] };
    }
  }),
  time: field<'study'>({
    kind: 'study', tool: 'my_study', views: ['week'],
    read: (e, d, today) => {
      const date = findDate(e.words, { today, lean: 'past' });
      const t = parseSession(without(e.words, [date]), d.courses);
      if (!t) return { hint: 'Give the minutes, like 45 bio' };
      const day = date && date.day <= today ? date.day : today;
      return { change: (x) => ({ ...x, sessions: [...x.sessions, { id: newRowId('t'), date: day, ...t }] }), said: [`${minutesWords(t.minutes)}${t.label ? ` of ${t.label}` : ''}${on(day, today)}`], there: [] };
    }
  }),
  pack: field<'trip'>({
    kind: 'trip', tool: 'my_trip', views: ['packing'],
    read: (e, d) => {
      const things = each(e.words, (p) => upper(p.replace(/^(?:some|a|an|the)\s+/i, '')) || null)!;
      const known = (t: string) => d.packing.some((p) => same(p.text, t));
      const rows = things.filter((t) => !known(t)).map((text) => ({ id: newRowId('p'), text, group: packGroup(text), done: false }));
      return { change: (x) => ({ ...x, packing: [...x.packing, ...rows] }), said: rows.map((r) => r.text), there: things.filter(known) };
    }
  }),
  stop: field<'trip'>({
    kind: 'trip', tool: 'my_trip', views: ['timeline', 'bookings', 'today'],
    read: (e, d, today) => {
      const s = parseQuickStop(e.words, { today, trip: d });
      if (!s) return { hint: 'Say what it is and when, like Fri 14:00 museum' };
      return { change: (x) => ({ ...x, stops: [...x.stops, { id: newRowId('s'), ...s }].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')) }), said: [`${s.title}, ${dayWords(s.date, today)}${s.time ? ` ${clock(s.time)}` : ''}`], there: [] };
    }
  }),
  cost: field<'trip'>({
    kind: 'trip', tool: 'my_trip', views: ['budget'],
    read: (e, d, today) => {
      const cur = clash({ currency: d.homeCurrency }, false, e.words);
      if ('hint' in cur) return cur;
      const x = parseQuickExpense(signedAmounts(e.words), today);
      if (!x) return { hint: 'Give the amount too, like 18.50 dinner' };
      const row = { ...x, label: upper(x.label.replace(PAYEE_LEAD, '') || 'Spending') };
      return { change: (y) => ({ ...y, expenses: [...y.expenses, { id: newRowId('e'), ...row }] }), said: [`${row.label}, ${exact(row.amount, d.homeCurrency)}${on(row.date, today)}`], there: [] };
    }
  }),
  fund: field<'trip'>({
    kind: 'trip', tool: 'my_trip', views: ['budget'],
    read: (e, d, today) => {
      const cur = clash({ currency: d.homeCurrency }, d.budget === undefined && !d.expenses.length && d.stops.every((s) => s.cost === undefined), e.words);
      if ('hint' in cur) return cur;
      const amount = Math.abs(parseQuickMoney(e.words, { today })?.amount ?? 0);
      if (!amount) return { hint: 'Give the amount for the trip, like 2000' };
      const words = exact(amount, cur.currency ?? d.homeCurrency);
      if (d.budget === amount) return { change: (x) => x, said: [], there: [`A trip budget of ${words}`] };
      return { change: (x) => ({ ...x, budget: amount, ...(cur.currency ? { homeCurrency: cur.currency } : {}) }), said: [words], there: [], line: (tile) => `Set the trip budget to ${words} on ${tile}` };
    }
  })
};

/** "Groceries" from "300 for groceries"; the whole month when no kind of spending is named. */
const limitCategory = (words: string): string => {
  const w = ` ${words.toLowerCase().replace(/\bgrocery\b/g, 'groceries')} `;
  return SPENDING_CATEGORIES.find((c) => w.includes(` ${c.toLowerCase()} `)) ?? TOTAL_BUDGET;
};

// ------------------------------------------------------------------ where it goes ----

export interface Target {
  entry: Entry;
  kind: DatasetKind;
  /** The tile on the board that shows it. */
  tile?: BoardTile;
  /** The dataset it goes in, when there is one. */
  datasetId?: string;
  /** The tile to add when the board has none. */
  add?: ReturnType<typeof personalTile>;
}

const tripNamed = (place: string) => listDatasets('trip').find((d) => same(d.data.destination, place));

/** Which tile and which data an entry is for. Nothing is written yet. */
export const targetOf = (entry: Entry, board: Pick<Board, 'tiles'> | null): Target => {
  const f = FIELDS[entry.field];
  const views = entry.field === 'limit' && limitCategory(entry.words) !== TOTAL_BUDGET ? ['categories'] : f.views;
  const showing = (board?.tiles ?? []).filter((t) => t.tool === f.tool && views.includes(viewOf(t)!)).sort((a, b) => views.indexOf(viewOf(a)!) - views.indexOf(viewOf(b)!));
  const known = entry.trip ? tripNamed(entry.trip) : undefined;
  // A trip nobody has named yet becomes the one that is named here.
  const unnamed = entry.trip && !known ? defaultDataset('trip') : null;
  const datasetId = known?.id ?? (unnamed && !unnamed.data.destination ? unnamed.id : undefined);
  const tile = entry.trip ? showing.find((t) => datasetId && datasetReader.forTile(f.kind, t.datasetId)?.id === datasetId) : showing[0];
  const add = tile ? undefined : personalTile(f.tool, views[0], entry.trip ? { label: `${PERSONAL_TILE_KINDS[f.tool].views[views[0]].label} · ${entry.trip}` } : undefined);
  return { entry, kind: f.kind, ...(tile ? { tile } : {}), ...(add ? { add } : {}), datasetId: entry.trip ? datasetId : datasetReader.forTile(f.kind, tile?.datasetId)?.id };
};

export type EntryReading = Reading<DatasetKind>;
/** Read an entry against the data it goes in. */
export const readEntry = (t: Target): EntryReading => {
  const now = t.datasetId ? datasetReader.forTile(t.kind, t.datasetId)?.data : undefined;
  return FIELDS[t.entry.field].read(t.entry, (now ?? blankData(t.kind, homeCurrency())) as DatasetShapes[DatasetKind], dayOf(new Date()));
};

const listed = (x: string[]) => (x.length < 2 ? (x[0] ?? '') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`);
const few = (x: string[]) => (x.length > 6 ? [...x.slice(0, 5), `${x.length - 5} more`] : x);
/** "Added Milk to Shopping list. Eggs is already there". */
export const entryLine = (r: Written<DatasetKind>, tile: string): string => {
  const be = r.there.length > 1 ? 'are' : 'is';
  if (!r.said.length) return `${listed(few(r.there))} ${be} already on ${tile}`;
  const done = r.line?.(tile) ?? `Added ${listed(few(r.said))} to ${tile}`;
  return r.there.length ? `${done}. ${listed(few(r.there))} ${be} already there` : done;
};
export const notYet = (words: string, hint: string): string => `\u201c${words.length > 60 ? `${words.slice(0, 57).trimEnd()}...` : words}\u201d is not added yet. ${hint}`;

/** What the entries would do, in the words of the receipt. Nothing is written. */
export const entriesLine = (plan: EntryPlan, board: Board): string =>
  plan.entries.map((e) => {
    const t = targetOf(e, board);
    const name = tileName((t.tile ?? t.add) as BoardTile);
    const r = readEntry(t);
    return 'hint' in r ? r.hint : entryLine(r, name);
  }).join('. ');

// ------------------------------------------------------------------ recognising ----

const NOTE_WORD = '(?:(?:a|an|another|one|the|my|this|new|quick|short|little|sticky)\\s+)*(?:sticky\\s+)?notes?';
const NOTE = new RegExp(`^(?:(?:add|make|write|leave|take|create|start|put|save|keep|pin)\\s+(?:me\\s+|down\\s+)?)?${NOTE_WORD}(?:\\s+(?:to\\s+self|for\\s+myself))?(?:\\s*[:\\u2013\\u2014]\\s*|\\s+-\\s*|\\s*,\\s+|\\s+(?:that\\s+(?:says|reads)|which\\s+says|saying|reading|called|named|titled|that|with|about|for|on|of|to)\\s+(?:(?:the\\s+)?(?:words|text)\\s*:?\\s+)?)(\\S[\\s\\S]*)$`, 'i');
const NOTE_VERB = /^(?:(?:make|have|let)\s+(?:the|my)\s+note\s+(?:say|read)\s+|(?:write|jot|note|get)\s+(?:this\s+|that\s+|it\s+)?down(?:\s+that)?\s*[:,-]?\s+|(?:make|take)\s+(?:a\s+)?note\s+(?:of|that)\s+|note\s+(?:that\s+|(?=(?:my|our|the|i|we)\b))|remember\s+(?:that\s+|this\s*:?\s+|(?=(?:my|our)\b)))(\S[\s\S]*)$/i;
/** "add a note buy milk": the words follow at once. "Add a note here" and "add a note tile" ask for an empty one. */
const NOTE_PLAIN = /^(?:add|make|write|leave|take|create|save|jot)\s+(?:me\s+|down\s+)?(?:(?:a|an|another|one|new|quick|short|little|sticky)\s+)*note\s+(?!(?:here|there|too|also|again|please|now|and|or|then|as|by|from|in|inside|at|into|under|below|above|beside|next|near|after|before|tiles?|widgets?|cards?|box|blocks?|pads?|boards?|app|section|taking|taker|list)\b)(\S[\s\S]*)$/i;
/** "a note to the top", "a note on this board": where the tile goes, not what the note says. */
const PLACE = /^(?:(?:the\s+)?(?:very\s+)?(?:top|bottom|start|end|left|right|side|front|back|beginning)|(?:this|the|my)\s+(?:board|dashboard|page))\s*(?:$|of\s+(?:the|this|my)\b)/i;
/** "write call Bob on my note": the words come first. */
const ON_NOTE = /^(?:add|put|write|jot|save|stick|log)\s+(?:down\s+)?([\s\S]+?)\s+(?:to|on|onto|in|into)\s+(?:(?:my|our|the|this|a|an|new)\s+)+(?:sticky\s+)?(?:notes?|note\s*pad|scratch\s*pad)\s*[.!]?$/i;
const LATER_NOTE = new RegExp(`(?:\\s*[,;.]\\s*(?:(?:and|then)\\s+)*|\\s+(?:and|then)\\s+(?:(?:also|then)\\s+)?)(?=(?:add|write|make|leave|take)\\s+(?:(?:a|an|another|new|quick|sticky)\\s+)*note\\s*(?::|-|\\s(?:that|saying|to|about)\\s))`, 'i');

const isSection = (words: string, board: Board | null): boolean => /\bsection$/i.test(words) || !!board?.sections?.some((s) => same(s.title, words.replace(/^(?:the|my)\s+/i, '')));
const CLAUSE = 'add|remove|delete|hide|make|move|rename|swap|replace|resize|refresh|sort|group|undo|log|record|(?:i\\s+)?(?:spent|paid|bought|earned|studied|slept)|set|pin|show|track|put|write\\s+down';
const plainQuotes = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
const noteIn = (raw: string, board: Board | null): Entry | null => {
  const s = withoutLead(raw);
  // The same length, so where the note starts is where it starts in what was typed.
  const p = plainQuotes(s);
  if (/^(?:add|make|create|start)?\s*(?:a\s+)?notes?\s+(?:board|dashboard|tile|widget)\b/i.test(p)) return null;
  const first = NOTE.exec(p) ?? NOTE_VERB.exec(p) ?? NOTE_PLAIN.exec(p);
  const last = first ? null : ON_NOTE.exec(p);
  // "add gold and add call Bob to my notes" is two things.
  if (!first && (!last || new RegExp(`(?:\\band|,|;)\\s+(?:${CLAUSE})\\b`, 'i').test(last[1]))) return null;
  let text = (first ? s.slice(s.length - first[1].length) : s.slice(p.indexOf(last![1]), p.indexOf(last![1]) + last![1].length)).trim();
  if (!text || PLACE.test(text) || isSection(text, board)) return null;
  const quoted = /^["\u201c]([\s\S]+)["\u201d]$/.exec(text);
  if (quoted) text = quoted[1].trim();
  return { field: 'note', words: text };
};

const OWN = '(?:(?:my|our|the|this|a|an|new)\\s+)*';
/** What people call each list, longest first. */
const LISTS: [FieldKey, string, { income?: boolean; named?: string; mine?: boolean; any?: boolean }?][] = [
  ['pack', 'packing(?:\\s+(?:list|checklist))?'],
  ['cost', '(?:trip|travel|holiday|vacation)\\s+(?:budget|spending|expenses|costs?)'],
  ['stop', 'itinerary|bookings?|reservations?|(?:trip|travel|holiday|vacation)\\s+(?:plan|timeline|itinerary|schedule)'],
  ['stop', 'trip|holiday|vacation', { mine: true }],
  ['lot', '(?:stock\\s+|share\\s+|investment\\s+)?(?:holdings?|portfolio|investments|positions?)'],
  ['bill', '(?:(?:upcoming|monthly|recurring|regular)\\s+)*(?:bills?|subscriptions?|recurring\\s+payments?)(?:\\s+(?:list|and\\s+subscriptions))?'],
  ['spend', '(?:income|earnings)', { income: true }],
  ['spend', '(?:(?:monthly|daily|household|personal|family)\\s+)?(?:spending|expenses?|transactions?|purchases|payments|ledger)(?:\\s+(?:list|log|tracker|this\\s+month))?'],
  ['shop', '(?:weekly\\s+)?(?:(?:shopping|grocery|groceries)(?:\\s+list)?)'],
  ['meal', '(?:weekly\\s+)?(?:(?:meal|dinner|lunch)\\s*(?:plan|planner|menu)|meals(?:\\s+(?:this\\s+week|list))?|menu)'],
  ['item', '(?:check\\s*-?\\s*list|to\\s*-?\\s*do(?:\\s*-?\\s*s)?(?:\\s+list)?|tasks?(?:\\s+list)?)'],
  ['note', '(?:notes|note\\s*pad|scratch\\s*pad)'],
  ['note', 'note', { any: true }],
  ['count', 'count\\s*-?\\s*downs?'],
  ['habit', 'habits?(?:\\s+(?:list|tracker))?'],
  ['card', '(?:flash\\s*cards?|deck(?:\\s+of\\s+cards)?)'],
  ['due', '(?:deadlines?|assignments?|homework|coursework)(?:\\s+list)?'],
  ['time', 'study\\s+(?:time|log|hours|sessions?)'],
  ['point', 'weight(?:\\s+(?:log|tracker))?', { named: 'Weight' }],
  ['point', 'sleep(?:\\s+(?:log|tracker))?', { named: 'Sleep' }],
  ['point', 'steps', { named: 'Steps' }]
];
const NAMES = LISTS.map(([, re]) => `(?:${re})`).join('|');
/** The words that say to write something down. */
const VERB = '(?:add|put|log|record|include|write|enter|save|track|note|stick|throw|jot|set|bring|i\\s+need\\s+to\\s+add)';
const LEAD_VERB = new RegExp(`^${VERB}\\s+(?:down\\s+|in\\s+)?`, 'i');
const TO_LIST = new RegExp(`^(.+?)\\s+(?:to|on|onto|in|into|under)\\s+(${OWN})(${NAMES})(?:\\s+(?:for|to)\\s+(?!and\\b)([^,]+?))?(?=\\s*(?:,|\\band\\b|$))(?:\\s*,?\\s*(?:and\\s+)?|$)`, 'i');
const LIST_WITH = new RegExp(`^(?:${VERB}\\s+(?:to\\s+)?|(?:make|create|start)\\s+(?:me\\s+)?)?${OWN}(${NAMES})(?:\\s+for\\s+([^:,]+?))?\\s*(?::\\s*|\\s(?:with|containing|saying|of)\\s+)(.+)$`, 'i');
const LIST_THEN_DATE = new RegExp(`^(.+?)(\\s+(?:to|on|onto|in|into|under)\\s+${OWN}(?:${NAMES}))\\s+(.+)$`, 'i');
/** "milk to my shopping list on this board" and "dentist 90 to my bills on 3 March", with the list said last. */
const listLast = (clause: string, today: string): string => {
  const s = clause.replace(/\s+(?:on|in|of)\s+(?:this|the|my)\s+(?:board|dashboard|page)$/i, '');
  const m = LIST_THEN_DATE.exec(s);
  const date = m && findDate(m[3], { today, lean: 'future' });
  return m && date && !without(m[3], [date]).replace(/\b(?:on|for|by|due|from|at|the)\b/gi, '').trim() ? `${m[1]} ${m[3]}${m[2]}` : s;
};
/** "put the weather on ...", "what is on ...: about the board, or a question. */
const NOT_WRITING = /^(?:(?:check|tick|cross|strike)\s+(?:off|out)|(?:check|tick|cross|mark)\s.+\s(?:off|out|done)|what|how|why|when|where|who|which|whose|is|are|was|were|am|do|does|did|can|could|should|would|will|move|remove|delete|hide|drop|clear|show|see|open|find|make\s+(?:my|the|this)|resize|rename|swap|replace|change|switch|refresh|reload|update|sort|group|split|compare|watch|follow|pin|unlock|lock|undo|turn|convert|expand|shrink|enlarge)\b/i;

const listOfName = (name: string, own: string) => LISTS.find(([, re, o]) => new RegExp(`^(?:${re})$`, 'i').test(name) && (!o?.mine || /\b(?:my|our|the|this)\b/i.test(own)) && (!o?.any || !!own.trim()));
const properPlace = (s: string) => s.trim().replace(/^(?:my|our|the)\s+(?:trip|holiday|vacation)\s+(?:to|in)\s+/i, '').replace(/\s+trip$/i, '').split(/\s+/).map((w) => (/[A-Z]/.test(w) || /^(?:of|de|la|the|and)$/.test(w) ? w : upper(w))).join(' ');
const isTrip = (f: FieldKey) => f === 'pack' || f === 'stop' || f === 'cost' || f === 'fund';

/** An entry for a list the person named, or null when the words are a tile or a place instead. */
const entryFor = (hit: (typeof LISTS)[number], wordsRaw: string, place: string | undefined): Entry | null => {
  const [key, , o] = hit;
  let words = wordsRaw.replace(LEAD_VERB, '').replace(/^(?:also|just)\s+/i, '').replace(/[.!]+$/, '').trim();
  if (o?.named) words = /\d/.test(words) ? `${o.named} ${words}` : '';
  const quoted = /^"([^"]+)"$/.exec(words);
  if (quoted) words = quoted[1].trim();
  if (!words || PLACE.test(words)) return null;
  if (place && !isTrip(key)) words = `${words} for ${place}`;
  // "Put my packing list in my trip": a tile, not a thing to pack.
  if (key !== 'note' && key !== 'item' && key !== 'shop' && key !== 'pack' && /\b(?:list|tile|widget|tracker|calendar)$/i.test(words) && personalKindOf(words)) return null;
  if (key === 'stop' && o?.mine) {
    const today = dayOf(new Date());
    if (!findDate(words, { today }) && !findTime(words)) return null;
  }
  return { field: key, words, ...(o?.income ? { income: true } : {}), ...(place && isTrip(key) ? { trip: properPlace(place) } : {}) };
};

const AMOUNT = '(?:(?:[a-z]{1,2}\\$|[$\\u20ac\\u00a3\\u00a5\\u20b9\\u20a9])\\s?\\d[\\d.,]*k?|\\d[\\d.,]*k?\\s?(?:[$\\u20ac\\u00a3]|(?:euros?|dollars?|pounds?(?!\\s+of)|bucks|quid|eur|usd|gbp|cad|aud|inr|rupees?|chf)\\b)|\\d+[.,]\\d{2}(?![\\d.,]))';
const HAS_AMOUNT = new RegExp(AMOUNT, 'i');
/** "100 euros in dollars" asks for a rate. */
const MONEY_NAME = '(?:us\\s+|canadian\\s+|australian\\s+)?(?:eur|usd|gbp|cad|aud|nzd|inr|jpy|chf|sek|nok|dkk|sgd|hkd|cny|mxn|brl|zar|krw|euros?|dollars?|pounds?|sterling|yen|rupees?|francs?|won|yuan|pesos?|bitcoins?|btc)';
/** "gym 29.99 a month": something that is paid again and again. */
const REPEATS = /^(?!.*\b(?:times|hours?|minutes?|mins?|pages?|km|miles|steps)\b)(?!(?:earn|make|get|receive|save|invest|pay|put|owe|need|want|have)\s+[$\u20ac\u00a3]?\s?\d)([a-z][a-z' &-]{1,40}?)\s+((?:[$\u20ac\u00a3]\s?)?\d[\d.,]*)(?:\s?(?:[$\u20ac\u00a3]|euros?|dollars?|pounds?|eur|usd|gbp|bucks|quid))?\s+(?:(?:a|per|every|each)\s+(?:week|month|year)|weekly|monthly|yearly|annually)(?:\s+on\s.+)?$/i;
const MARKET = /\b(?:billion|million|trillion|market\s+cap|stocks?|shares?|compan(?:y|ies)|crypto|or\s+(?:more|less|under|over)|under|over|above|below|between|near|cheaper|less\s+than|more\s+than|up\s+to|exchange\s+rate|convert)\b/i;
const BILL_NAMES = /\bbills?\s*(?:gates|clinton|nye|maher|murray|ackman)\b/i;

/** The number in a sentence that named one of their tiles and was not used: the words for the tile's field. */
export const unreadWords = (raw: string, tile: Pick<BoardTile, 'tool' | 'args' | 'label'>): string | null => {
  if (!PERSONAL_TILE_KINDS[tile.tool]?.dataset || !ownWords(raw)) return null;
  const has = JSON.stringify([tile.args, tile.label]);
  return ownNumbers(raw).some((n) => !has.includes(n)) ? cleanCommand(raw).replace(LEAD_VERB, '') : null;
};

/** Sentences that say what kind of thing it is: "a dentist bill of 90 euros on 3 March". */
const byKind = (s: string, today: string): Entry | null => {
  const t = s.replace(LEAD_VERB, '').replace(/^(?:i\s+(?:have|got|have\s+got)\s+)/i, '').replace(/^(?:(?:a|an|another|new|the|my|our|one)\s+)+/i, '').trim();
  const entry = (f: FieldKey, words: string): Entry | null => (words.trim() ? { field: f, words: words.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim() } : null);
  let m: RegExpExecArray | null;
  if (!BILL_NAMES.test(t)) {
    m = /^(?:bill|subscription)\s*(?::|for|of)\s*(.+)$/i.exec(t);
    if (m) return entry('bill', m[1]);
    m = /^(?!(?:upcoming|recurring|monthly|weekly|yearly|regular|next)\s+(?:bill|subscription)$)(.+?)\s+(?:bill|subscription)(?:\s+(?:tile|widget)$)?(?:\s*:|\s+(?:of|for|at|is))?(?:\s+(.*))?$/i.exec(t);
    if (m && !/\b(?:in|to|on|from)$/i.test(m[1]) && !MARKET.test(m[1])) return entry('bill', `${m[1]} ${m[2] ?? ''}`);
  }
  m = /^(?:expense|payment|purchase|transaction)\s*(?::|of|for)?\s*(.+)$/i.exec(t);
  if (m && /\d/.test(m[1])) return entry('spend', m[1]);
  m = /^(?:task|to\s*-?\s*do(?:\s+item)?|checklist\s+item|thing\s+to\s+do)\s*(?::|-|to\b)?\s+(?!list\b)(.+)$/i.exec(t) ?? /^(?:task|to\s*-?\s*do)\s*:\s*(.+)$/i.exec(t);
  if (m) return entry('item', m[1]);
  m = /^habit\s*(?::|of|to|for)\s*(.+)$/i.exec(t) ?? /^(.+?)\s+habit(?:\s*:|\s+(?:of|for))?(?:\s+(?!tracker\b|list\b|tile\b)(.+))?$/i.exec(t);
  if (m && !/\b(?:tracker|list|tile)$/i.test(t)) return entry('habit', `${m[1]} ${m[2] ?? ''}`);
  m = /^count\s*-?\s*down\s*(?::|to|for|until|till)?\s+(.+)$/i.exec(t) ?? /^count\s*-?\s*down\s*:\s*(.+)$/i.exec(t);
  if (m && personalKindOf(t)?.tool === 'my_pad' && !/^(?:tile|widget|timer)$/i.test(m[1])) return entry('count', m[1]);
  m = /^deadline\s*(?::|for|of|on|-)?\s+(.+)$/i.exec(t) ?? /^deadline\s*:\s*(.+)$/i.exec(t);
  if (m) return entry('due', m[1]);
  m = /^(?:.+\s+)?(?:exam|assignment|homework|essay|coursework)\b.*$/i.exec(t);
  if (m && findDate(t, { today, lean: 'future' }) && !/^count|\b(?:plan|planner|schedule|guide|tracker|course|tile|board)\b/i.test(t)) return entry('due', t.replace(/^(?:exam|assignment|homework)\s*:\s*/i, ''));
  m = /^flash\s*cards?\s*(?::|about|for|on|with|that\s+says|saying)\s*(.+)$/i.exec(t) ?? /^flash\s*card\s+(.+)$/i.exec(t);
  if (m && (/^flash\s*card\b/i.test(t) || splitCard(m[1]))) return entry('card', m[1]);
  m = /^(?:holding|position)\s*(?::|of|in)\s*(.+)$/i.exec(t);
  return m ? entry('lot', m[1]) : null;
};

/** "set my groceries budget to 300", "a limit of 300 for eating out". */
const LIMIT = /^(?:set|change|make|put|add|give\s+me)\s+(?:(?:a|an|my|the|our|new)\s+)*((?:[a-z]+\s+){0,3}?)(?:budget|limit)\s*(?:to|of|at|is|:|for)?\s+(.+)$/i;
const limitIn = (s: string): Entry | null => {
  const m = LIMIT.exec(s);
  if (!m || !/\d/.test(m[2])) return null;
  const trip = /^(?:trip|travel|holiday|vacation)\s*$/i.test(m[1]);
  const kind = trip ? '' : m[1].replace(/\b(?:monthly|spending|total|overall|month)\b/gi, ' ').trim();
  const tail = /^(.*?\d\S*(?:\s+(?:euros?|dollars?|pounds?|eur|usd|gbp))?)(?:\s+(?:a|per|each|every|this)\s+month)?(?:\s+(?:for|on)\s+(.+?))?(?:\s+(?:a|per|each)\s+month)?$/i.exec(m[2]);
  if (trip) return tail ? { field: 'fund', words: tail[1], ...(tail[2] ? { trip: properPlace(tail[2]) } : {}) } : null;
  const what = kind || (tail?.[2] ?? '');
  if (!tail || (what && limitCategory(what) === TOTAL_BUDGET && !/^(?:the\s+month|everything|all)$/i.test(what))) return null;
  return { field: 'limit', words: `${tail[1]}${what ? ` ${what}` : ''}` };
};

/** Sentences that start with what happened: "spent 12.50 on coffee", "studied 45 min of bio". */
const byVerb = (s: string, today: string): Entry | null => {
  const t = s.replace(/^(?:i|we)(?:'ve|\s+have)?\s+/i, '').replace(/^(?:just|also)\s+/i, '');
  let m = /^(?:spent|paid)\s+(.+)$/i.exec(t);
  if (m && /\d/.test(m[1])) return { field: 'spend', words: m[1] };
  m = /^(?:earned|received|got\s+paid|was\s+paid)\s+(.+)$/i.exec(t);
  if (m && /\d/.test(m[1])) return { field: 'spend', words: m[1], income: true };
  m = /^(?:(bought|own|hold|got)\s+|(?:add|log|track|record)\s+)?(\d.*)$/i.exec(t);
  if (m && (m[1] || /\bshares?\b|(?:\bat|@)\s*[$\u20ac\u00a3]?\s?\d/i.test(m[2])) && each(m[2], (p) => readLot(p, today))) return { field: 'lot', words: m[2] };
  m = /^bought\s+(.+)$/i.exec(t);
  // "3 books for 45": the price is the last number, so it goes first, where the money field looks for it.
  const priced = m && new RegExp(`^(.+?)\\s+for\\s+(${AMOUNT}|\\d[\\d.,]*)$`, 'i').exec(m[1]);
  if (priced) return { field: 'spend', words: `${priced[2]} ${priced[1]}` };
  if (m && HAS_AMOUNT.test(m[1])) return { field: 'spend', words: m[1] };
  m = /^(?:studied|revised)\s+(.+)$/i.exec(t);
  if (m && /\d/.test(m[1])) return { field: 'time', words: m[1].replace(/\bfor\s+(?=\d)/i, '') };
  const p = t.replace(/^(?:add|log|record|track|note|enter|save)\s+/i, '').replace(/^(?:my|today'?s|the)\s+/i, '');
  m = /^(weight|sleep|steps)\s*(?:is|was|of|at|:|to|today)?\s*(\d.*)$/i.exec(p);
  if (m) return { field: 'point', words: `${upper(m[1].toLowerCase())} ${m[2]}` };
  m = /^(weigh(?:ed)?|slept|walked)\s+(?:for\s+)?(\d.*)$/i.exec(p);
  if (m && !(/^walked/i.test(m[1]) && !/\bsteps\b/i.test(m[2]))) return { field: 'point', words: `${/^weigh/i.test(m[1]) ? 'Weight' : /^slept/i.test(m[1]) ? 'Sleep' : 'Steps'} ${m[2].replace(/\s*\bsteps\b/i, '')}` };
  const what = t.replace(/^(?:add|log|record)\s+/i, '');
  if (MARKET.test(what)) return null;
  m = REPEATS.exec(what);
  if (m && (HAS_AMOUNT.test(what) || /\d{3}/.test(m[2])) && !resolveKnownSymbol(m[1])) return { field: 'bill', words: what };
  if (!HAS_AMOUNT.test(what)) return null;
  // "My savings are 5000 euros" says what there is, not what was spent. "Dinner was 42.50" is spending.
  if (/\b(?:is|are)\s+\S+(?:\s+\S+)?$/i.test(what) || /\b(?:savings?|balance|debts?|loan|worth)\b/i.test(what)) return null;
  const was = new RegExp(`^(.+?)\\s+(?:was|were|costs?|came\\s+to)\\s+(?:(?:me|us)\\s+)?(${AMOUNT})(.*)$`, 'i').exec(what);
  if (was) return { field: 'spend', words: `${was[1].replace(/^(?:my|our|the)\s+/i, '')} ${was[2]}${was[3]}` };
  // "42 euros at the clinic", "lunch 12.50": the amount is at one end, and it is not a change of currency.
  if (new RegExp(`^${AMOUNT}\\s+(?!(?:(?:to|in|into|as|=)\\s+)?${MONEY_NAME}\\b)(?=.*[a-z])`, 'i').test(what)) return { field: 'spend', words: what };
  return new RegExp(`^[a-z][a-z' &-]{1,40}?\\s+${AMOUNT}(?:\\s+(?:today|yesterday|on\\s.+|last\\s.+))?$`, 'i').test(what) && !resolveKnownSymbol(what.replace(/\s+[^a-z].*$/i, '')) && !/\b(?:to|at|than|hits?|reach(?:es)?)\s+\S+$/i.test(what) ? { field: 'spend', words: what } : null;
};

const MEAL_FOR = /^(?:plan|cook|cooking|have|having|eat|eating|we'?re\s+having)\s+(.+?)\s+(?:for\s+)?(?:breakfast|lunch|dinner|tonight)\b(.*)$/i;

/** The things one clause writes down, or null when it is about the board. */
const entriesOf = (clause: string, board: Board | null, today: string): Entry[] | null => {
  if (/\?\s*$/.test(clause)) return null;
  const limit = limitIn(clause);
  if (limit) return [limit];
  if (NOT_WRITING.test(clause)) return null;
  const note = noteIn(clause, board);
  if (note) return [note];
  clause = listLast(clause, today);
  const withIt = LIST_WITH.exec(clause);
  if (withIt) {
    const hit = listOfName(withIt[1], 'my');
    const entry = hit && !withIt[3].startsWith('//') ? entryFor(hit, withIt[3], withIt[2]) : null;
    if (entry) return [entry];
  }
  // "eggs to my shopping list and sunscreen to my packing list" is one thing for each list.
  const out: Entry[] = [];
  let left = clause;
  for (let m = TO_LIST.exec(left); m; m = TO_LIST.exec(left)) {
    const hit = listOfName(m[3], m[2]);
    const words = m[1].replace(LEAD_VERB, '').trim();
    const named = board?.sections?.some((s) => same(s.title, m![3]));
    if (!hit || (named && makeTile(words, new Date()))) return null;
    const entry = entryFor(hit, m[1], m[4]);
    if (!entry) return null;
    out.push(entry);
    left = left.slice(m[0].length);
    if (!left) break;
  }
  if (out.length && !left) return out;
  if (out.length || /\bsection$/i.test(clause)) return null;
  const meal = MEAL_FOR.exec(clause);
  if (meal && !/^(?:my|the|our)\b/i.test(meal[1])) return [{ field: 'meal', words: clause.replace(/^\S+\s+(?:having\s+)?/, '') }];
  const one = byKind(clause, today) ?? byVerb(clause, today);
  return one && [one];
};

const PARTS = new RegExp(`\\s*;\\s*|\\s*,?\\s+(?:and\\s+)?then\\s+(?=(?:${CLAUSE})\\b)|\\s*,?\\s+and\\s+(?:also\\s+)?(?=(?:${CLAUSE})\\b)|(?:\\s*,\\s*|\\.\\s+)(?=(?:${CLAUSE})\\b)`, 'i');
/** After "a task:" the words are the person's own, so only another "add" ends them. */
const COLON_PARTS = /\s*;\s*|\s*[,.]?\s+(?:(?:and|then)\s+)+(?:also\s+)?(?=add\b)/i;
const NAMED_LIST = new RegExp(`^(?:${VERB}\\s+)?(?:to\\s+)?${OWN}(?:${NAMES}|task|to\\s*-?\\s*do|flash\\s*card)[^:]{0,30}:`, 'i');

/** What a sentence writes down, and what is left of it for the board. Null when it writes nothing down. */
export const entriesIn = (raw: string, board: Board | null): EntryPlan | null => {
  const whole = noteIn(raw, board);
  if (whole) return { entries: [whole], rest: [] };
  // A note further on takes everything after it, just as it was typed.
  const cut = LATER_NOTE.exec(plainQuotes(raw));
  const later = cut && noteIn(raw.slice(cut.index + cut[0].length), board);
  const text = cleanCommand(later ? raw.slice(0, cut!.index) : raw);
  if (!text || isCreateSentence(raw)) return null;
  const today = dayOf(new Date());
  const entries: Entry[] = [];
  const rest: string[] = [];
  // Whole first: "call Ana and put the bins out" on a checklist is one thing to do.
  const all = /\band\s+add\b|;|\bthen\b/i.test(text) ? null : TO_LIST.exec(text);
  const parts = NAMED_LIST.test(text) ? text.split(COLON_PARTS) : all && all[0].length === text.length && !new RegExp(`\\b(?:and|,)\\s+(?:${CLAUSE})\\b`, 'i').test(text) ? [text] : text.split(PARTS);
  for (const part of parts.map((p) => cleanCommand(p)).filter(Boolean)) {
    const found = entriesOf(part, board, today);
    if (found) entries.push(...found);
    else rest.push(part);
  }
  if (later) entries.push(later);
  return entries.length ? { entries, rest } : null;
};

// ------------------------------------------------------------------ the person's own words ----

const NOT_MONEY = /^(?:days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|am|pm|tiles?|people|persons?|adults?|kids|nights?|st|nd|rd|th|stocks?|news|stories|things?|places?|top|best|x|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)$/i;
/** "log 2000 calories", "cost me 1999", "2000 a month": an amount, although it could be a year. */
const AMOUNT_NEXT = /\b(?:are|was|were|pay(?:s|ing)?|paid|costs?|me|us|log(?:ged)?|ate|owe[sd]?|sav(?:e[ds]?|ing)|earn(?:s|ed)?|spen[dt]|budget|borrowed|lent|invest(?:ed)?|bought|sold)\s*$/i;
const EACH_TIME = /^\s*(?:calories|kcal|steps|(?:a|per|each|every)\s+(?:day|week|month|year)\b)/i;
/** The numbers in a sentence that could be somebody's own: not years, days, times or how many tiles. */
export const ownNumbers = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|[^\w.,:/-])([$\u20ac\u00a3\u00a5\u20b9\u20a9]?)\s?(\d[\d.,]*\d|\d)(k\b)?(?![\d:/])\s?([a-z%\u20ac$\u00a3]*)/gi)) {
    // "in 2027" is a year; "my rent is 1950" is not.
    const before = text.slice(0, m.index! + 1);
    const after = text.slice(m.index! + m[0].length - m[4].length);
    const said = (PRIVATE.test(text) && /(?:\b(?:to|of|is|at)|[:=])\s*$/i.test(before)) || ((PRIVATE.test(text) || DID.test(text) || MINE.test(text)) && (AMOUNT_NEXT.test(before) || EACH_TIME.test(after)));
    if (!m[1] && ((/^(?:19|20)\d\d$/.test(m[2]) && !said) || NOT_MONEY.test(m[4]))) continue;
    if (!m[1] && /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*$/i.test(text.slice(0, m.index! + 1))) continue;
    out.push(m[2]);
  }
  return out;
};
const MINE = /\b(?:my|our|i|we|i'm|mine|ours)\b/i;
const DID = /\b(?:saving|afford|down\s+payment|spent|paid|bought|sold|earned|owe[sd]?|borrowed|lent|invested|saved)\b/i;
const PRIVATE = /\b(?:salary|wages?|income|rent|mortgage|loan|savings|pension|weigh(?:t|s|ed)?|slept|calories|blood\s+pressure|cholesterol|dose|medication|bills?|subscriptions?|holdings?|shares\s+of|expenses?|spending|budget|net\s+worth|bank\s+(?:account|balance)|balance\s+(?:is|of|was)|debts?)\b/i;
const SECRET = /\b(?:pass(?:word|code|phrase)s?|pin(?:\s+(?:code|number))?|iban|account\s+number|sort\s+code|card\s+number|security\s+number|ssn|cvv|licen[cs]e\s+key)\b/i;
const NOTE_SAYS = /\bnotes?\b[^.]{0,40}\b(?:say|says|saying|read|reads|reading|with|that)\s+\S|\b(?:write|jot)\b.{0,20}\bdown\b/i;

/**
 * The sentence holds something of the person's own: what a note says, an amount, a price, a count of shares, a
 * password. It does not go to the planner unless they say so.
 */
export const ownWords = (raw: string): boolean => {
  const s = plainQuotes(raw);
  if (SECRET.test(s) && (MINE.test(s) || /\S*\d\S*/.test(s) || /\b(?:is|=)\s|:/i.test(s))) return true;
  if (NOTE_SAYS.test(s) || /\d(?:[ -]?\d){7,}/.test(s)) return true;
  if (/\b\d[\d.,]*\s+[a-z]+(?:\s+of\s+[a-z]+)?\s+(?:at|@)\s*[$\u20ac\u00a3]?\d/i.test(s) || /\b[A-Z]{2,5}\s+(?:at|@)\s*[$\u20ac\u00a3]?\d/.test(s)) return true;
  // News is public, whatever number it is about.
  if (/^(?:(?:add|show|get)\s+(?:me\s+)?)?(?:the\s+)?(?:latest\s+|more\s+)?(?:news|headlines)\b/i.test(s) && !MINE.test(s)) return false;
  const numbers = ownNumbers(s);
  if (!numbers.length || /\b(?:billion|million|trillion)\b/i.test(s)) return false;
  if (DID.test(s) || PRIVATE.test(s)) return true;
  return MINE.test(s) && (HAS_AMOUNT.test(s) || numbers.some((n) => n.replace(/\D/g, '').length > 2));
};
