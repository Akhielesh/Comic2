// Finding the right US label for a name, at openFDA.
//
// One ingredient has hundreds of labels, one brand has several medicines, and "ibuprofen" is also in a cold syrup. So
// it goes in two steps. First the FDA is asked which medicines carry the name (a short count, no labels). From that,
// plain code takes the one that is meant: the ingredient by itself when its name was given, else what the brand holds
// most often, and it keeps the rest to say that they are something else. Only then are labels read, a few of the ones
// sold over the counter and a few for prescription, and the best of each is chosen: the same ingredients, the strength
// and the form that were asked for, the brand that was named, the fullest, the newest. A label for another strength is
// said to be one and loses its directions, because "10 tablets a day" of 325 mg is far too much of 500 mg. A label for
// another form (eye drops for tablets) is not shown as the answer at all.
//
// A name goes out as few times as possible and only to openFDA; a name nobody there knows also goes to the spelling
// service of the National Library of Medicine. Nothing is asked on a timer, answers are kept in memory, and no name is
// ever written to a log or put into an error.

import type { MedicineAnswer, MedicineKind, MedicineLabel, MedicineSupply } from '../../../../apiTypes.js';
import { amountFit, askedFor, formFit, formOf, ROUTE_WORDS, waysToWrite, type AskedFor, type Fit } from '../../../../shared/medicines/asked.js';
import { coreOf, isPlantOrFood, readable, saltOf, sameSet, splitIngredients, usNameOf } from '../../../../shared/medicines/names.js';
import { TtlCache } from '../../lib/cache.js';
import { envKey, failureReason, fetchTextCapped, HttpBodyError, HttpStatusError } from '../tools/http.js';
import { askSources } from '../tools/sources.js';
import { isSetId, plainText, readLabel, strengthIn, type ReadLabel, type Room } from './label.js';

const HOUR = 3_600_000;
const MB = 1024 * 1024;
const FDA = 'https://api.fda.gov/drug';
const JSON_TYPES = /^(?:application\/(?:[\w.+-]*\+)?json|text\/(?:plain|json))/i;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** What the FDA answers, or null for its "no matches". */
const askFda = async (path: string, params: Record<string, string>, maxBytes: number, timeoutMs: number): Promise<Rec | null> => {
  const key = envKey('OPENFDA_API_KEY');
  const query = Object.entries({ ...(key ? { api_key: key } : {}), ...params }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%20/g, '+')}`).join('&');
  let text: string;
  let cut = false;
  try {
    ({ text, truncated: cut } = await fetchTextCapped(`${FDA}/${path}.json?${query}`, { maxBytes, timeoutMs, accept: 'application/json', contentTypes: JSON_TYPES }));
  } catch (err) {
    if (err instanceof HttpStatusError && err.status === 404 && /NOT_FOUND|no matches/i.test(err.detail)) return null;
    throw err;
  }
  if (cut) throw new HttpBodyError('api.fda.gov sent more than fits');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpBodyError('api.fda.gov sent something that could not be read');
  }
  if (!isRec(body) || !Array.isArray(body.results)) throw new HttpBodyError('api.fda.gov sent something else than labels');
  return body;
};

const quote = (s: string): string => `"${s.replace(/["\\]/g, ' ').trim()}"`;
/** Every word of it, in any order. */
const all = (field: string, words: readonly string[]): string => words.map((w) => `${field}:${quote(w)}`).join(' AND ');
const splitWords = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter((w) => w.length > 1 || /\d/.test(w)).slice(0, 7);

// ------------------------------------------------ which medicines have the name ---

export interface NamedMedicine { ingredients: string[]; terms: string[]; count: number }
/** The FDA's own ways to write one medicine, put together. */
export const gatherNames = (rows: readonly unknown[]): NamedMedicine[] => {
  const by = new Map<string, NamedMedicine>();
  for (const r of rows) {
    if (!isRec(r) || typeof r.term !== 'string') continue;
    const ingredients = splitIngredients(r.term);
    if (!ingredients.length) continue;
    const key = [...ingredients].sort().join('+');
    const had = by.get(key) ?? { ingredients, terms: [], count: 0 };
    by.set(key, { ingredients: had.ingredients, terms: [...had.terms, r.term], count: had.count + (Number(r.count) || 0) });
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
};

const bag = (names: readonly string[]): string => names.flatMap((n) => n.split(' ')).sort().join(' ');
export interface Choice { meant: NamedMedicine; /** The name is the ingredient itself, not a brand. */ byIngredient: boolean; siblings: string[][] }
/** The one that was meant, and what else goes by the name. */
export const chooseMedicine = (asked: string, found: readonly NamedMedicine[]): Choice | null => {
  if (!found.length) return null;
  const wanted = bag(splitIngredients(asked));
  const exact = found.find((f) => bag(f.ingredients) === wanted);
  if (exact) return { meant: exact, byIngredient: true, siblings: [] };
  const words = wanted.split(' ');
  const [meant, ...rest] = found;
  // "Insulin" is part of many names: the most common is shown, and the others are named.
  const byIngredient = found.every((f) => words.every((w) => bag(f.ingredients).split(' ').includes(w)));
  return { meant, byIngredient, siblings: rest.slice(0, 6).map((r) => r.ingredients) };
};

const namesKept = new TtlCache<{ found: NamedMedicine[]; asOf?: string }>(24 * HOUR, 300);
const isoDay = (v: unknown): string | undefined => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined);
const metaDay = (body: Rec): string | undefined => isoDay(isRec(body.meta) ? body.meta.last_updated : undefined);
const askNames = (name: string, timeoutMs: number): Promise<{ found: NamedMedicine[]; asOf?: string }> => {
  const brand = splitWords(name).filter((w) => !/^\d[\d.,]*(?:mg|mcg|g|ml)?$/.test(w) && !['mg', 'mcg', 'ml'].includes(w));
  const generic = splitIngredients(name).flatMap((i) => i.split(' '));
  return namesKept.getOrSet(`${brand.join(' ')}|${generic.join(' ')}`, async () => {
    const either = [brand.length ? `(${all('openfda.brand_name', brand)})` : '', generic.length ? `(${all('openfda.generic_name', generic)})` : ''].filter(Boolean).join(' ');
    const body = await askFda('label', { search: either, count: 'openfda.generic_name.exact', limit: '100' }, MB, timeoutMs);
    return body ? { found: gatherNames(body.results as unknown[]), ...(metaDay(body) ? { asOf: metaDay(body) } : {}) } : { found: [] };
  });
};

// ------------------------------------------------------------- reading labels ---

/** Labels are read at their full length once; what the card carries is cut later, by how many there are. */
type Raw = Rec;
interface Batch { rows: Raw[]; asOf?: string }
// A handful of labels, each up to a few hundred kilobytes: few are kept, for a day.
const labelsKept = new TtlCache<Batch>(24 * HOUR, 30);

/** Only the fields that are used stay in memory. The rest of a label is tables, references and studies. */
const USED =
  /^(?:set_id|version|effective_time|openfda|spl_product_data_elements|boxed_warning|contraindications|warnings(?:_and_cautions)?|precautions|general_precautions|do_not_use|ask_doctor(?:_or_pharmacist)?|when_using|stop_use|pregnancy(?:_or_breast_feeding)?|lactation|nursing_mothers|keep_out_of_reach_of_children|indications_and_usage|purpose|dosage_and_administration(?:_table)?|drug_interactions(?:_table)?|drug_and_or_laboratory_test_interactions|clinical_pharmacology|pharmacokinetics|adverse_reactions|overdosage|storage_and_handling|how_supplied|dosage_forms_and_strengths|active_ingredient|inactive_ingredient|description|information_for_patients|spl_medguide|spl_patient_package_insert|spl_unclassified_section|other_information)$/;
const FIELD_MAX = 90_000;
const slim = (row: Rec): Raw => {
  const out: Raw = {};
  for (const [k, v] of Object.entries(row)) {
    if (!USED.test(k)) continue;
    out[k] = Array.isArray(v) ? v.slice(0, 6).map((x) => (typeof x === 'string' ? x.slice(0, FIELD_MAX) : x)) : typeof v === 'string' ? v.slice(0, FIELD_MAX) : v;
  }
  return out;
};

const askLabels = (search: string, limit: number, timeoutMs: number): Promise<Batch> =>
  labelsKept.getOrSet(`${limit}|${search}`, async () => {
    const get = (n: number) => askFda('label', { search, sort: 'effective_time:desc', limit: String(n) }, 7 * MB, timeoutMs);
    let body: Rec | null;
    try {
      body = await get(limit);
    } catch (err) {
      // Some labels are very long. One of them is still worth having.
      if (!(err instanceof HttpBodyError) || limit === 1) throw err;
      body = await get(1);
    }
    return body ? { rows: (body.results as unknown[]).filter(isRec).map(slim), ...(metaDay(body) ? { asOf: metaDay(body) } : {}) } : { rows: [] };
  });

const KIND_WORD: Record<MedicineKind, string> = { otc: 'OTC', rx: 'PRESCRIPTION' };
const HOW_MANY: Record<MedicineKind, number> = { otc: 6, rx: 4 };
/** Only labels that name the strength and the form that were asked for. Asked first; without an answer the wider question follows. */
const narrowed = (kind: MedicineKind, want: AskedFor): string[] => {
  const fields = kind === 'otc' ? ['active_ingredient'] : ['dosage_forms_and_strengths', 'how_supplied', 'description'];
  const [first] = want.amounts;
  return [
    ...(first ? [`(${fields.flatMap((f) => waysToWrite(first).map((w) => `${f}:${quote(w)}`)).join(' ')})`] : []),
    ...(want.ways.length ? [`(${want.ways.flatMap((w) => ROUTE_WORDS[w]).map((r) => `openfda.route:${quote(r)}`).join(' ')})`] : [])
  ];
};
const labelSearch = (kind: MedicineKind, choice: Choice, name: string, exact: boolean, more: readonly string[] = []): string => {
  // "Metoprolol succinate" and "metoprolol tartrate" are taken differently, so a salt that was named is kept to.
  const salts = saltOf(name);
  const named = salts.length ? choice.meant.terms.filter((t) => salts.every((s) => saltOf(t).includes(s))) : [];
  const terms = exact ? (named.length ? named : choice.meant.terms).slice(0, 5).map((t) => `openfda.generic_name.exact:${quote(t)}`) : [`(${all('openfda.generic_name', choice.meant.ingredients.flatMap((i) => i.split(' ')))})`];
  return [`openfda.product_type:${quote(KIND_WORD[kind])}`, `(${terms.join(' ')})`, ...(choice.byIngredient ? [] : [`(${all('openfda.brand_name', splitWords(name))})`]), ...more].join(' AND ');
};

// ------------------------------------------------------------- the best label ---

interface Wanted { ingredients: readonly string[]; name: string; salts: readonly string[]; /** Strength and form, when they were said. */ as?: AskedFor }
type Readable = { label: MedicineLabel; row?: Raw } & Partial<Pick<ReadLabel, 'amounts' | 'form'>>;
/** How a label fits the strength and the form that were asked for. */
const fitOf = (x: Readable, as: AskedFor | undefined): { strength: Fit; form: Fit } =>
  as ? { strength: amountFit(as.amounts, x.amounts ?? []), form: formFit(as, x.form ?? { ways: [], bodies: [] }) } : { strength: 'same', form: 'same' };
const FIT: Record<Fit, number> = { same: 2, unknown: 1, other: 0 };
const saltsOfRow = (row: Raw): string[] => {
  const g = isRec(row.openfda) ? row.openfda.generic_name : undefined;
  return (Array.isArray(g) ? g : [g]).flatMap((x) => (typeof x === 'string' ? saltOf(x) : []));
};
/** Best first. Only labels with exactly the ingredients that were meant. */
export const rankLabels = <T extends Readable>(read: readonly T[], wanted: Wanted): T[] => {
  const plain = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const asked = plain(wanted.name);
  const score = (x: T): number => {
    const brand = plain(x.label.brand);
    const salts = x.row ? saltsOfRow(x.row) : [];
    const fit = fitOf(x, wanted.as);
    return (
      FIT[fit.form] * 400 + FIT[fit.strength] * 200 +
      // With no form asked for, the one that is swallowed is meant, and its warnings are the fuller ones.
      (wanted.as && !wanted.as.ways.length && x.form ? (x.form.ways.includes('mouth') ? 100 : 0) + (x.form.slow && !wanted.as.slow ? 0 : 6) : 0) +
      (wanted.salts.length && wanted.salts.every((s) => salts.includes(s)) ? 40 : 0) +
      (brand && brand === asked ? 20 : brand && asked && brand.startsWith(`${asked} `) ? 8 : 0) +
      Math.min(x.label.parts.length, 9) +
      (x.label.parts.some((p) => p.texts.some((t) => t.reader === 'people')) ? 3 : 0)
    );
  };
  return read.filter((x) => sameSet(x.label.ingredients, wanted.ingredients)).sort((a, b) => score(b) - score(a) || (b.label.date ?? '').localeCompare(a.label.date ?? ''));
};

// -------------------------------------------------------------- one medicine ---

export interface Ask { medicine: string; version?: MedicineKind; /** The label the person chose. */ label?: string }
export interface Looked { answer: MedicineAnswer; read: ReadLabel[]; asOf?: string }
/** Room while choosing: only whether a part is there counts. */
const SMALL: Room = { people: 300, professionals: 300 };

const near = async (name: string, timeoutMs: number): Promise<string[]> => {
  const { text } = await fetchTextCapped(`https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(name)}`, { maxBytes: 200_000, timeoutMs, accept: 'application/json', contentTypes: JSON_TYPES });
  const body: unknown = JSON.parse(text);
  const group = isRec(body) && isRec(body.suggestionGroup) ? body.suggestionGroup : {};
  const list = isRec(group.suggestionList) ? group.suggestionList.suggestion : undefined;
  return [...new Set((Array.isArray(list) ? list : [list]).map((s) => plainText(s)).filter((s) => s && s.length < 60 && s.toLowerCase() !== name.toLowerCase()))].slice(0, 5);
};
const nearKept = new TtlCache<string[]>(24 * HOUR, 200);

/**
 * Labels the FDA has not matched to a product carry the name only in their own words: brand, ingredient, then everything
 * else that is in it. A name counts as the brand or as an active ingredient. "Turmeric" as a colour in a hand sanitizer
 * does not make that label one about turmeric.
 */
const unmatched = async (name: string, timeoutMs: number): Promise<Raw[]> => {
  const words = splitWords(name);
  if (!words.length) return [];
  const { rows } = await askLabels(all('spl_product_data_elements', words), 4, timeoutMs);
  return rows.filter((r) => {
    const text = (v: unknown): string => plainText(Array.isArray(v) ? v[0] : v);
    const says = text(r.spl_product_data_elements).toLowerCase().split(/[^\p{L}\p{N}'-]+/u);
    const fda = isRec(r.openfda) ? r.openfda : {};
    const active = [...strengthIn(text(r.active_ingredient)).map((x) => x.name), text(fda.generic_name)].flatMap(splitIngredients);
    if (active.some((i) => sameSet(i.split(' '), words) || i === coreOf(name))) return true;
    // The brand stands first, and what is in it follows at once.
    return words.every((w, i) => says[i] === w) && active.some((i) => i.split(' ')[0] === says[words.length]);
  });
};

const capital = (s: string): string => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const later = (until: number, most: number): number => Math.max(1_000, Math.min(most, until - Date.now()));

/** One medicine. Never throws, except for the person's own stop: what went wrong is in the answer, without the name. */
export const lookUp = async (ask: Ask, room: Room, until: number, signal?: AbortSignal): Promise<Looked> => {
  const asked = ask.medicine;
  const want = askedFor(asked);
  const usName = usNameOf(want.bare) ?? usNameOf(asked);
  const name = usName ?? want.bare;
  const strength = want.amounts.map((a) => a.said).join(' and ');
  // The strength is not part of the name on the card: it may be another one than the label's.
  const base = { asked, name: capital(readable(want.bare)), ...(usName ? { usName } : {}), ...(strength ? { strength } : {}), labels: [] as MedicineLabel[] };
  const missed = (err: unknown): Looked => {
    signal?.throwIfAborted();
    return { answer: { ...base, state: 'missed', why: failureReason(err) }, read: [] };
  };

  let choice: Choice | null;
  let asOf: string | undefined;
  try {
    const named = await askNames(name, later(until, 7_000));
    choice = chooseMedicine(name, named.found);
    // "Green tea" is in the brand of a sunscreen. A plant or a food is only looked up as what is in a medicine.
    if (choice && !choice.byIngredient && isPlantOrFood(name)) choice = null;
    asOf = named.asOf;
  } catch (err) {
    return missed(err);
  }
  signal?.throwIfAborted();

  const rows: Partial<Record<MedicineKind, Raw[]>> = {};
  const unread: MedicineKind[] = [];
  let why: string | undefined;
  let wanted: Wanted = { ingredients: choice?.meant.ingredients ?? splitIngredients(name), name, salts: saltOf(name), as: want };
  if (choice) {
    const c = choice;
    const narrow = (kind: MedicineKind) => narrowed(kind, want);
    const swallowed = (row: Raw): boolean => {
      const r = isRec(row.openfda) ? row.openfda.route : undefined;
      return formOf((Array.isArray(r) ? r : [r]).filter((x): x is string => typeof x === 'string'), []).ways.includes('mouth');
    };
    /** One version, with the strength and form that were asked for when the FDA has such a label, else what there is. */
    const readKind = async (kind: MedicineKind, exact: boolean, ms: number): Promise<Batch> => {
      const most = HOW_MANY[kind];
      if (narrow(kind).length) {
        const close = await askLabels(labelSearch(kind, c, name, exact, narrow(kind)), most, ms);
        if (close.rows.length) return close;
      }
      const wide = await askLabels(labelSearch(kind, c, name, exact), most, ms);
      // The newest few are all creams or drops, and there may be tablets behind them.
      if (want.ways.length || wide.rows.length < most || wide.rows.some(swallowed)) return wide;
      const taken = await askLabels(labelSearch(kind, c, name, exact, [`openfda.route:${quote('ORAL')}`]), 2, ms);
      return { ...wide, rows: [...taken.rows, ...wide.rows] };
    };
    const readKinds = async (exact: boolean): Promise<void> => {
      const got = await askSources<{ kind: MedicineKind; batch: Batch }>(
        // Shared and kept, so one person's stop ends the wait and not the read.
        (['otc', 'rx'] as const).map((kind) => ({ name: kind, ask: async (_s, ms) => ({ kind, batch: await readKind(kind, exact, ms) }) })),
        { enough: () => false, signal, totalMs: later(until, 10_000), eachMs: later(until, 9_000), extraMs: 10_000, together: 2 }
      );
      signal?.throwIfAborted();
      unread.length = 0;
      for (const { value } of got.answers) {
        rows[value.kind] = value.batch.rows;
        asOf ??= value.batch.asOf;
      }
      for (const m of got.missed) {
        unread.push(m.source as MedicineKind);
        why ??= m.reason;
      }
    };
    await readKinds(true);
    // The FDA names this medicine and gave no label for the exact spelling: ask with looser words, once.
    if (!unread.length && !rows.otc?.length && !rows.rx?.length && until - Date.now() > 2_000) await readKinds(false);
  } else {
    try {
      const loose = await unmatched(name, later(until, 7_000));
      rows.rx = loose;
    } catch (err) {
      return missed(err);
    }
  }

  const candidates = Object.values(rows).flatMap((list) => (list ?? []).flatMap((row) => {
    const r = readLabel(row, SMALL);
    return r ? [{ ...r, row }] : [];
  }));
  if (!choice && candidates.length) wanted = { ...wanted, ingredients: candidates.find((c) => sameSet(c.label.ingredients, splitIngredients(name)))?.label.ingredients ?? candidates[0].label.ingredients };
  const ranked = rankLabels(candidates, wanted);

  // The label the person picked stands in for ours of the same kind.
  let picked: Raw | undefined = ask.label ? ranked.find((r) => r.label.id === ask.label!.toLowerCase())?.row : undefined;
  if (ask.label && !picked && isSetId(ask.label)) {
    try {
      const row = (await askLabels(`set_id:${quote(ask.label)}`, 1, later(until, 7_000))).rows[0];
      const own = row && readLabel(row, SMALL);
      if (own && sameSet(own.label.ingredients, wanted.ingredients)) picked = row;
    } catch {
      // Ours is shown, and its own name and date say which one it is.
    }
    signal?.throwIfAborted();
  }

  const choiceOf = ({ label: l }: { label: MedicineLabel }) => ({ id: l.id, ...(l.brand ? { brand: l.brand } : {}), ...(l.maker ? { maker: l.maker } : {}), ...(l.kind ? { kind: l.kind } : {}), ...(l.date ? { date: l.date } : {}), ...(l.strength ? { strength: l.strength } : {}), ...(l.form ? { form: l.form } : {}) });
  const chosen: Raw[] = [];
  for (const kind of ['otc', 'rx', undefined] as const) {
    if (!kind && chosen.length) break;
    // Eye drops are no answer to a question about tablets.
    const best = ranked.find((r) => r.label.kind === kind && fitOf(r, want).form !== 'other')?.row;
    const mine = picked && readLabel(picked, SMALL)?.label.kind === kind ? picked : best;
    if (mine) chosen.push(mine);
  }
  const read = chosen.flatMap((row) => {
    const r = readLabel(row, room);
    if (!r) return [];
    const fit = fitOf(r, want);
    if (fit.strength === 'same' && fit.form === 'same') return [r];
    // Its amounts are for something else than what was asked about, unless the person chose this very label.
    const withheld = row !== picked;
    const other = { ...(fit.strength !== 'same' && strength ? { strength } : {}), ...(fit.form !== 'same' && want.said ? { form: want.said } : {}), ...(fit.strength !== 'other' && fit.form !== 'other' ? { unsure: true } : {}), ...(withheld ? { withheld } : {}) };
    const { limits, ...rest } = r.label;
    return [{ ...r, label: { ...(withheld ? { ...rest, parts: rest.parts.filter((p) => p.id !== 'how') } : r.label), other } }];
  });
  if (!read.length && ranked.length) {
    return { answer: { ...base, state: 'none', otherForm: want.said ?? '', choices: ranked.slice(0, 4).map(choiceOf), ...(unread.length ? { unread, ...(why ? { why } : {}) } : {}) }, read: [], ...(asOf ? { asOf } : {}) };
  }
  if (!read.length) {
    if (unread.length) return { answer: { ...base, state: 'missed', ...(why ? { why } : {}) }, read: [], ...(asOf ? { asOf } : {}) };
    const like = until - Date.now() > 1_500 ? await nearKept.getOrSet(name.toLowerCase(), () => near(name, later(until, 4_000))).catch(() => []) : [];
    signal?.throwIfAborted();
    return { answer: { ...base, state: 'none', ...(like.length ? { near: like } : {}) }, read: [], ...(asOf ? { asOf } : {}) };
  }

  // The version that was asked for first, else the one with the brand's own name, else the one people buy themselves.
  const lead = (l: MedicineLabel): number => (l.other ? 0 : 8) + (ask.version ? Number(l.kind === ask.version) * 4 : 0) + (picked && l.id === ask.label?.toLowerCase() ? 2 : 0) + Number(!choice?.byIngredient && coreOf(l.brand ?? '') === coreOf(name));
  read.sort((a, b) => lead(b.label) - lead(a.label));
  const shown = new Set(read.map((r) => r.label.id));
  const choices = ranked
    .filter((r) => !shown.has(r.label.id))
    .slice(0, 5)
    .map(choiceOf);
  const labels = read.map((r) => r.label);
  // A brand is written the way its label writes it: "NyQuil" for "nyquil".
  const onLabel = labels[0].brand?.slice(0, want.bare.length);
  const shownName = onLabel?.toLowerCase() === want.bare.toLowerCase() ? readable(onLabel) : readable(want.bare);
  return {
    answer: {
      ...base,
      name: capital(shownName),
      state: 'found',
      labels,
      ...(unread.length ? { unread, ...(why ? { why } : {}) } : {}),
      ...(choices.length ? { choices } : {}),
      ...(choice?.siblings.length ? { siblings: choice.siblings } : {})
    },
    read,
    ...(asOf ? { asOf } : {})
  };
};

// ----------------------------------------------------------------- shortages ---

const supplyKept = new TtlCache<MedicineSupply>(6 * HOUR, 120);
const usDay = (v: unknown): string | undefined => {
  const s = plainText(v);
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  const packed = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return us ? `${us[3]}-${us[1]}-${us[2]}` : packed ? `${packed[1]}-${packed[2]}-${packed[3]}` : isoDay(s);
};
/** The entries that are not over. A status nobody has seen before counts as not over, in the FDA's own word. */
export const readSupply = (results: readonly unknown[], ingredients: readonly string[]): MedicineSupply['rows'] =>
  results.flatMap((r) => {
    if (!isRec(r)) return [];
    const status = plainText(r.status);
    if (!status || /resolved/i.test(status)) return [];
    const of = splitIngredients(plainText(r.generic_name));
    if (of.length && !ingredients.every((i) => of.some((o) => o === i || o.startsWith(`${i} `)))) return [];
    const say = (v: unknown, max: number) => plainText(Array.isArray(v) ? v[0] : v).slice(0, max) || undefined;
    return [{ status: status.slice(0, 60), what: say(r.presentation, 160) ?? say(r.dosage_form, 80), company: say(r.company_name, 80), reason: say(r.shortage_reason, 160), since: usDay(r.initial_posting_date), updated: usDay(r.update_date) }];
  });
export const askSupply = async (ingredients: readonly string[], until: number): Promise<MedicineSupply> => {
  try {
    return await supplyKept.getOrSet([...ingredients].sort().join('+'), async () => {
      const words = ingredients.flatMap((i) => i.split(' '));
      const body = await askFda('shortages', { search: all('generic_name', words), limit: '100' }, 3 * MB, later(until, 7_000));
      const rows = body ? readSupply(body.results as unknown[], ingredients) : [];
      return { state: rows.length ? 'listed' : 'not_listed', rows: rows.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')).slice(0, 12) };
    });
  } catch (err) {
    return { state: 'missed', rows: [], why: failureReason(err) };
  }
};

export const __resetMedicineSources = (): void => {
  for (const c of [namesKept, labelsKept, nearKept, supplyKept]) c.clear();
};
