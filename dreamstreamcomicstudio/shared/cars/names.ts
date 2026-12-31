// Which car is meant, in the spelling of two agencies that do not agree on one. FuelEconomy.gov writes "F150 Pickup 4WD"
// and "Mazda 3 4-Door 2WD"; the safety agency writes "F-150" and "MAZDA3". This is plain code with no list to ask: it
// gets the names an agency has for one make and year, and says which of them are the car, which are only versions of it,
// and which are another car with a longer name. "Rogue Sport" is not a Rogue, and "Cherokee" is not a Grand Cherokee.
//
// A wrong car is worse than none, so a name that fits only in part is never taken: it is offered to choose from.

import { wordsIn } from '../recalls/match.js';

// ------------------------------------------------------------------ make -----

/** How the two agencies write a make, by the words people use. The first name is FuelEconomy.gov's. */
const MAKES: Record<string, string> = {
  acura: 'Acura', 'alfa romeo': 'Alfa Romeo', alfa: 'Alfa Romeo', 'aston martin': 'Aston Martin', audi: 'Audi', bentley: 'Bentley', bmw: 'BMW', buick: 'Buick',
  cadillac: 'Cadillac', caddy: 'Cadillac', chevrolet: 'Chevrolet', chevy: 'Chevrolet', chrysler: 'Chrysler', dodge: 'Dodge', ferrari: 'Ferrari', fiat: 'Fiat', fisker: 'Fisker',
  ford: 'Ford', genesis: 'Genesis', gmc: 'GMC', honda: 'Honda', hummer: 'Hummer', hyundai: 'Hyundai', ineos: 'INEOS Automotive', infiniti: 'Infiniti', isuzu: 'Isuzu', jaguar: 'Jaguar', jeep: 'Jeep',
  kia: 'Kia', lamborghini: 'Lamborghini', 'land rover': 'Land Rover', landrover: 'Land Rover', lexus: 'Lexus', lincoln: 'Lincoln', lotus: 'Lotus', lucid: 'Lucid', maserati: 'Maserati',
  mazda: 'Mazda', mclaren: 'McLaren Automotive', 'mercedes benz': 'Mercedes-Benz', mercedes: 'Mercedes-Benz', merc: 'Mercedes-Benz', benz: 'Mercedes-Benz', mercury: 'Mercury', mini: 'MINI',
  mitsubishi: 'Mitsubishi', nissan: 'Nissan', oldsmobile: 'Oldsmobile', polestar: 'Polestar', pontiac: 'Pontiac', porsche: 'Porsche', ram: 'Ram', rivian: 'Rivian', 'rolls royce': 'Rolls-Royce',
  saab: 'Saab', saturn: 'Saturn', scion: 'Scion', smart: 'smart', subaru: 'Subaru', subie: 'Subaru', suzuki: 'Suzuki', tesla: 'Tesla', toyota: 'Toyota', vinfast: 'Vinfast', volkswagen: 'Volkswagen', vw: 'Volkswagen', volvo: 'Volvo'
};
/** The safety agency's name where it is not the same words. */
const SAFETY_MAKES: Record<string, string> = { 'McLaren Automotive': 'MCLAREN', 'INEOS Automotive': 'INEOS' };

/** The make as FuelEconomy.gov writes it, or null for one that is not on sale in the US. */
export const makeName = (raw: string | undefined): string | null => MAKES[wordsIn(raw).join(' ')] ?? null;
export const safetyMake = (make: string): string => (SAFETY_MAKES[make] ?? make).toUpperCase();
/** The make as people say it. */
export const spokenMake = (make: string): string => ({ 'McLaren Automotive': 'McLaren', 'INEOS Automotive': 'Ineos', smart: 'Smart' })[make] ?? make;

/** Models that are said without their make so often that the make is certain. */
const MAKE_OF: Record<string, string> = {
  crv: 'Honda', hrv: 'Honda', civic: 'Honda', accord: 'Honda', odyssey: 'Honda', ridgeline: 'Honda', rav4: 'Toyota', camry: 'Toyota', corolla: 'Toyota', corollacross: 'Toyota', prius: 'Toyota', priusprime: 'Toyota', rav4prime: 'Toyota', highlander: 'Toyota', grandhighlander: 'Toyota',
  tacoma: 'Toyota', tundra: 'Toyota', sienna: 'Toyota', '4runner': 'Toyota', cx5: 'Mazda', cx30: 'Mazda', cx50: 'Mazda', cx9: 'Mazda', cx90: 'Mazda', mx5: 'Mazda', mx5miata: 'Mazda', miata: 'Mazda', mazda3: 'Mazda', mazda6: 'Mazda', f150: 'Ford', f150lightning: 'Ford', mustang: 'Ford', mustangmache: 'Ford', escape: 'Ford', bronco: 'Ford', broncosport: 'Ford', maverick: 'Ford',
  silverado: 'Chevrolet', silverado1500: 'Chevrolet', equinox: 'Chevrolet', equinoxev: 'Chevrolet', tahoe: 'Chevrolet', suburban: 'Chevrolet', bolt: 'Chevrolet', boltev: 'Chevrolet', bolteuv: 'Chevrolet', corvette: 'Chevrolet', traverse: 'Chevrolet', wrangler: 'Jeep', cherokee: 'Jeep', grandcherokee: 'Jeep', gladiator: 'Jeep',
  outback: 'Subaru', forester: 'Subaru', crosstrek: 'Subaru', impreza: 'Subaru', ascent: 'Subaru', wrx: 'Subaru', rogue: 'Nissan', roguesport: 'Nissan', altima: 'Nissan', sentra: 'Nissan', leaf: 'Nissan', ariya: 'Nissan', pathfinder: 'Nissan', murano: 'Nissan', tucson: 'Hyundai', santafe: 'Hyundai', elantra: 'Hyundai', sonata: 'Hyundai', kona: 'Hyundai', palisade: 'Hyundai', ioniq5: 'Hyundai', ioniq6: 'Hyundai', ioniq: 'Hyundai',
  sportage: 'Kia', sorento: 'Kia', telluride: 'Kia', soul: 'Kia', ev6: 'Kia', ev9: 'Kia', niro: 'Kia', carnival: 'Kia', model3: 'Tesla', modely: 'Tesla', models: 'Tesla', modelx: 'Tesla', cybertruck: 'Tesla', rangerover: 'Land Rover', rangeroversport: 'Land Rover', rangeroverevoque: 'Land Rover', golf: 'Volkswagen', jetta: 'Volkswagen', tiguan: 'Volkswagen', atlas: 'Volkswagen', id4: 'Volkswagen', passat: 'Volkswagen', outlander: 'Mitsubishi'
};

// ------------------------------------------------------------ what was said ---

export interface CarAsked {
  /** As FuelEconomy.gov writes it. Absent when the name says no make we know. */
  make?: string;
  /** What was typed for the model, tidied. */
  model: string;
  year?: number;
  /** Words that say which version: "hybrid awd ex-l". */
  version?: string;
}

/** First year a car can have been made for here, and the last: next year's cars are on sale in the autumn. */
export const FIRST_YEAR = 1984;
export const readYear = (v: unknown, now = new Date()): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d{4}\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= FIRST_YEAR && n <= now.getFullYear() + 1 ? n : undefined;
};

/** Words of a version, not of a name: how it is driven, its body, its size of tank. */
const DRIVE = new Set(['awd', 'fwd', 'rwd', '2wd', '4wd', '4x4', '4x2', 'xdrive', 'sdrive', 'quattro', '4matic', '4motion', 'ewd', 'eawd', 'allroad4wd', 'awc', 'sawc']);
const BODY = new Set(['sedan', 'coupe', 'hatchback', 'hatch', 'wagon', 'convertible', 'cabriolet', 'pickup', 'truck', 'van', 'suv', 'crossover', 'cab', 'crew', 'crewcab', 'supercrew', 'supercab', 'regular', 'double', 'extended', 'quad', 'mega', 'door', '2dr', '3dr', '4dr', '5dr', '2door', '3door', '4door', '5door', 'unlimited', 'chassis', 'passenger', 'cargo', 'roadster', 'long', 'range', 'standard', 'short', 'bed', 'wheelbase', 'lwb', 'swb', 'sportback', 'gran', 'fastback', 'liftback', 'softtop', 'hardtop']);
const POWER = new Set(['hybrid', 'hev', 'phev', 'mhev', 'plug', 'in', 'plugin', 'ffv', 'flex', 'fuel', 'diesel', 'tdi', 'ecodiesel', 'bluetec', 'gas', 'petrol', 'gasoline', 'electric', 'ev', 'bev', 'turbo', 'prime', 'energi', '4xe', 'etron', 'recharge', 'cng', 'e85', 'ecoboost', 'powerboost', 'hemi', 'mild', 'eco', 'bifuel']);

/** A word that says how a car is built, driven or powered, and not which car it is. */
export const isBuildWord = (word: string): boolean => DRIVE.has(word) || BODY.has(word) || (POWER.has(word) && word !== 'prime') || /^(?:super|king|access|crewmax)$/.test(word);

const plain = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/** "CR-V" is "crv", "3 Series" is "3series", "Town & Country" is "townandcountry". */
export const keyOf = (s: string | undefined): string => wordsIn((s ?? '').replace(/&/g, ' and ')).join('');

/** The words of a name with the parts of one code put together: "F-150 SuperCrew" is "f150", "supercrew"; "ID.4" is "id4". */
export const modelWords = (name: string): string[] => {
  const out: string[] = [];
  for (const chunk of plain(name).replace(/&/g, ' and ').replace(/[()[\],/]+/g, ' ').split(/\s+/)) {
    const parts = wordsIn(chunk);
    if (!parts.length) continue;
    // "4-Door", "Mercedes-Benz" and "Plug-in" are words with a hyphen; "CR-V", "F-150", "e-tron" and "C-HR" are codes.
    if (parts.length > 1 && !parts.some((p) => p.length <= 2 || /\d/.test(p))) out.push(...parts);
    else out.push(parts.join(''));
  }
  return out;
};

/** A year anywhere in the words, and the words without it. */
const takeYear = (text: string, now: Date): { year?: number; rest: string } => {
  let year: number | undefined;
  const rest = text.replace(/(^|\s)'?((?:19|20)\d{2})(?=\s|$|,)/g, (whole, lead: string, y: string) => {
    const read = readYear(y, now);
    if (!read || year) return whole;
    year = read;
    return lead;
  });
  return { ...(year ? { year } : {}), rest: rest.replace(/\s+/g, ' ').trim() };
};

/** The make at the front of a name, and what is left. */
const takeMake = (text: string): { make?: string; rest: string } => {
  const words = text.split(' ').filter(Boolean);
  for (const n of [2, 1]) {
    const make = words.length >= n ? makeName(words.slice(0, n).join(' ')) : null;
    if (make) return { make, rest: words.slice(n).join(' ') };
  }
  return { rest: text };
};

const line = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? plain(String(v)).replace(/[^\p{L}\p{N} .,&'/()+-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

/**
 * A car however it was given: "2021 Honda CR-V hybrid" as one name, or its parts in their own places. Words that only say
 * which version it is move out of the model. Null when it names no model.
 */
export const readCar = (raw: unknown, now = new Date()): CarAsked | null => {
  const o = (typeof raw === 'string' ? { model: raw } : raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const named = takeYear(line(o.model ?? o.name ?? o.car, 80), now);
  const year = readYear(o.year, now) ?? named.year;
  let make = makeName(line(o.make ?? o.brand, 40)) ?? undefined;
  let model = named.rest;
  const front = takeMake(model);
  // "Mini Cooper" is a Cooper by MINI; "Ram 1500" is a 1500 by Ram; but a make the caller named stands.
  if (front.make && front.rest && (!make || front.make === make || (make === 'Dodge' && front.make === 'Ram'))) {
    if (!make || front.make === make) [make, model] = [front.make, front.rest];
  }
  const words = model.split(' ').filter(Boolean);
  const keep: string[] = [];
  const say: string[] = [];
  words.forEach((w, i) => {
    const keys = modelWords(w);
    // The first word is always the name: "Ram", "Eco"-anything. "Prime", "EV" and "Sport" after it can be a model of their own.
    const aside = i > 0 && keys.length > 0 && keys.every((k) => DRIVE.has(k) || (BODY.has(k) && !/^(?:long|range|gran|sportback)$/.test(k)) || (POWER.has(k) && !/^(?:prime|ev|etron|turbo)$/.test(k)));
    (aside ? say : keep).push(w);
  });
  // "Model 3 Long Range", "Leaf Standard Range": the pair is a version, and "Range Rover" is not.
  const text = keep.join(' ').replace(/(?!^)\s+((?:long|standard|extended|short)\s+range(?:\s+(?:plus|awd|rwd))?)\b/i, (_m, pair: string) => (say.push(pair), ''));
  model = text.trim();
  if (!keyOf(model)) return null;
  make ??= MAKE_OF[keyOf(model)] ?? MAKE_OF[keyOf(model.split(' ')[0])];
  const version = [say.join(' '), line(o.version ?? o.trim, 60)].filter(Boolean).join(' ').slice(0, 80);
  return { ...(make ? { make } : {}), model, ...(year ? { year } : {}), ...(version ? { version } : {}) };
};

/** One car, one key, however it is typed: for the list, for a saved figure, for telling two apart. */
export const carKey = (car: { make?: string; model: string; year?: number; version?: string }): string =>
  [keyOf(car.make), keyOf(car.model), car.year ?? '', keyOf(car.version)].filter((s) => s !== '').join('-');

// ---------------------------------------------------- the names of an agency ---

/** Words that make a longer name another car. By the model's own key; '*' holds for every model. */
const ANOTHER_CAR: Record<string, readonly string[]> = {
  rogue: ['sport', 'select'], corolla: ['cross', 'im', 'gr'], prius: ['c', 'v', 'prime', 'plugin'], rav4: ['prime'], santafe: ['sport', 'xl'], mustang: ['mach', 'mache'], transit: ['connect'], bronco: ['sport'],
  rangerover: ['sport', 'evoque', 'velar'], explorer: ['sport'], outlander: ['sport'], golf: ['r', 'gti', 'sportwagen', 'alltrack', 'sportwagon'], jetta: ['gli', 'sportwagen'], impala: ['limited'], cruze: ['limited'], captiva: ['sport'], sonata: ['n'], elantra: ['n', 'gt', 'touring'],
  kona: ['n'], veloster: ['n'], yaris: ['ia'], bolt: ['euv'], f150: ['lightning', 'raptor'], blazer: ['ev'], equinox: ['ev'], silverado: ['ev', '2500', '3500', '2500hd', '3500hd'], sierra: ['ev', '2500', '3500', '2500hd', '3500hd', 'hummer'], ioniq: ['5', '6', '9'], defender: [],
  crosstrek: [], cooper: ['countryman', 'clubman', 'paceman', 'coupe', 'roadster', 'aceman'], discovery: ['sport'], h1: [], tribeca: [], escalade: ['iq', 'ext'], civic: ['r'], supra: [], cclass: [], quest: [], envoy: ['xl', 'xuv'], trailblazer: ['ext'], grandcherokee: [], eclipse: ['cross'], crown: ['signia'], tiguan: ['limited'], xterra: [], niro: ['ev'], soul: ['ev'], optima: [], focus: ['rs'], fiesta: ['st']
};
const NEVER_BEFORE = ['grand', 'gr', 'new'];

const bareWords = (known: string, makeWords: readonly string[]): string[] => {
  const all = modelWords(known);
  // The safety agency writes "MAZDA3" and "RAM 1500"; the make in front adds nothing.
  while (all.length > 1 && makeWords.includes(all[0])) all.shift();
  if (all.length && makeWords.length === 1 && all[0].startsWith(makeWords[0]) && /^\d/.test(all[0].slice(makeWords[0].length))) all[0] = all[0].slice(makeWords[0].length);
  return all;
};

/** Makers whose lines are named by a letter or a number, and the names their cars go by: a "3 Series" is a 330i. */
const familyOf = (make: string | undefined, key: string): RegExp | null => {
  const series = /^(\d)series$/.exec(key);
  if (make === 'BMW' && series) return new RegExp(`^m?${series[1]}\\d{2}[a-z]{0,3}$`);
  const cls = /^([a-z]{1,3})class$/.exec(key);
  if (make === 'Mercedes-Benz' && cls) return new RegExp(`^(?:amg)?${cls[1]}\\d{2,3}[a-z]?$`);
  return null;
};
/** And back: the line a "330i" or a "C300" belongs to, for an agency that only knows lines. */
export const lineOf = (make: string | undefined, key: string): string | null => {
  const bmw = /^m?(\d)\d{2}[a-z]{0,3}$/.exec(key);
  if (make === 'BMW' && bmw) return `${bmw[1]}series`;
  const mercedes = /^(?:amg)?([a-z]{1,3})\d{2,3}[a-z]?$/.exec(key);
  if (make === 'Mercedes-Benz' && mercedes) return `${mercedes[1]}class`;
  // "RX 350" is an RX for the safety agency.
  const lexus = /^([a-z]{2})\d{3}[a-z]?$/.exec(key);
  if (make === 'Lexus' && lexus) return lexus[1];
  return null;
};

export type NameFit = 'same' | 'version';
export interface NameMatch {
  name: string;
  fit: NameFit;
  /** The words it has beyond the model: "4wd", "hybrid", "le". */
  more: string[];
}

/** How one of an agency's names stands to the model asked for. Null: another car. */
export const fitOf = (asked: Pick<CarAsked, 'make' | 'model'>, known: string): NameMatch | null => {
  const makeWords = wordsIn(asked.make);
  const want = bareWords(asked.model, makeWords);
  let have = bareWords(known, makeWords);
  // A 1500 is the plain Silverado, Sierra, Suburban or Tahoe: FuelEconomy.gov leaves the number out or writes C1500 and K1500.
  const light = (all: string[]): string[] => (/^(?:silverado|sierra|suburban|tahoe|yukon|avalanche)$/.test(all[0] ?? '') ? all.filter((w, i) => i === 0 || !/^[ck]?1500$/.test(w)).map((w) => w.replace(/^[ck]?(\d500)hd$/, '$1')) : all);
  const [w, h] = [light(want), light(have)];
  have = h;
  const target = w.join('');
  if (!target) return null;
  if (have.join('') === target) return { name: known, fit: 'same', more: [] };
  // The asked words at the front, wherever the spaces fall: "land cruiser" and "landcruiser".
  let run = '';
  let used = 0;
  while (used < have.length && run.length < target.length) run += have[used++];
  if (run === target) {
    const more = have.slice(used);
    const others = ANOTHER_CAR[target] ?? [];
    return more.some((m) => others.includes(m)) ? null : { name: known, fit: 'version', more };
  }
  if (NEVER_BEFORE.includes(have[0])) return null;
  const family = familyOf(asked.make, target);
  if (family && (family.test(have[0]) || (have[0] === 'amg' && family.test(have.slice(0, 2).join(''))))) return { name: known, fit: 'version', more: have };
  // A Lexus "RX", a Mercedes "GLC", an Infiniti "Q50": the letters alone name the line.
  if (/^[a-z]{1,3}$/.test(target) && new RegExp(`^${target}\\d{2,3}[a-z]{0,2}$`).test(have[0])) return { name: known, fit: 'version', more: have };
  return null;
};

/**
 * The names that are this car, the closest first. When the person said more than the agency does ("Civic EX", "330i"),
 * the name is shortened word by word, and a line stands for its cars. Empty: nothing in the list is it.
 */
export const matchNames = (asked: Pick<CarAsked, 'make' | 'model'>, known: readonly string[]): NameMatch[] => {
  const tried = (model: string): NameMatch[] => known.flatMap((k) => fitOf({ make: asked.make, model }, k) ?? []);
  const words = asked.model.split(' ').filter(Boolean);
  for (let n = words.length; n > 0; n -= 1) {
    const model = words.slice(0, n).join(' ');
    // A name may only lose words that cannot be part of another car: "Rogue Sport" never turns into a Rogue.
    const lost = modelWords(words.slice(n).join(' '));
    const others = ANOTHER_CAR[keyOf(model)] ?? [];
    if (lost.some((l) => others.includes(l)) || (n < words.length && /^(?:grand|model|gr|land|range|santa|town|alfa|new)$/i.test(model))) break;
    const found = tried(model);
    if (found.length) return found.sort((a, b) => a.more.length - b.more.length || a.name.localeCompare(b.name));
  }
  const family = lineOf(asked.make, keyOf(asked.model.split(' ')[0]) || keyOf(asked.model)) ?? lineOf(asked.make, keyOf(asked.model));
  return family ? known.filter((k) => bareWords(k, wordsIn(asked.make)).join('') === family).map((name) => ({ name, fit: 'version', more: [] })) : [];
};

// ------------------------------------------------------------- which version ---

type Trait = 'awd' | 'two' | 'phev' | 'hybrid' | 'electric' | 'diesel';
/** What a name or a person's words say about how it is driven and what it runs on. */
export const traitsOf = (text: string | undefined): Set<Trait> => {
  const s = ` ${plain(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const out = new Set<Trait>();
  if (/ (?:awd|4wd|4x4|xdrive|quattro|4matic|4motion|all wheel(?: drive)?|four wheel(?: drive)?|e awd|awc|s awc) /.test(s)) out.add('awd');
  if (/ (?:fwd|rwd|2wd|4x2|sdrive|front wheel(?: drive)?|rear wheel(?: drive)?|two wheel(?: drive)?) /.test(s)) out.add('two');
  if (/ (?:phev|plug in(?: hybrid)?|plugin(?: hybrid)?|prime|energi|4xe|recharge) /.test(s)) out.add('phev');
  else if (/ (?:hybrid|hev|powerboost) /.test(s)) out.add('hybrid');
  if (/ (?:ev|bev|electric|kwh|kw hr) /.test(s)) out.add('electric');
  if (/ (?:diesel|tdi|ecodiesel|bluetec|duramax) /.test(s)) out.add('diesel');
  return out;
};

/** The kinds of body, by what people say and by how the safety agency writes it: "PU/RC" is a regular cab, "5 HB" a hatchback. */
const BODIES: readonly [string, RegExp][] = [
  ['regular cab', / (?:(?:regular|reg|standard|single) cab|regularcab|pu rc) /],
  ['extended cab', / (?:(?:super|extended|ext|quad|king|access) cab|supercab|extendedcab|quadcab|kingcab|accesscab|pu ec) /],
  ['double cab', / (?:double cab|doublecab) /],
  ['crew cab', / (?:super crew|supercrew|crew cab|crewcab|crew max|crewmax|mega cab|megacab|crew|pu cc) /],
  ['hatchback', / (?:hatchback|hatch|liftback|hb|[35] ?(?:dr|door)) /],
  ['wagon', / (?:wagon|sportwagen|sw) /],
  ['convertible', / (?:convertible|cabriolet|roadster|soft ?top) /],
  ['coupe', / (?:coupe|2 ?(?:dr|door)) /],
  ['sedan', / (?:sedan|4 ?(?:dr|door)) /]
];
/** The bodies a text names. More than one when it says the same twice over: "DOUBLE CAB PU/CC". */
export const bodiesOf = (text: string | undefined): string[] => {
  const s = ` ${plain(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  return BODIES.filter(([, re]) => re.test(s)).map(([name]) => name);
};
/** The body in words that hold for it: an SUV with four doors is no sedan. */
export const bodyWords = (text: string): string | undefined => {
  const [body] = bodiesOf(text);
  if (/\b(?:suv|mpv|pu)\b/i.test(text)) return { sedan: 'four-door', coupe: 'two-door', hatchback: undefined }[body ?? ''] ?? (body?.includes('cab') ? body : undefined);
  return body;
};

/**
 * How well a version fits what was said, higher is better. A trait that was asked for counts most, and one nobody asked for
 * counts against: someone who says "Accord" does not mean the hybrid, or they would have said so.
 */
export const versionScore = (said: string | undefined, name: string): number => {
  const [want, have] = [traitsOf(said), traitsOf(name)];
  let score = 0;
  for (const t of want) score += have.has(t) ? 10 : t === 'two' && !have.has('awd') ? 4 : -10;
  for (const t of have) if (!want.has(t)) score -= t === 'awd' || t === 'two' ? 1 : 6;
  const [body, its] = [bodiesOf(said), bodiesOf(name)];
  if (body.length && its.length) score += body.some((b) => its.includes(b)) ? 5 : -5;
  const words = new Set(modelWords(name));
  for (const w of modelWords(said ?? '')) if (!DRIVE.has(w) && !POWER.has(w) && words.has(w)) score += 3;
  // "2.0L" and "1.5 L" are the same way to say an engine.
  for (const [, size] of (said ?? '').matchAll(/(\d\.\d)\s*-?\s*(?:l\b|liter|litre|t\b)/gi)) score += name.replace(/\s+/g, '').includes(`${size}L`) ? 5 : 0;
  return score;
};

/** The best of several versions, the first one named when nothing tells them apart. */
export const pickVersion = <T>(said: string | undefined, all: readonly T[], nameOf: (v: T) => string): T | undefined => {
  let best: T | undefined;
  let top = -Infinity;
  for (const v of all) {
    const s = versionScore(said, nameOf(v));
    if (s > top) [best, top] = [v, s];
  }
  return best;
};

// --------------------------------------------------------------- how it reads ---

const KEEP_CAPS = /^(?:[A-Z]{1,3}|[A-Z0-9]*\d[A-Z0-9]*|AWD|FWD|RWD|4WD|2WD|SUV|EUV)$/;
const NICE: Record<string, string> = { crv: 'CR-V', hrv: 'HR-V', f150: 'F-150', f250: 'F-250', rav4: 'RAV4', cx5: 'CX-5', cx30: 'CX-30', cx50: 'CX-50', cx9: 'CX-9', cx90: 'CX-90', mx5: 'MX-5', id4: 'ID.4', chr: 'C-HR', brz: 'BRZ', leaf: 'Leaf', niro: 'Niro', soul: 'Soul', golf: 'Golf' };
/** A model as people write it: "CR-V", "Grand Cherokee", "RAV4". Capital letters of an agency are calmed. */
export const niceModel = (model: string): string =>
  model
    .split(' ')
    .filter(Boolean)
    .map((w) => NICE[keyOf(w)] ?? (w === w.toUpperCase() && !KEEP_CAPS.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : /^\d{3}[a-z]{1,2}$/.test(w) ? w : w === w.toLowerCase() ? (/\d/.test(w) && w.length < 7 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)) : w))
    .join(' ');

/** "2021 Honda CR-V Hybrid". */
export const carName = (car: { make?: string; model: string; year?: number }, withYear = true): string =>
  [withYear && car.year ? String(car.year) : '', car.make ? spokenMake(car.make) : '', niceModel(car.model)].filter(Boolean).join(' ');

/**
 * Names short enough for a chart and still not the same twice: the model, with the year or the make when two would read
 * alike. In the order given.
 */
export const shortNames = (cars: readonly { make?: string; model: string; year?: number; version?: string }[]): string[] => {
  const ways: ((c: (typeof cars)[number]) => string)[] = [
    (c) => niceModel(c.model),
    (c) => `${c.year ?? ''} ${niceModel(c.model)}`.trim(),
    (c) => carName(c, false),
    (c) => `${niceModel(c.model)} ${c.version ?? ''}`.trim(),
    (c) => `${carName(c)} ${c.version ?? ''}`.trim()
  ];
  for (const way of ways) {
    const names = cars.map(way);
    if (new Set(names).size === names.length) return names;
  }
  return cars.map((c, i) => `${carName(c)} (${i + 1})`);
};
