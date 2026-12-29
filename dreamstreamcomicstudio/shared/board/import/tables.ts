// A broker's positions export, flashcards, and a plain list.
import { parseAmount } from '../data/money.js';
import { aisleOf, parseShopLine } from '../data/kitchen.js';
import { packGroup } from '../data/trip.js';
import { newCard } from '../data/study.js';
import type { DatasetKind, DatasetShapes, HoldingLot, StudyCard } from '../data/types.js';
import { findDelimiter, readTable, splitRecords } from './csv.js';
import { hashId, type ColumnMap, type ColumnRole, type ImportResult, type ReadContext, type Skipped } from './types.js';

const HOLDING_HEADERS: [ColumnRole, RegExp][] = [
  ['symbol', /^(?:symbol|ticker|instrument|security symbol|stock symbol|epic)$/i],
  ['shares', /^(?:quantity|qty|qty \(quantity\)|shares|units|share quantity|position|holding|amount held)$/i],
  ['cost', /^(?:average cost(?: basis)?|avg\.? (?:cost|price)|average (?:buy )?price|cost\/share|cost per share|cost basis per share|purchase price|price paid|unit cost|average price paid)$/i],
  ['name', /^(?:description|name|security(?: name| description)?|investment name|company|holding name)$/i]
];
const TOTAL_COST = /^(?:cost basis(?: total)?|total cost(?: basis)?|cost basis \(.*\)|book (?:cost|value))$/i;
const mapHoldings = (h: string[]): ColumnMap => {
  const map: ColumnMap = {};
  h.forEach((c, i) => {
    const role = HOLDING_HEADERS.find(([, re]) => re.test(c.trim()))?.[0];
    if (role && map[role] === undefined) map[role] = i;
  });
  return map;
};
const isHoldingsHeader = (c: string[]) => {
  const m = mapHoldings(c);
  return m.symbol !== undefined && m.shares !== undefined;
};
export const looksLikeHoldings = (text: string): number => (readTable(text, isHoldingsHeader)?.header ? 0.96 : 0);

export const readHoldings = (text: string, ctx: ReadContext): ImportResult<'holdings'> | null => {
  const t = readTable(text, isHoldingsHeader);
  if (!t?.header) return null;
  const map = ctx.choices?.columns ?? mapHoldings(t.header);
  const totalAt = t.header.findIndex((h) => TOTAL_COST.test(h.trim()));
  const at = (r: { cells: string[] }, role: ColumnRole) => (map[role] === undefined ? '' : (r.cells[map[role]!] ?? ''));
  const skipped: Skipped[] = [];
  const lots: HoldingLot[] = [];
  for (const r of t.rows) {
    const symbol = at(r, 'symbol').replace(/\*+$/, '').trim().toUpperCase();
    const line = r.cells.filter(Boolean).join('  ').slice(0, 120);
    const skip = (why: string) => skipped.push({ line: r.line, text: line, why });
    if (!symbol || symbol.length > 24 || r.cells.filter(Boolean).length < 2) { skip('No symbol'); continue; }
    if (/^(?:cash|total|account total|pending activity|cash & cash investments|--)$/i.test(symbol) || /^(?:SPAXX|FDRXX|VMFXX|SWVXX|FCASH|CORE)$/.test(symbol)) { skip('Cash or a total, not a holding'); continue; }
    if (!/^[A-Z0-9^][A-Z0-9.^=-]{0,14}$/.test(symbol)) { skip('An option or a symbol we cannot price'); continue; }
    const shares = parseAmount(at(r, 'shares'));
    if (!shares || shares < 0) { skip(shares ? 'A short position' : 'No number of shares'); continue; }
    const each = map.cost !== undefined ? parseAmount(at(r, 'cost')) : null;
    const total = totalAt >= 0 ? parseAmount(r.cells[totalAt] ?? '') : null;
    const cost = each ?? (total ? Math.round((total / shares) * 10_000) / 10_000 : null);
    const n = lots.filter((l) => l.symbol === symbol).length;
    lots.push({ id: hashId('h', `${symbol}|${n}`), symbol, shares, ...(cost && cost > 0 ? { costPerShare: cost } : {}), ...(at(r, 'name') ? { name: at(r, 'name').slice(0, 80) } : {}) });
  }
  if (!lots.length) return null;
  return {
    kind: 'holdings', format: 'broker', count: `${lots.length} ${lots.length === 1 ? 'holding' : 'holdings'}`, headings: ['Symbol', 'Shares', 'Cost each'],
    rows: lots.map((l) => ({ id: l.id, cells: [l.symbol, String(l.shares), l.costPerShare === undefined ? 'Not given' : String(l.costPerShare)] })),
    skipped, table: { header: t.header, map, roles: ['symbol', 'shares', 'cost'] }, choices: { columns: map }, ask: {},
    apply: (data, leaveOut) => {
      const wanted = lots.filter((l) => !leaveOut?.has(l.id));
      const have = new Map(data.lots.map((l) => [l.id, l]));
      const same = (a?: HoldingLot, b?: HoldingLot) => !!a && !!b && a.shares === b.shares && a.costPerShare === b.costPerShare;
      const changed = wanted.filter((l) => !same(have.get(l.id), l));
      const next = new Map(have);
      // An export is a picture of now: the same holding with a new count replaces the old one.
      for (const l of changed) next.set(l.id, l);
      return { data: { ...data, lots: [...next.values()] }, added: changed.length, already: wanted.length - changed.length };
    }
  };
};

// --------------------------------------------------------------- flashcards ------

const pairsOf = (text: string): { front: string; back: string; line: number }[] => {
  const clean = text.replace(/\r\n?/g, '\n').replace(/^#.*\n/gm, '');
  const qa = [...clean.matchAll(/^\s*q(?:uestion)?\s*\d*\s*[:.)]\s*(.+?)\n+\s*a(?:nswer)?\s*\d*\s*[:.)]\s*([\s\S]+?)(?=\n\s*q(?:uestion)?\s*\d*\s*[:.)]|\n\s*\n|$)/gim)];
  if (qa.length) return qa.map((m, i) => ({ front: m[1].trim(), back: m[2].trim(), line: i + 1 }));
  const lines = clean.split('\n').filter((l) => l.trim());
  for (const re of [/\t+/, /\s::?\s|::/, /\s[\u2013\u2014-]\s/, /\s=\s/, /;\s?/, /:\s/]) {
    const cut = lines.map((l) => { const m = re.exec(l); return m && m.index > 0 ? [l.slice(0, m.index), l.slice(m.index + m[0].length)] : null; });
    if (cut.filter(Boolean).length >= Math.max(2, lines.length * 0.7)) {
      return cut.map((c, i) => ({ front: (c?.[0] ?? lines[i]).trim(), back: (c?.[1] ?? '').replace(/\t+/g, ' ').trim(), line: i + 1 }));
    }
  }
  const d = findDelimiter(clean);
  if (d) {
    const rows = splitRecords(clean, d).filter((r) => r.cells.length >= 2);
    if (rows.length > 1) return rows.map((r) => ({ front: r.cells[0], back: r.cells[1], line: r.line })).filter((r, i) => !(i === 0 && /^(?:front|term|question|word)$/i.test(r.front)));
  }
  return [];
};
export const looksLikeDeck = (text: string): number => {
  if (/^\s*q\s*\d*\s*[:.)]/im.test(text) && /^\s*a\s*\d*\s*[:.)]/im.test(text)) return 0.9;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const tabbed = lines.filter((l) => l.split('\t').filter(Boolean).length === 2).length;
  return lines.length >= 2 && tabbed / lines.length > 0.8 ? 0.85 : lines.length >= 3 && lines.filter((l) => /^.{2,60}\s(?:::?|[\u2013\u2014-]|=)\s.{2,}/.test(l)).length / lines.length > 0.85 ? 0.55 : 0;
};
export const readDeck = (text: string, ctx: ReadContext, name?: string): ImportResult<'study'> | null => {
  const pairs = pairsOf(text);
  const skipped: Skipped[] = pairs.filter((p) => !p.front || !p.back).map((p) => ({ line: p.line, text: (p.front || p.back).slice(0, 120), why: p.front ? 'No answer side' : 'No question side' }));
  const cards: StudyCard[] = pairs.filter((p) => p.front && p.back).map((p) => newCard(hashId('c', p.front.toLowerCase()), p.front.slice(0, 500), p.back.slice(0, 1500), ctx.today));
  const unique = cards.filter((c, i) => cards.findIndex((x) => x.id === c.id) === i);
  if (!unique.length) return null;
  const title = (name ?? 'Cards').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim() || 'Cards';
  const deckId = hashId('k', title.toLowerCase());
  return {
    kind: 'study', format: 'deck', count: `${unique.length} ${unique.length === 1 ? 'card' : 'cards'}`, headings: ['Front', 'Back'], title,
    rows: unique.map((c) => ({ id: c.id, cells: [c.front, c.back] })), skipped, choices: {}, ask: {},
    apply: (data, leaveOut) => {
      const have = new Set(data.decks.flatMap((d) => d.cards.map((c) => c.id)));
      const wanted = unique.filter((c) => !leaveOut?.has(c.id));
      const fresh = wanted.filter((c) => !have.has(c.id));
      if (!fresh.length) return { data, added: 0, already: wanted.length };
      const deck = data.decks.find((d) => d.id === deckId);
      const decks = deck ? data.decks.map((d) => (d.id === deckId ? { ...d, cards: [...d.cards, ...fresh] } : d)) : [...data.decks, { id: deckId, title, cards: fresh }];
      return { data: { ...data, decks }, added: fresh.length, already: wanted.length - fresh.length };
    }
  };
};

// --------------------------------------------------------------- plain lists ------

const itemsOf = (text: string) => text.replace(/\r\n?/g, '\n').split('\n').map((l, i) => {
  const done = /^\s*(?:[-*]\s*)?\[[xX]\]|^\s*[\u2611\u2705\u2714]/.test(l);
  return { line: i + 1, done, text: l.replace(/^\s*(?:[-*\u2022\u25aa\u25e6\u2610\u2611\u2705\u2714]\s*)?(?:\[[ xX]?\]\s*)?(?:\d{1,2}[.)]\s+)?/, '').trim() };
}).filter((l) => l.text);

/** Lines into the list each kind of data keeps: a checklist, a shopping list or a packing list. */
export const readList = <K extends DatasetKind>(kind: K, text: string, _ctx: ReadContext): ImportResult<K> | null => {
  const items = itemsOf(text).filter((l) => l.text.length <= 200);
  if (!items.length || !['pad', 'kitchen', 'trip'].includes(kind)) return null;
  let group = '';
  const rows = items.flatMap((l) => {
    // "Toiletries:" names the lines under it.
    if (/:$/.test(l.text) && l.text.length < 40) { group = l.text.slice(0, -1); return []; }
    return [{ ...l, group, id: hashId('l', l.text.toLowerCase()) }];
  });
  const unique = rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) === i);
  if (!unique.length) return null;
  const apply = (data: DatasetShapes[DatasetKind], leaveOut?: ReadonlySet<string>) => {
    const wanted = unique.filter((r) => !leaveOut?.has(r.id));
    const add = <T extends { id: string }>(list: T[], make: (r: (typeof unique)[number]) => T) => {
      const have = new Set(list.map((x) => x.id));
      const fresh = wanted.filter((r) => !have.has(r.id));
      return { list: [...list, ...fresh.map(make)], added: fresh.length, already: wanted.length - fresh.length };
    };
    if (kind === 'pad') {
      const d = data as DatasetShapes['pad'];
      const r = add(d.checklist, (x) => ({ id: x.id, text: x.text, done: x.done }));
      return { data: { ...d, checklist: r.list }, added: r.added, already: r.already };
    }
    if (kind === 'kitchen') {
      const d = data as DatasetShapes['kitchen'];
      const r = add(d.shopping, (x) => ({ id: x.id, done: x.done, ...(parseShopLine(x.text) ?? { item: x.text, aisle: aisleOf(x.text) }) }));
      return { data: { ...d, shopping: r.list }, added: r.added, already: r.already };
    }
    const d = data as DatasetShapes['trip'];
    const r = add(d.packing, (x) => ({ id: x.id, text: x.text, group: x.group || packGroup(x.text), done: x.done }));
    return { data: { ...d, packing: r.list }, added: r.added, already: r.already };
  };
  return {
    kind, format: 'list', count: `${unique.length} ${unique.length === 1 ? 'line' : 'lines'}`, headings: ['Item'], rows: unique.map((r) => ({ id: r.id, cells: [r.text] })), skipped: [], choices: {}, ask: {},
    apply: apply as unknown as ImportResult<K>['apply']
  };
};
export const looksLikeList = (text: string): number => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return 0;
  const marked = lines.filter((l) => /^\s*(?:[-*\u2022\u25aa\u25e6]\s|\[[ xX]?\]|\u2610|\u2611)/.test(l)).length;
  if (marked / lines.length > 0.6) return 0.6;
  return lines.length > 1 && lines.every((l) => l.trim().length < 80) ? 0.35 : 0.1;
};
