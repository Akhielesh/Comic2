// The list of things a person owns, and what they did about each notice. It is their own data: it lives in their own
// store, and only the words needed to look one thing up ever leave it. Pure: every change gives a new list.
//
// Two rules hold it together. A register that does not answer this time takes nothing away: what it said last time stays,
// and the check says it is from then. And a notice is new until the person has opened it or said what it is to them.

import type { RecallAnswer, RecallArea, RecallKind, RecallNotice, RecallSourceCheck, RecallThing } from '../../apiTypes.js';
import type { BelongingsData, KeptNotice, NoticeMark, OwnedCheck, OwnedThing } from '../board/data/types.js';
import { findVin, readVin } from '../cars/vin.js';
import { countByStrength, kindOf, rejudge, thingName, withKind, wordsIn } from './match.js';
import { RECALL_SOURCES } from './sources.js';
import { answerState, listOf, type AnswerState } from './words.js';

/** Things on one list. */
export const MOST_THINGS = 60;
const NOTICES_KEPT = 4;

const same = (thing: RecallThing): string => [thing.brand, thing.product, thing.model, thing.lot, thing.year ? String(thing.year) : ''].map((s) => wordsIn(s).join('')).join('|');
export const findThing = (d: BelongingsData, thing: RecallThing): OwnedThing | undefined => d.things.find((t) => same(t) === same(thing));

/** The one on the list that is meant, also when only one of the two has its model or lot. */
export const ownedLike = (d: BelongingsData, thing: RecallThing): OwnedThing | undefined => {
  const plain = (t: RecallThing) => same({ ...t, model: undefined, lot: undefined });
  const agrees = (a: string | undefined, b: string | undefined) => !a || !b || wordsIn(a).join('') === wordsIn(b).join('');
  return findThing(d, thing) ?? d.things.find((t) => plain(t) === plain(thing) && agrees(t.model, thing.model) && agrees(t.lot, thing.lot));
};

/**
 * The thing without a VIN. It names one car, and through it a person, and no list here is asked by it: a car's notice is
 * for a model year. A long number on anything else stays unless it is surely a VIN, for it may be the lot a notice names.
 */
export const withoutVin = <T extends RecallThing>(thing: T): T => {
  const car = kindOf(thing) === 'vehicle';
  const isVin = (vin: string, text: string): boolean => car || /\bvin\b/i.test(text) || (/^[1-5]/.test(vin) && vin.replace(/[^a-z0-9]/gi, '').length === 17 && readVin(vin).ok);
  const bare = (s: string): string => {
    const hit = findVin(s);
    return hit && isVin(hit.vin, s) ? hit.rest : s;
  };
  const next: T = { ...thing, product: bare(thing.product) };
  for (const key of ['brand', 'model', 'lot'] as const) {
    if (!next[key]) continue;
    const left = bare(next[key]);
    if (left) next[key] = left;
    else delete next[key];
  }
  return next.product === thing.product && next.brand === thing.brand && next.model === thing.model && next.lot === thing.lot ? thing : next;
};

const tidy = (thing: RecallThing): Omit<OwnedThing, 'id' | 'added'> => {
  const line = (s: string | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const [brand, model, lot] = [line(thing.brand, 60), line(thing.model, 60), line(thing.lot, 60)];
  return { product: line(thing.product, 100), ...(brand ? { brand } : {}), ...(model ? { model } : {}), ...(lot ? { lot } : {}), ...(thing.year ? { year: thing.year } : {}), ...kindRow(thing) };
};
const kindRow = (thing: RecallThing): Pick<OwnedThing, 'kind' | 'also'> => {
  const { kind, also } = withKind(thing);
  return { kind, ...(also ? { also } : {}) };
};

/** On the list, once. Unchanged when it is there already, the list is full, or it names nothing. */
export const addThing = (d: BelongingsData, thing: RecallThing, id: string, today: string): BelongingsData => {
  const row = tidy(thing);
  if (!row.product || findThing(d, row) || d.things.length >= MOST_THINGS) return d;
  return { ...d, things: [...d.things, { ...row, id, added: today }] };
};

export const removeThing = (d: BelongingsData, id: string): BelongingsData => ({
  things: d.things.filter((t) => t.id !== id),
  checks: d.checks.filter((c) => c.id !== id),
  marks: d.marks.filter((m) => m.thing !== id)
});

const asNotice = ({ key, ...n }: KeptNotice): RecallNotice => ({ ...n, id: key });
const cut = (s: string | undefined, max: number): string | undefined => (s && s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const asKept = ({ id, text, injuries: _injuries, units: _units, sold: _sold, ...n }: RecallNotice): KeptNotice => {
  const codes = cut(n.codes, 300);
  return {
    ...n,
    key: id,
    title: cut(n.title, 160)!,
    products: n.products?.slice(0, 3).map((p) => cut(p, 100)!),
    companies: n.companies?.slice(0, 2),
    codes,
    // A car's notice says what is wrong only there, and so does one that lists no models.
    ...(text && (n.source === 'nhtsa' || !codes) ? { text: cut(text, 320) } : {}),
    ...(codes !== n.codes || text ? { codesCut: true } : {}),
    hazard: cut(n.hazard, 280),
    remedy: cut(n.remedy, 340),
    contact: cut(n.contact, 200)
  };
};

/**
 * A thing with some of its words changed. Another brand, kind or year is another question, so its last check goes. A new
 * model or lot only sorts what was found again, when all of it is here to be sorted.
 */
export const editThing = (d: BelongingsData, id: string, thing: RecallThing): BelongingsData => {
  const was = d.things.find((t) => t.id === id);
  const next = tidy(thing);
  if (!was || !next.product) return d;
  const things = d.things.map((t) => (t.id === id ? { ...next, id, added: t.added } : t));
  const asked = (t: RecallThing) => same({ ...t, model: undefined, lot: undefined });
  const checks = d.checks.flatMap((c) => {
    if (c.id !== id) return [c];
    if (asked(was) !== asked(next) || kindOf(was) !== next.kind || c.notices.length < c.found.exact + c.found.brand) return [];
    const notices = rejudge(next, c.notices.map(asNotice));
    return [{ ...c, notices: notices.map((n) => asKept(n)), found: { ...c.found, exact: notices.filter((n) => n.strength === 'exact').length, brand: notices.filter((n) => n.strength === 'brand').length } }];
  });
  return { ...d, things, checks };
};

/** Keep what a check found for one thing. Only close matches are kept: "similar" is for looking around, not for watching. */
export const keepCheck = (d: BelongingsData, id: string, answer: RecallAnswer, areas: readonly RecallArea[]): BelongingsData => {
  if (!d.things.some((t) => t.id === id)) return d;
  const was = d.checks.find((c) => c.id === id);
  // Asked and answered whole: only then does a notice that is not in the answer go. Not when it came in part, or when
  // the register asked something back.
  const whole = new Set(answer.checks.filter((c) => c.state === 'ok').map((c) => c.source));
  const close = answer.notices.filter((n) => n.strength !== 'similar').map((n) => asKept(n));
  // What a register said last time still stands until it says otherwise.
  const kept = (was?.notices ?? []).filter((n) => !whole.has(n.source) && !close.some((c) => c.key === n.key));
  const row: OwnedCheck = {
    id,
    at: answer.checkedAt,
    areas: [...areas],
    found: { exact: answer.found.exact + kept.filter((n) => n.strength === 'exact').length, brand: answer.found.brand + kept.filter((n) => n.strength === 'brand').length, similar: answer.found.similar },
    notices: [...close.slice(0, NOTICES_KEPT), ...kept].slice(0, NOTICES_KEPT * 2),
    checks: answer.checks
  };
  return { ...d, checks: [...d.checks.filter((c) => c.id !== id), row] };
};

/**
 * An answer read again for the thing as it is now: with a model or a lot the register was never told. When some notices
 * were left out of a long answer, the counts still say how many there are.
 */
export const fitAnswer = (thing: RecallThing, answer: RecallAnswer): RecallAnswer => {
  const notices = rejudge({ ...thing, kind: answer.kind }, answer.notices);
  const [was, now] = [countByStrength(answer.notices), countByStrength(notices)];
  return { ...answer, thing: { ...thing, kind: answer.kind }, notices, found: { exact: answer.found.exact - was.exact + now.exact, brand: answer.found.brand - was.brand + now.brand, similar: answer.found.similar - was.similar + now.similar } };
};

const markId = (thing: string, notice: string): string => `${thing}|${notice}`;
export const markOf = (d: BelongingsData, thing: string, notice: string): NoticeMark | undefined => d.marks.find((m) => m.id === markId(thing, notice))?.as;
/** `null` takes the mark off. Reading a notice never undoes a stronger mark. */
export const markNotice = (d: BelongingsData, thing: string, notice: string, as: NoticeMark | null, today: string): BelongingsData => {
  const was = markOf(d, thing, notice);
  if (was === (as ?? undefined) || (as === 'seen' && was)) return d;
  const rest = d.marks.filter((m) => m.id !== markId(thing, notice));
  return { ...d, marks: as ? [...rest, { id: markId(thing, notice), thing, notice, as, on: today }] : rest };
};

export type ThingState = AnswerState | 'never' | 'handled';
export interface ThingView {
  thing: OwnedThing;
  name: string;
  check?: OwnedCheck;
  state: ThingState;
  /** Not "not mine" and not dealt with, closest first. */
  open: RecallNotice[];
  /** Of those, the ones not opened yet. */
  fresh: RecallNotice[];
  handled: RecallNotice[];
  missed: RecallSourceCheck[];
}

export const thingView = (d: BelongingsData, thing: OwnedThing): ThingView => {
  const check = d.checks.find((c) => c.id === thing.id);
  const all = (check?.notices ?? []).map(asNotice);
  const marked = (n: RecallNotice) => markOf(d, thing.id, n.id);
  const open = all.filter((n) => !['not_mine', 'done'].includes(marked(n) ?? ''));
  const answer: RecallAnswer | null = check ? { thing, kind: kindOf(thing), notices: open, found: check.found, checks: check.checks, checkedAt: check.at } : null;
  const state: ThingState = !answer ? 'never' : answerState(answer) === 'none' && all.length ? 'handled' : answerState(answer);
  return { thing, name: thingName(thing), ...(check ? { check } : {}), state, open, fresh: open.filter((n) => !marked(n)), handled: all.filter((n) => !open.includes(n)), missed: (check?.checks ?? []).filter((c) => c.state === 'missed' || c.state === 'part') };
};

const RANK: Record<ThingState, number> = { match: 1, close: 2, ask: 3, unsure: 4, never: 5, similar: 6, none: 6, handled: 7 };
/** What needs the person first: new matches, open ones, what could not be checked, then the rest as they were added. */
export const thingViews = (d: BelongingsData): ThingView[] =>
  d.things
    .map((t, i) => ({ v: thingView(d, t), i }))
    .sort((a, b) => (a.v.fresh.length ? 0 : 1) - (b.v.fresh.length ? 0 : 1) || RANK[a.v.state] - RANK[b.v.state] || a.i - b.i)
    .map(({ v }) => v);

/** The oldest of the last checks: "all of it was checked by then". */
export const checkedSince = (d: BelongingsData): string | undefined => (d.checks.length ? d.checks.map((c) => c.at).sort()[0] : undefined);

const few = (names: readonly string[]): string => (names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : listOf(names));
/** This line is read on a board and in the day's words, where anyone may look: which medicine it is stays on the list. */
const namesOf = (views: readonly ThingView[]): string => {
  const of = (kind: RecallKind) => views.filter((v) => kindOf(v.thing) === kind).length;
  const quiet = ([['medicine', 'medicine'], ['device', 'medical device']] as const).flatMap(([kind, word]) => (of(kind) ? [of(kind) === 1 ? `a ${word}` : `${of(kind)} ${word}s`] : []));
  return few([...views.filter((v) => !['medicine', 'device'].includes(kindOf(v.thing))).map((v) => v.name), ...quiet]);
};
export interface WatchLine { say: string; fresh: number; open: number }
/** The one sentence the list leads with: what is new, then what is open, then what is not known. */
export const watchLine = (d: BelongingsData, views = thingViews(d)): WatchLine => {
  const total = d.things.length;
  const fresh = views.filter((v) => v.fresh.length);
  const open = views.filter((v) => v.open.length);
  const never = views.filter((v) => v.state === 'never');
  const unsure = views.filter((v) => v.state === 'unsure' || v.state === 'ask');
  const count = { fresh: fresh.length, open: open.length };
  if (!total) return { say: 'Nothing on your list yet.', ...count };
  if (never.length === total) return { say: `${total} thing${total === 1 ? '' : 's'} on your list, not checked yet.`, ...count };
  const rest = [
    never.length ? `${never.length} not checked yet.` : '',
    unsure.length ? `${unsure.length} could not be fully checked.` : ''
  ].filter(Boolean).join(' ');
  const lead = fresh.length
    ? `New for ${namesOf(fresh)}.`
    : open.length
      ? `${open.length === 1 ? 'One thing' : `${open.length} things`} still to deal with: ${namesOf(open)}.`
      : `No open recall for ${total - never.length - unsure.length} of your ${total} thing${total === 1 ? '' : 's'}.`;
  return { say: [lead, rest].filter(Boolean).join(' '), ...count };
};

/** Every register behind the last checks, once, for the line that says what was covered. */
export const sourcesOf = (d: BelongingsData): string[] => [...new Set(d.checks.flatMap((c) => c.checks.filter((s) => s.state === 'ok' || s.state === 'part').map((s) => RECALL_SOURCES[s.source].covers)))];

/** What is sent to look one thing up: never the model or the lot, except where the register is asked by them (a car). */
export const questionFor = (t: OwnedThing): RecallThing => ({
  product: t.product,
  ...(t.brand ? { brand: t.brand } : {}),
  ...(t.year ? { year: t.year } : {}),
  ...kindRow(t)
});
