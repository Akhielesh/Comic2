// The official recall registers, one reader each: ask, find the fields by name, hand back plain notices.
//
//  - US household goods: the Consumer Product Safety Commission (saferproducts.gov).
//  - US vehicles: NHTSA, asked for one make, model and year. The model is taken from the agency's own list first, since a
//    name it does not know looks the same as "no recalls".
//  - US food, medicines and devices: openFDA enforcement reports. For looking something up when a person asks. The FDA
//    says not to use them for alerts or to follow a recall to its end, so nothing here says that a recall is over.
//  - US meat, poultry and eggs: the USDA's list, read whole and kept for a day.
//  - EU goods and vehicles: Safety Gate's weekly reports. There is no search, so the latest weeks are read and kept.
//  - UK food: the Food Standards Agency's alerts.
//
// All of them are public data and none needs a key. Every read is limited in time and size, kept in memory, and made only
// because someone asked. A list that came back cut, or that does not reach back to the start, says how far it goes. The
// text is data from outside: it is cleaned, cut and shown, never followed.

import type { RecallNotice, RecallSourceId, RecallThing } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { isBuildWord, makeName, matchNames } from '../../../../shared/cars/names.js';
import { isPetFood, searchName, shortCompany, singular, wordsIn } from '../../../../shared/recalls/match.js';
import { RECALL_SOURCES } from '../../../../shared/recalls/sources.js';
import { stripTagsLinear } from './htmlScan.js';
import { envKey, fetchTextCapped, HttpBodyError, HttpStatusError } from './http.js';
import { decodeText } from './pageTree.js';

/** A notice as read, before anyone has said how well it fits. Its texts are whole; recalls.ts cuts them once they are judged. */
export type RawNotice = Omit<RecallNotice, 'strength' | 'why'>;
export interface SourceRead {
  notices: RawNotice[];
  /** Some of the answer was left out: too large, or one of its parts did not come. */
  part?: boolean;
  /** What was left out, in words. Absent: only part of its list came. */
  why?: string;
  /** The oldest day it reaches back to. Absent: to the start. */
  from?: string;
  asOf?: string;
  /** The person has to give one more thing; `names` are the register's own to choose from. */
  ask?: boolean;
  names?: string[];
}
export interface Look {
  thing: RecallThing;
  /** Only notices from this day on. */
  since?: string;
  timeoutMs: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;

// ------------------------------------------------------------ reading ---

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** A field by any of its names, whatever the capitals. */
const pick = (o: unknown, ...names: string[]): unknown => {
  if (!isRec(o)) return undefined;
  for (const name of names) if (o[name] !== undefined && o[name] !== null) return o[name];
  const lower = names.map((n) => n.toLowerCase());
  for (const [key, value] of Object.entries(o)) if (value !== undefined && value !== null && lower.includes(key.toLowerCase())) return value;
  return undefined;
};

/** One line of plain text: tags, character codes and control characters gone. */
export const clean = (v: unknown): string => {
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return '';
  const once = decodeText(v);
  // Some fields hold HTML that was escaped once more.
  return decodeText(once.includes('<') ? stripTagsLinear(once, ' ') : once)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
};

/** The texts of a list, whether it holds words or objects with a name in them. */
const texts = (v: unknown, ...names: string[]): string[] => {
  const all = (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => clean(isRec(x) ? pick(x, ...names) : x)).filter(Boolean);
  return [...new Set(all)];
};
const some = (...values: (string | undefined)[]): string | undefined => values.filter(Boolean).join(' ') || undefined;

/** An address on one of these hosts, always https. Anything else is not linked. */
const pageOn = (v: unknown, hosts: RegExp): string | undefined => {
  if (typeof v !== 'string' || !v) return undefined;
  try {
    const u = new URL(v.trim().replace(/^http:/i, 'https:'));
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.test(u.hostname.toLowerCase()) ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const realDay = (y: number, m: number, d: number): string | undefined => {
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
/** "2024-03-14T00:00:00", "20240314", "/Date(1710374400000)/" as a day. A date written 03/04/2024 is not read here: see nhtsaDays. */
export const isoDay = (v: unknown): string | undefined => {
  const s = clean(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (iso) return realDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const ms = /^\/Date\((-?\d+)/.exec(s);
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10);
  const words = /^(?:\w+,?\s+)?(\d{1,2}\s+[A-Za-z]{3,9}|[A-Za-z]{3,9}\s+\d{1,2},?)\s+(\d{4})/.exec(s);
  if (words) {
    const t = Date.parse(`${words[1].replace(',', '')} ${words[2]} 12:00 UTC`);
    if (Number.isFinite(t)) return new Date(t).toISOString().slice(0, 10);
  }
  return undefined;
};

/** The whole records of a JSON list that was cut off, and whether it was. */
export const readList = (text: string, truncated: boolean): { rows: unknown[]; cut: boolean } | null => {
  try {
    const body = JSON.parse(text) as unknown;
    if (Array.isArray(body)) return { rows: body, cut: false };
    // One record, or a list under a name of its own.
    const inner = isRec(body) ? Object.values(body).find(Array.isArray) : undefined;
    return isRec(body) ? { rows: (inner as unknown[] | undefined) ?? [], cut: false } : null;
  } catch {
    if (!truncated) return null;
  }
  const start = text.indexOf('[');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let end = -1;
  for (let i = start + 1; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 92) i += 1;
      else if (c === 34) inString = false;
    } else if (c === 34) inString = true;
    else if (c === 123 || c === 91) depth += 1;
    else if (c === 125 || c === 93) {
      depth -= 1;
      if (depth === 0) end = i;
    }
  }
  if (end < 0) return { rows: [], cut: true };
  try {
    return { rows: JSON.parse(`${text.slice(start, end + 1)}]`) as unknown[], cut: true };
  } catch {
    return null;
  }
};

const JSON_TYPES = /json|text\/plain/i;
const getList = async (url: string, maxBytes: number, timeoutMs: number): Promise<{ rows: unknown[]; cut: boolean }> => {
  const { text, truncated } = await fetchTextCapped(url, { maxBytes, timeoutMs, accept: 'application/json', contentTypes: JSON_TYPES });
  const list = readList(text, truncated);
  if (!list) throw new HttpBodyError(`${new URL(url).hostname} sent something else than a list`);
  return list;
};

const ADVICE = /\b(?:urged not to|should not|do not (?:eat|use|consume|drink)|don'?t (?:eat|use|drink)|should (?:be )?(?:thrown|throw|discard|return|stop|contact|immediately)|stop using|throw (?:it|them) away|return (?:it|them|the product)|advised not to|asked to)\b/i;
/** The sentences of a notice that tell people what to do, as written. Abbreviations with a full stop do not end one. */
export const adviceIn = (text: string | undefined): string | undefined => {
  const sentences = (text ?? '').split(/(?<=[a-z0-9)”"][.!?])\s+(?=[A-Z“"])/);
  const found = sentences.filter((s) => ADVICE.test(s)).slice(0, 2).join(' ').trim();
  return found || undefined;
};

// -------------------------------------------------- US household goods ---

const CPSC = 'https://www.saferproducts.gov/RestWebServices/Recall';
const CPSC_HOSTS = /(?:^|\.)(?:cpsc|saferproducts)\.gov$/;

export const readCpsc = (raw: unknown): RawNotice | null => {
  const number = clean(pick(raw, 'RecallNumber'));
  const key = number || clean(pick(raw, 'RecallID'));
  const title = clean(pick(raw, 'Title'));
  if (!key || !title) return null;
  const products = pick(raw, 'Products');
  const list = Array.isArray(products) ? products : [];
  const codes = [...texts(list, 'Model'), ...texts(pick(raw, 'ProductUPCs'), 'UPC'), ...texts(list, 'Description')].join('; ');
  const description = clean(pick(raw, 'Description'));
  const remedy = texts(pick(raw, 'Remedies'), 'Name').join(' ');
  const image = (Array.isArray(pick(raw, 'Images')) ? (pick(raw, 'Images') as unknown[]) : []).map((i) => pageOn(isRec(i) ? pick(i, 'URL') : i, CPSC_HOSTS)).find(Boolean);
  const names = texts(list, 'Name');
  return {
    id: `cpsc:${key}`,
    source: 'cpsc',
    ...(number ? { number } : {}),
    title,
    date: isoDay(pick(raw, 'RecallDate')),
    url: pageOn(pick(raw, 'URL'), CPSC_HOSTS) ?? RECALL_SOURCES.cpsc.page,
    products: names.length ? names : texts(list, 'Type'),
    companies: [...new Set([...texts(pick(raw, 'Manufacturers'), 'Name'), ...texts(pick(raw, 'Importers'), 'Name'), ...texts(pick(raw, 'Distributors'), 'Name')].map(shortCompany))].filter(Boolean),
    codes: codes || undefined,
    hazard: texts(pick(raw, 'Hazards'), 'Name').join(' ') || undefined,
    remedy: remedy || adviceIn(description),
    offer: texts(pick(raw, 'RemedyOptions'), 'Option', 'Name').join(' or ') || undefined,
    contact: clean(pick(raw, 'ConsumerContact')) || undefined,
    injuries: texts(pick(raw, 'Injuries'), 'Name').join(' ') || undefined,
    units: texts(list, 'NumberOfUnits').join('; ') || undefined,
    sold: some(clean(pick(raw, 'SoldAtLabel')), texts(pick(raw, 'Retailers'), 'Name').join('; ')),
    image,
    text: description || undefined
  };
};

const cpscKept = new TtlCache<{ notices: RawNotice[]; from?: string; cut: boolean }>(12 * HOUR, 80);
/**
 * Every notice with these words in one field. A list too large to read whole is asked for again from a later day, so
 * what is missing is always the oldest part and the answer can say where it starts.
 */
const cpscBy = (field: 'ProductName' | 'RecallTitle', words: string, timeoutMs: number, now = Date.now()): Promise<{ notices: RawNotice[]; from?: string; cut: boolean }> =>
  cpscKept.getOrSet(`${field}|${words.toLowerCase()}`, async () => {
    const until = Date.now() + timeoutMs;
    const read = async (from?: string) => {
      const query = `format=json&${field}=${encodeURIComponent(words)}${from ? `&RecallDateStart=${from}` : ''}`;
      const { rows, cut } = await getList(`${CPSC}?${query}`, 5 * MB, Math.max(1, until - Date.now()));
      return { notices: rows.flatMap((r) => readCpsc(r) ?? []), ...(from ? { from } : {}), cut };
    };
    const all = await read();
    if (!all.cut) return all;
    const from = new Date(now - 4 * 365 * DAY).toISOString().slice(0, 10);
    return read(from).catch(() => all);
  });

const either = async (reads: Promise<{ notices: RawNotice[]; from?: string; cut: boolean }>[]): Promise<SourceRead> => {
  const done = await Promise.allSettled(reads);
  const good = done.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []));
  if (!good.length) throw (done[0] as PromiseRejectedResult).reason;
  const notices = [...new Map(good.flatMap((g) => g.notices).map((n) => [n.id, n])).values()];
  const from = good.flatMap((g) => g.from ?? []).sort().at(-1);
  return { notices, ...(good.length < reads.length || good.some((g) => g.cut) ? { part: true } : {}), ...(from ? { from } : {}) };
};

const cpscEither = (words: string, timeoutMs: number): Promise<SourceRead> => either([cpscBy('RecallTitle', words, timeoutMs), cpscBy('ProductName', words, timeoutMs)]);
export const askCpsc = async ({ thing, timeoutMs }: Look): Promise<SourceRead> => {
  const brand = (thing.brand ?? '').trim();
  const kind = searchName(thing.product);
  if (!brand) return cpscEither(kind, timeoutMs);
  const until = Date.now() + timeoutMs;
  // "Black+Decker" and "Black & Decker" are written both ways, so a brand with a sign in it goes by its first word.
  const own = await cpscEither(/[^\p{L}\p{N}\s'’.-]/u.test(brand) ? wordsIn(brand)[0] : brand.replace(/[‘’]/g, "'"), timeoutMs);
  const left = until - Date.now();
  if (own.notices.length || left < 1_500) return own;
  // Nothing at all under that name: it may be misspelled, or sold under another one. The same kind of thing is shown
  // then, as similar. It is an extra, so its failure takes nothing away from the answer.
  const others = await cpscEither(kind, left).catch(() => null);
  return others ? { ...own, notices: others.notices } : own;
};

// --------------------------------------------------------- US vehicles ---

const NHTSA = 'https://api.nhtsa.gov';
const compact = (s: string): string => wordsIn(s).join('');
const yes = (v: unknown): boolean => v === true || v === 1 || /^(?:true|yes|y|1)$/i.test(clean(v));

/**
 * The agency's dates, which come as 07/03/2019. Whether that is March or July is settled by the other dates of the same
 * answer: one with a part over twelve shows the order for all. When none does, only the year is certain.
 */
export const nhtsaDays = (values: readonly unknown[]): (string | undefined)[] => {
  const parts = values.map((v) => /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(clean(v)));
  const dayFirst = parts.some((p) => p && Number(p[1]) > 12);
  const monthFirst = parts.some((p) => p && Number(p[2]) > 12);
  return values.map((v, i) => {
    const p = parts[i];
    if (!p) return isoDay(v);
    const [a, b, y] = [Number(p[1]), Number(p[2]), Number(p[3])];
    if (a === b) return realDay(y, a, b);
    if (dayFirst === monthFirst) return realDay(y, 1, 1) ? String(y) : undefined;
    return dayFirst ? realDay(y, b, a) : realDay(y, a, b);
  });
};

/** "AIR BAGS:FRONTAL:DRIVER SIDE" is "Air bags: frontal, driver side". */
const partWords = (component: string): string => {
  const [first, ...rest] = component.toLowerCase().split(':').map((s) => s.trim()).filter(Boolean);
  if (!first) return '';
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}${rest.length ? `: ${rest.join(', ')}` : ''}`;
};

export const readNhtsa = (body: unknown): RawNotice[] => {
  const rows = pick(body, 'results', 'Results');
  if (!Array.isArray(rows)) throw new HttpBodyError('api.nhtsa.gov sent something else than recalls');
  const days = nhtsaDays(rows.map((r) => pick(r, 'ReportReceivedDate')));
  const out = new Map<string, RawNotice>();
  rows.forEach((r, i) => {
    const number = clean(pick(r, 'NHTSACampaignNumber', 'CampaignNumber'));
    if (!number || out.has(number)) return;
    const vehicle = [clean(pick(r, 'ModelYear')), clean(pick(r, 'Make')), clean(pick(r, 'Model'))].filter(Boolean).join(' ');
    const summary = clean(pick(r, 'Summary'));
    const urgent = [
      yes(pick(r, 'parkIt')) ? 'Do not drive it until it is fixed.' : '',
      yes(pick(r, 'parkOutSide', 'parkOutside')) ? 'Park it outside, away from buildings, until it is fixed.' : ''
    ].filter(Boolean).join(' ');
    out.set(number, {
      id: `nhtsa:${number}`,
      source: 'nhtsa',
      number,
      title: partWords(clean(pick(r, 'Component'))) || summary.slice(0, 90) || `Recall ${number}`,
      date: days[i],
      url: `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(number)}`,
      products: vehicle ? [vehicle] : undefined,
      companies: texts(pick(r, 'Manufacturer')).map(shortCompany),
      hazard: clean(pick(r, 'Consequence', 'Conequence')) || undefined,
      remedy: clean(pick(r, 'Remedy')) || undefined,
      ...(yes(pick(r, 'overTheAirUpdate')) ? { offer: 'Update over the air' } : {}),
      ...(urgent ? { urgent } : {}),
      contact: clean(pick(r, 'Notes')) || undefined,
      text: summary || undefined
    });
  });
  return [...out.values()];
};

const nhtsaKept = new TtlCache<{ notices: RawNotice[] }>(6 * HOUR, 200);
const modelsKept = new TtlCache<string[]>(2 * DAY, 200);

const nhtsaModels = (make: string, year: number, timeoutMs: number): Promise<string[]> =>
  modelsKept.getOrSet(`${make.toLowerCase()}|${year}`, async () => {
    const { rows } = await getList(`${NHTSA}/products/vehicle/models?modelYear=${year}&make=${encodeURIComponent(make)}&issueType=r`, MB, timeoutMs);
    return [...new Set(rows.map((r) => clean(pick(r, 'model', 'Model'))).filter(Boolean))].sort();
  });

/** Names with all the words of the model asked for: its builds, and other cars with a longer name. */
const nearNames = (asked: string, known: readonly string[]): string[] => {
  const [want, words] = [compact(asked), wordsIn(asked)];
  return want ? known.filter((k) => compact(k).startsWith(want) || words.every((w) => wordsIn(k).includes(w))) : [];
};
/**
 * The register's names for the car a person means: the same name however it is spaced, with its builds ("F-150 REGULAR
 * CAB" and "F-150 SUPERCREW" are both the F-150). A longer name that is another car is never among them: an IONIQ 5 is not
 * an IONIQ 6. Empty when it is not clear which of several cars was meant.
 */
export const modelNames = (asked: string, known: readonly string[], make?: string): string[] => {
  const same = known.filter((k) => compact(k) === compact(asked));
  const mine = matchNames({ make: makeName(make) ?? make, model: asked }, known).filter((m) => m.fit === 'same' || m.more.every(isBuildWord)).map((m) => m.name);
  // "Silverado", with a 1500, a 2500 and a 3500 on the list: the number says which one, and it was not given.
  if (!same.length && nearNames(asked, known).some((k) => !mine.includes(k) && /\d/.test(compact(k).replace(compact(asked), '')))) return [];
  return [...new Set([...same, ...mine])];
};
/** Names of one car that are asked for, each one a call. */
const NAMES_ASKED = 8;

export const askNhtsa = async ({ thing, timeoutMs }: Look): Promise<SourceRead> => {
  const { brand: make, product: model, year } = thing;
  if (!make || !year || !model) return { notices: [], ask: true };
  const until = Date.now() + timeoutMs;
  const known = await nhtsaModels(make, year, Math.min(timeoutMs, 5_000)).catch(() => null);
  const listed = known ? modelNames(model, known, make) : [];
  // Asked by the person's own words too when the list has no such name: the list is a help, not a judge.
  const names = listed.length ? listed.slice(0, NAMES_ASKED) : [model];
  const near = nearNames(model, known ?? []);
  const choose = (near.length ? near : known ?? []).slice(0, 60);
  const reads = await Promise.allSettled(
    names.map((name) =>
      nhtsaKept.getOrSet(`${make}|${name}|${year}`.toLowerCase(), async () => {
        const url = `${NHTSA}/recalls/recallsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(name)}&modelYear=${year}`;
        const { text, truncated } = await fetchTextCapped(url, { maxBytes: 2 * MB, timeoutMs: Math.max(1, until - Date.now()), accept: 'application/json', contentTypes: JSON_TYPES });
        const list = readList(text, truncated);
        if (!list) throw new HttpBodyError('api.nhtsa.gov sent something else than recalls');
        return { notices: readNhtsa({ results: list.rows }) };
      })
    )
  );
  const good = reads.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!good.length) {
    // It turns down a name it does not know as a wrong request. That is a question back, not an outage.
    const why = (reads[0] as PromiseRejectedResult).reason as unknown;
    if (known && !listed.length && why instanceof HttpStatusError && (why.status === 400 || why.status === 404)) return { notices: [], ask: true, names: choose };
    throw why;
  }
  // One recall for several builds is one notice that names them all.
  const all = new Map<string, RawNotice>();
  for (const n of good.flatMap((g) => g.notices)) {
    const was = all.get(n.id);
    all.set(n.id, was ? { ...was, products: [...new Set([...(was.products ?? []), ...(n.products ?? [])])] } : n);
  }
  const notices = [...all.values()];
  if (!notices.length && !listed.length) {
    if (known?.length) return { notices, ask: true, names: choose };
    // Nothing under that name, and no list to check the name against: not the same as "no recalls".
    return { notices, part: true };
  }
  return { notices, ...(good.length < listed.length ? { part: true, why: `it lists this car under ${listed.length} names, and ${good.length} of them could be read` } : {}) };
};

// --------------------------------------- US food, medicines and devices ---

type FdaSource = Extract<RecallSourceId, 'fda_food' | 'fda_drug' | 'fda_device'>;
const FDA_PATH: Record<FdaSource, string> = { fda_food: 'food', fda_drug: 'drug', fda_device: 'device' };
const FDA_ROWS = 100;
/** The FDA's own definitions, shortened. */
const FDA_CLASS: Record<string, string> = {
  'Class I': 'a reasonable chance of serious harm or death',
  'Class II': 'may cause harm that passes or can be treated; serious harm is unlikely',
  'Class III': 'not likely to cause harm'
};
const phrase = (words: string): string => `"${wordsIn(words).join(' ')}"`;
/** A brand that ends in "s" is often written with an apostrophe there, and "joes" does not find "joe's". */
const owned = (brand: string): string => phrase(brand).replace(/([a-z]{3})s"$/, '$1\'s"');

/** Lines of one recall are kept apart there, one per product. They are one notice here. */
export const readFda = (source: FdaSource, rows: readonly unknown[]): RawNotice[] => {
  const out = new Map<string, RawNotice>();
  for (const r of rows) {
    const number = clean(pick(r, 'recall_number'));
    const event = clean(pick(r, 'event_id'));
    const product = clean(pick(r, 'product_description'));
    if (!product || !(event || number)) continue;
    const key = event || number;
    const codes = clean(pick(r, 'code_info')) + (clean(pick(r, 'more_code_info')) ? `; ${clean(pick(r, 'more_code_info'))}` : '');
    const was = out.get(key);
    if (was) {
      if (!was.products!.includes(product)) was.products!.push(product);
      if (codes && !was.codes?.includes(codes)) was.codes = some(was.codes, `; ${codes}`);
      continue;
    }
    const grade = clean(pick(r, 'classification'));
    const firm = shortCompany(clean(pick(r, 'recalling_firm')));
    out.set(key, {
      id: `fda:${key}`,
      source,
      ...(number ? { number } : {}),
      title: product,
      date: isoDay(pick(r, 'report_date')) ?? isoDay(pick(r, 'recall_initiation_date')),
      url: /^\d+$/.test(event) ? `https://www.accessdata.fda.gov/scripts/ires/index.cfm?Event=${event}` : RECALL_SOURCES[source].page,
      products: [product],
      companies: firm ? [firm] : undefined,
      codes: codes || undefined,
      hazard: clean(pick(r, 'reason_for_recall')) || undefined,
      ...(FDA_CLASS[grade] ? { grade: { label: grade, means: FDA_CLASS[grade] } } : {}),
      units: clean(pick(r, 'product_quantity')) || undefined,
      sold: clean(pick(r, 'distribution_pattern')) || undefined
    });
  }
  return [...out.values()];
};

const fdaKept = new TtlCache<SourceRead>(6 * HOUR, 120);
const fdaBy = (source: FdaSource, search: string, timeoutMs: number): Promise<SourceRead> =>
  fdaKept.getOrSet(`${source}|${search}`, async () => {
    const key = envKey('OPENFDA_API_KEY');
    const url = `https://api.fda.gov/${FDA_PATH[source]}/enforcement.json?${key ? `api_key=${encodeURIComponent(key)}&` : ''}search=${encodeURIComponent(search).replace(/%20/g, '+')}&sort=report_date:desc&limit=${FDA_ROWS}`;
    let text: string;
    try {
      ({ text } = await fetchTextCapped(url, { maxBytes: 4 * MB, timeoutMs, accept: 'application/json', contentTypes: JSON_TYPES }));
    } catch (err) {
      // It says "nothing found" with a 404 and a word for it. Any other 404 is a fault.
      if (err instanceof HttpStatusError && err.status === 404 && /NOT_FOUND|no matches/i.test(err.detail)) return { notices: [] };
      throw err;
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpBodyError('api.fda.gov sent something that could not be read');
    }
    const rows = pick(body, 'results');
    if (!Array.isArray(rows)) throw new HttpBodyError('api.fda.gov sent something else than recalls');
    const notices = readFda(source, rows);
    const meta = pick(body, 'meta');
    const total = Number(pick(pick(meta, 'results'), 'total'));
    const oldest = notices.map((n) => n.date).filter(Boolean).sort()[0];
    const asOf = isoDay(pick(meta, 'last_updated'));
    return { notices, ...(total > rows.length && oldest ? { from: oldest } : {}), ...(asOf ? { asOf } : {}) };
  });

export const askFda = (source: FdaSource) => async ({ thing, since, timeoutMs }: Look): Promise<SourceRead> => {
  const brands = wordsIn(thing.brand).length ? [...new Set([phrase(thing.brand!), owned(thing.brand!)])] : [];
  const product = phrase(thing.product);
  const single = phrase(thing.product.split(/\s+/).map((w) => singular(w)).join(' '));
  const kind = single === product ? `product_description:${product}` : `(product_description:${product} product_description:${single})`;
  const parts = [
    // Spaces mean "or" there. With a brand, everything from that brand comes back and the matching sorts out the kind.
    brands.length ? `(${brands.map((b) => `product_description:${b} recalling_firm:${b}`).join(' ')})` : kind,
    since ? `report_date:[${since.replace(/-/g, '')} TO 20991231]` : ''
  ];
  const read = await fdaBy(source, parts.filter(Boolean).join(' AND '), timeoutMs);
  return source === 'fda_food' && isPetFood(thing) ? { ...read, part: true, why: 'it is about food for people, and recalls of pet food are on a page of their own' } : read;
};

// ------------------------------------------- US meat, poultry and eggs ---

const FSIS_HOSTS = /(?:^|\.)fsis\.usda\.gov$/;
export const readFsis = (raw: unknown): RawNotice | null => {
  const language = clean(pick(raw, 'langcode'));
  if (language && !/^en/i.test(language)) return null;
  const title = clean(pick(raw, 'field_title', 'title'));
  const number = clean(pick(raw, 'field_recall_number'));
  if (!title) return null;
  const summary = clean(pick(raw, 'field_summary'));
  const items = clean(pick(raw, 'field_product_items'));
  const maker = shortCompany(clean(pick(raw, 'field_establishment')));
  const grade = /Class (?:III|II|I)\b/.exec(clean(pick(raw, 'field_recall_classification')))?.[0];
  return {
    id: `fsis:${number || title.toLowerCase().slice(0, 80)}`,
    source: 'fsis',
    ...(number ? { number } : {}),
    title,
    date: isoDay(pick(raw, 'field_recall_date')),
    url: pageOn(pick(raw, 'field_recall_url'), FSIS_HOSTS) ?? RECALL_SOURCES.fsis.page,
    companies: maker ? [maker] : undefined,
    codes: items || undefined,
    hazard: clean(pick(raw, 'field_recall_reason')) || undefined,
    remedy: adviceIn(summary),
    ...(grade ? { grade: { label: grade } } : {}),
    sold: clean(pick(raw, 'field_states')) || undefined,
    // Two thousand notices are kept at once, so each keeps the part that names the products.
    text: summary.slice(0, 1_200) || undefined
  };
};
const fsisKept = new TtlCache<SourceRead>(DAY, 1);
export const askFsis = ({ timeoutMs }: Look): Promise<SourceRead> =>
  fsisKept.getOrSet('all', async () => {
    const { rows, cut } = await getList('https://www.fsis.usda.gov/fsis/api/recall/v/1', 12 * MB, timeoutMs);
    const notices = rows.flatMap((r) => readFsis(r) ?? []);
    if (!notices.length) throw new HttpBodyError('fsis.usda.gov sent no recalls');
    return { notices, ...(cut ? { part: true } : {}) };
  });

// ------------------------------------------------- EU goods and vehicles ---

/** Weeks read for one question; the ones read before are kept, so asking again reaches further back. */
export const EU_WEEKS_A_TIME = 8;
const EU_WEEKS_KEPT = 60;
const EU_LIST = 'https://ec.europa.eu/safety-gate-alerts/api/download/weeklyReport/list/xml/en';
const EU_HOSTS = /^(?:ec|webgate\.ec)\.europa\.eu$/;

const TAG = (name: string): string => `(?:[\\w-]+:)?${name}`;
/** The blocks of one XML element. The reports are flat, so a block never holds another of its own name. */
export const xmlBlocks = (xml: string, name: string): string[] =>
  [...xml.matchAll(new RegExp(`<${TAG(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${TAG(name)}\\s*>`, 'gi'))].map((m) => m[1]);
const xmlText = (block: string, ...names: string[]): string => {
  for (const name of names) {
    const found = clean((xmlBlocks(block, name)[0] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
    if (found) return found;
  }
  return '';
};

interface EuWeek { url: string; date?: string }
export const readEuWeeks = (xml: string): EuWeek[] =>
  xmlBlocks(xml, 'weeklyReport')
    .flatMap((b): EuWeek[] => {
      const url = pageOn(xmlText(b, 'URL', 'url', 'link'), EU_HOSTS);
      const date = euDay(xmlText(b, 'publicationDate', 'date'));
      return url ? [{ url, ...(date ? { date } : {}) }] : [];
    })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

/** Days there are written 06/11/2026, day first, as everywhere in the EU's own pages. */
const euDay = (s: string): string | undefined => {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
  return m ? realDay(Number(m[3]), Number(m[2]), Number(m[1])) : isoDay(s);
};

export const readEuReport = (xml: string, week?: string): RawNotice[] => {
  const named = xmlBlocks(xml, 'notifications');
  const blocks = named.length ? named : xmlBlocks(xml, 'notification');
  return blocks.flatMap((b): RawNotice[] => {
    const number = xmlText(b, 'caseNumber', 'reference');
    const [product, brand, name] = [xmlText(b, 'product'), xmlText(b, 'brand'), xmlText(b, 'name')];
    if (!number || !(product || name)) return [];
    const known = (s: string) => (/^(?:unknown|not available|n\/a|-)$/i.test(s) ? '' : s);
    const level = xmlText(b, 'level', 'riskLevel');
    const measures = xmlText(b, 'measures');
    const codes = [xmlText(b, 'type_numberOfModel', 'typeNumberOfModel', 'model'), xmlText(b, 'batchNumber_barcode', 'batchNumber', 'batch'), xmlText(b, 'barcode')].map(known).filter(Boolean).join('; ');
    const origin = known(xmlText(b, 'countryOfOrigin'));
    return [
      {
        id: `eu:${number.slice(0, 80)}`,
        source: 'safety_gate',
        number: number.slice(0, 40),
        title: [product || name, [known(brand), known(name)].filter((s) => s && s !== product).join(' ')].filter(Boolean).join(': '),
        date: euDay(xmlText(b, 'publicationDate')) ?? week,
        url: pageOn(xmlText(b, 'reference', 'URL', 'url'), EU_HOSTS) ?? RECALL_SOURCES.safety_gate.page,
        products: [...new Set([product, known(name)].filter(Boolean))],
        companies: known(brand) ? [known(brand)] : undefined,
        codes: codes || undefined,
        hazard: [xmlText(b, 'riskType') ? `${xmlText(b, 'riskType').replace(/[.;,\s]+$/, '')}.` : '', xmlText(b, 'danger')].filter(Boolean).join(' ') || undefined,
        // What the authorities did. It is not advice to the owner, and the card says so.
        remedy: measures || undefined,
        ...(level ? { grade: { label: level } } : {}),
        sold: [xmlText(b, 'onlineTrader', 'soldOnline') ? `Online: ${xmlText(b, 'onlineTrader', 'soldOnline')}` : '', origin ? `Made in ${origin}` : ''].filter(Boolean).join('. ') || undefined,
        text: [xmlText(b, 'category'), xmlText(b, 'description')].filter(Boolean).join('. ') || undefined
      }
    ];
  });
};

const euList = new TtlCache<EuWeek[]>(6 * HOUR, 1);
const euWeeks = new TtlCache<RawNotice[]>(30 * DAY, EU_WEEKS_KEPT);
const XML_TYPES = /xml|text\/plain|octet-stream/i;
const euXml = async (url: string, maxBytes: number, timeoutMs: number): Promise<string> => (await fetchTextCapped(url, { maxBytes, timeoutMs, accept: 'application/xml, text/xml', contentTypes: XML_TYPES })).text;

export const askSafetyGate = async ({ timeoutMs }: Look): Promise<SourceRead> => {
  const until = Date.now() + timeoutMs;
  const weeks = await euList.getOrSet('list', async () => {
    const all = readEuWeeks(await euXml(EU_LIST, 2 * MB, timeoutMs));
    if (!all.length) throw new HttpBodyError('ec.europa.eu sent no weekly reports');
    return all.slice(0, EU_WEEKS_KEPT);
  });
  const wanted = weeks.filter((w) => euWeeks.get(w.url) === undefined).slice(0, EU_WEEKS_A_TIME);
  let failed: unknown;
  for (let i = 0; i < wanted.length; i += 4) {
    const left = until - Date.now();
    if (left < 1_000) break;
    const done = await Promise.allSettled(
      wanted.slice(i, i + 4).map((w) =>
        euWeeks.getOrSet(w.url, async () => {
          const xml = await euXml(w.url, 4 * MB, left);
          const notices = readEuReport(xml, w.date);
          if (!notices.length) throw new HttpBodyError('ec.europa.eu sent a report without alerts');
          return notices;
        })
      )
    );
    failed = done.find((d): d is PromiseRejectedResult => d.status === 'rejected')?.reason ?? failed;
  }
  // Only an unbroken run of weeks from the newest one counts as covered; a week that is missing in between ends it.
  const have = weeks.map((w) => ({ week: w, notices: euWeeks.get(w.url) }));
  const gap = have.findIndex((h) => !h.notices);
  const run = gap < 0 ? have : have.slice(0, gap);
  if (!run.length && !have.some((h) => h.notices)) throw failed ?? new HttpBodyError('ec.europa.eu sent no reports');
  const oldest = run.at(-1)?.week.date;
  return {
    notices: have.flatMap((h) => h.notices ?? []),
    ...(oldest ? { from: oldest } : {}),
    ...(!run.length || (failed && run.length < Math.min(EU_WEEKS_A_TIME, weeks.length)) ? { part: true } : {}),
    ...(weeks[0]?.date ? { asOf: weeks[0].date } : {})
  };
};

// ------------------------------------------------------------- UK food ---

const FSA_HOSTS = /(?:^|\.)food\.gov\.uk$/;
/** Every text under these names, however deep the record nests them. */
const deepTexts = (v: unknown, names: readonly string[], depth = 0): string[] => {
  if (depth > 5 || !v || typeof v !== 'object') return [];
  if (Array.isArray(v)) return v.flatMap((x) => deepTexts(x, names, depth + 1));
  return Object.entries(v as Rec).flatMap(([key, value]) =>
    names.includes(key) && (typeof value === 'string' || typeof value === 'number') ? [clean(value)] : deepTexts(value, names, depth + 1)
  );
};
const FSA_KINDS: Record<string, string> = { AA: 'Allergy alert', PRIN: 'Recall', FAFA: 'Food alert for action' };

export const readFsa = (raw: unknown): RawNotice | null => {
  const title = clean(pick(raw, 'title', 'shortTitle'));
  const number = clean(pick(raw, 'notation')) || clean(pick(raw, '@id')).split('/').pop() || '';
  if (!title || !number) return null;
  const about = clean(pick(raw, 'description'));
  const risk = [...new Set(deepTexts(pick(raw, 'problem'), ['riskStatement', 'reason', 'description']))].join(' ');
  const details = pick(raw, 'productDetails');
  const kind = /-(AA|PRIN|FAFA)-/.exec(number)?.[1];
  const maker = isRec(pick(raw, 'reportingBusiness')) ? clean(pick(pick(raw, 'reportingBusiness'), 'commonName', 'name', 'label')) : '';
  const advice = some(clean(pick(raw, 'consumerAdvice')) || undefined) ?? adviceIn(about);
  return {
    id: `fsa:${number}`,
    source: 'fsa',
    number,
    title,
    date: isoDay(pick(raw, 'created')) ?? isoDay(pick(raw, 'modified')),
    url: pageOn(pick(raw, 'alertURL'), FSA_HOSTS) ?? pageOn(pick(raw, 'shortURL'), FSA_HOSTS) ?? RECALL_SOURCES.fsa.page,
    products: [...new Set(deepTexts(details, ['productName']))],
    companies: maker ? [maker] : undefined,
    codes: [...new Set(deepTexts(details, ['batchCode', 'batchTextDescription', 'lotNumber', 'productCode', 'packSizeDescription', 'bestBeforeDescription', 'useByDescription', 'bestBefore', 'useBy', 'expiryDescription']))].join('; ') || undefined,
    hazard: risk || about || undefined,
    remedy: advice,
    ...(kind ? { grade: { label: FSA_KINDS[kind] } } : {}),
    text: about || undefined
  };
};
const fsaKept = new TtlCache<SourceRead>(6 * HOUR, 1);
export const askFsa = ({ timeoutMs }: Look): Promise<SourceRead> =>
  fsaKept.getOrSet('all', async () => {
    const { rows, cut } = await getList('https://data.food.gov.uk/food-alerts/id?_limit=300', 6 * MB, timeoutMs);
    const notices = rows.flatMap((r) => readFsa(r) ?? []);
    if (!notices.length) throw new HttpBodyError('data.food.gov.uk sent no alerts');
    const oldest = notices.map((n) => n.date).filter(Boolean).sort()[0];
    return { notices, ...(cut ? { part: true } : {}), ...(oldest ? { from: oldest } : {}) };
  });

// ------------------------------------------------------------------ all ---

export const RECALL_ASKERS: Record<RecallSourceId, (look: Look) => Promise<SourceRead>> = {
  cpsc: askCpsc,
  nhtsa: askNhtsa,
  fda_food: askFda('fda_food'),
  fda_drug: askFda('fda_drug'),
  fda_device: askFda('fda_device'),
  fsis: askFsis,
  safety_gate: askSafetyGate,
  fsa: askFsa
};

/** Test hook. */
export const __resetRecallSources = (): void => {
  for (const kept of [cpscKept, nhtsaKept, modelsKept, fdaKept, fsisKept, euList, euWeeks, fsaKept]) kept.clear();
};
