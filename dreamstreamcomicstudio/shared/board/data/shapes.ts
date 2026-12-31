// An empty dataset of each kind, and a saved one made safe to read.
import { isDay } from './dates.js';
import { DATASET_KINDS, type Dataset, type DatasetKind, type DatasetShapes } from './types.js';

export const DATASET_TITLES: Record<DatasetKind, string> = {
  ledger: 'Money',
  trip: 'Trip',
  holdings: 'Holdings',
  kitchen: 'Kitchen',
  study: 'Study',
  habits: 'Habits',
  pad: 'Notes',
  tripboard: 'Trip board',
  reading: 'Reading',
  belongings: 'My things',
  driving: 'My driving',
  medicines: 'My medicines',
  games: 'Games I want'
};

export const blankData = <K extends DatasetKind>(kind: K, currency = 'USD'): DatasetShapes[K] => {
  const all: DatasetShapes = {
    ledger: { currency, accounts: [], tx: [], budgets: [], rules: [], bills: [], notBills: [] },
    trip: { destination: '', start: '', end: '', homeCurrency: currency, stops: [], packing: [], expenses: [] },
    holdings: { currency, lots: [], watch: [] },
    kitchen: { recipes: [], plan: [], shopping: [] },
    study: { courses: [], deadlines: [], decks: [], sessions: [] },
    habits: { habits: [], ticks: [], measures: [], points: [] },
    pad: { notes: [], checklist: [], countdowns: [] },
    tripboard: { tripId: '', research: [], choices: [], picks: [], hidden: [], notes: [] },
    reading: { books: [], logs: [], goals: [] },
    belongings: { things: [], checks: [], marks: [] },
    driving: { me: [], cars: [] },
    medicines: { medicines: [] },
    games: { wishes: [] }
  };
  return all[kind];
};

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => typeof v === 'string';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** What each kind of row must carry to be drawn and added up. A row without it is dropped, never repaired. */
const ROW_NEEDS: Partial<Record<DatasetKind, Record<string, (r: Rec) => boolean>>> = {
  ledger: {
    tx: (r) => isDay(r.date) && num(r.amount) && text(r.payee) && text(r.category),
    budgets: (r) => text(r.category) && num(r.limit),
    rules: (r) => text(r.match) && text(r.category),
    bills: (r) => text(r.payee) && num(r.amount) && isDay(r.next),
    accounts: (r) => text(r.name),
    notBills: (r) => text(r.match)
  },
  trip: {
    stops: (r) => isDay(r.date) && text(r.title),
    packing: (r) => text(r.text) && text(r.group),
    expenses: (r) => isDay(r.date) && num(r.amount) && text(r.label),
    planned: (r) => text(r.label) && num(r.low) && num(r.high) && text(r.currency)
  },
  holdings: { lots: (r) => text(r.symbol) && num(r.shares), watch: (r) => text(r.symbol) },
  kitchen: {
    recipes: (r) => text(r.title) && Array.isArray(r.ingredients) && Array.isArray(r.steps) && Array.isArray(r.tags),
    plan: (r) => isDay(r.date) && text(r.meal),
    shopping: (r) => text(r.item) && text(r.aisle)
  },
  study: {
    courses: (r) => text(r.name),
    deadlines: (r) => text(r.title) && isDay(r.due),
    decks: (r) => text(r.title) && Array.isArray(r.cards),
    sessions: (r) => isDay(r.date) && num(r.minutes)
  },
  habits: {
    habits: (r) => text(r.name) && num(r.perWeek),
    ticks: (r) => text(r.habitId) && isDay(r.date),
    measures: (r) => text(r.name),
    points: (r) => text(r.measureId) && isDay(r.date) && num(r.value)
  },
  pad: { notes: (r) => text(r.text), checklist: (r) => text(r.text), countdowns: (r) => text(r.title) && isDay(r.date) },
  tripboard: {
    // A payload a newer version wrote is kept and synced on; whoever draws it asks researchOf (tripBoard.ts) first.
    research: (r) => text(r.asOf) && isRec(r.payload),
    choices: (r) => isDay(r.start) && num(r.nights),
    picks: (r) => text(r.key) && text(r.title),
    hidden: (r) => text(r.key) && text(r.title),
    notes: (r) => text(r.key) && text(r.text)
  },
  reading: {
    books: (r) => text(r.title) && ['want', 'reading', 'finished'].includes(String(r.list)) && num(r.place),
    logs: (r) => text(r.bookId) && isDay(r.date) && num(r.page) && num(r.pages),
    goals: (r) => num(r.year) && num(r.books)
  },
  belongings: {
    things: (r) => text(r.product) && text(r.added),
    checks: (r) => text(r.at) && Array.isArray(r.notices) && Array.isArray(r.checks) && Array.isArray(r.areas) && isRec(r.found),
    marks: (r) => text(r.thing) && text(r.notice) && ['seen', 'not_mine', 'done'].includes(String(r.as))
  },
  driving: {
    me: (r) => text(r.at),
    cars: (r) => text(r.name) && text(r.on)
  },
  medicines: {
    medicines: (r) => text(r.name) && text(r.added)
  },
  games: {
    wishes: (r) => text(r.game) && text(r.title) && text(r.added)
  }
};

export const safeData = <K extends DatasetKind>(kind: K, raw: unknown): DatasetShapes[K] => {
  const blank = blankData(kind) as unknown as Rec;
  if (!isRec(raw)) return blank as unknown as DatasetShapes[K];
  const out: Rec = { ...blank };
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null) continue;
    const needs = ROW_NEEDS[kind]?.[key];
    if (needs) out[key] = Array.isArray(value) ? value.filter((r): r is Rec => isRec(r) && text(r.id) && !!r.id && needs(r)) : [];
    else if (!(key in blank) || typeof blank[key] === typeof value) out[key] = value;
  }
  return out as unknown as DatasetShapes[K];
};

export const safeDataset = (raw: unknown): Dataset | null => {
  if (!isRec(raw) || !text(raw.id) || !raw.id || !DATASET_KINDS.includes(raw.kind as DatasetKind)) return null;
  const kind = raw.kind as DatasetKind;
  return {
    id: raw.id as string,
    kind,
    title: text(raw.title) && (raw.title as string).trim() ? (raw.title as string).slice(0, 80) : DATASET_TITLES[kind],
    data: safeData(kind, raw.data),
    rev: num(raw.rev) ? (raw.rev as number) : 1,
    updatedAt: text(raw.updatedAt) ? (raw.updatedAt as string) : new Date(0).toISOString(),
    ...(text(raw.createdAt) ? { createdAt: raw.createdAt as string } : {}),
    ...(text(raw.ownerUserId) && raw.ownerUserId ? { ownerUserId: raw.ownerUserId as string } : {}),
    ...(isRec(raw.source) ? { source: raw.source as unknown as Dataset['source'] } : {}),
    ...(isRec(raw.removed) ? { removed: Object.fromEntries(Object.entries(raw.removed).filter(([, v]) => text(v))) as Record<string, string> } : {})
  };
};

/** Nothing in it yet: the tile shows how to start instead of zeros. */
export const isEmptyDataset = (d: Dataset | null): boolean => {
  if (!d) return true;
  if (d.kind === 'trip' && ((d.data as DatasetShapes['trip']).start || (d.data as DatasetShapes['trip']).destination)) return false;
  // Marks on a trip that was never researched have nothing to be shown on.
  if (d.kind === 'tripboard') return !(d.data as DatasetShapes['tripboard']).research.length;
  // A course is only a name until something is due, studied or on a card.
  if (d.kind === 'study') return !['deadlines', 'decks', 'sessions'].some((k) => (d.data as unknown as Record<string, unknown[]>)[k].length > 0);
  return Object.values(d.data as object).every((v) => !Array.isArray(v) || v.length === 0);
};
