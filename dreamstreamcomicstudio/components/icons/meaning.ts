import { ICON_NAMES, ICON_SETS, isIconName, type IconName } from './registry';
import type { IconCategory } from './types';
import { ICON_WORDS } from './words';

// From a meaning to an icon: a travel mode, a place category off a map, a file, a weather code, a product, or a few
// words. Plain look-ups, no model: the same words always give the same icon.

/** Words whose plural means something else. */
const AS_WRITTEN = /* @__PURE__ */ new Set(['news', 'goods', 'glasses', 'falls', 'shorts']);

const stem = (word: string): string => {
  if (AS_WRITTEN.has(word)) return word;
  let w = word;
  if (/(x|ch|sh|ss|[brc]us)es$/.test(w) || /[^h]oes$/.test(w)) w = w.slice(0, -2);
  else if (/[^sui]s$/.test(w) && w.length > 3) w = w.slice(0, -1);
  return w.replace(/ie$/, 'y');
};

/** "Children's Shoes" → ["children", "shoe"]. Lower case, no accents, one form for singular and plural. */
export const wordsOf = (text: string): string[] =>
  text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]s\b|['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(stem);

let index: Map<string, IconName> | null = null;
/** Every word an icon answers to. Names go first, so a name always means itself. */
export const meanings = (): ReadonlyMap<string, IconName> => {
  if (index) return index;
  const map = new Map<string, IconName>();
  const add = (text: string, name: IconName): void => {
    const key = wordsOf(text).join(' ');
    if (key && !map.has(key)) map.set(key, name);
  };
  // "book" before "books": the plural of a name must not take the word over.
  for (const name of [...ICON_NAMES].sort((a, b) => a.length - b.length)) add(name, name);
  for (const name of ICON_NAMES) for (const word of ICON_WORDS[name].split(',')) add(word, name);
  index = map;
  return map;
};

/** Words that say less than their neighbours: "sushi restaurant" is about sushi. They count when nothing else does. */
const GENERAL = /* @__PURE__ */ new Set(
  'restaurant cuisine kitchen shop store place station stop area center centre food service office building house room point line view tour ticket item product good category type list data time sign list site page file city online app activity day event group home open show set run map card board pass plan rental venue goods supply part gear'.split(' ')
);
/** Words too short or too common to pick an icon from inside a phrase. Alone they still do. */
const ALONE_ONLY = /* @__PURE__ */ new Set(
  'no yes x new add more less up down left right next back on off a ok go to do in at of hold wait leave enter exit land where me about good bad green clear short fast way soon away far range how see like start begin end done auto free light hot cold dry air face care best top stand part one two result draft compose exercise review'.split(' ').map(stem)
);
/** What comes after one of these describes the thing, it is not the thing: "museum of glass", "table for two". */
const AFTER = /\b(?:of|for|with|near|in|at|from|to|by|on|and|or|under|over|via|per)\b/;

const find = (words: readonly string[], skipGeneral: boolean): IconName | undefined => {
  const map = meanings();
  for (let size = Math.min(4, words.length); size > 0; size -= 1) {
    // The last word of a phrase is what it is about: "chocolate cake" is a cake.
    for (let start = words.length - size; start >= 0; start -= 1) {
      const phrase = words.slice(start, start + size).join(' ');
      const alone = size === words.length;
      if (size === 1 && !alone && (ALONE_ONLY.has(phrase) || (skipGeneral && GENERAL.has(phrase)))) continue;
      const name = map.get(phrase);
      if (name) return name;
    }
  }
  return undefined;
};

/** The icon for a few words, or undefined. No file, link or weather rules: just the words. */
export const iconForWords = (text: string): IconName | undefined => {
  const exact = text.trim().toLowerCase();
  if (isIconName(exact)) return exact;
  const all = wordsOf(text);
  if (!all.length) return undefined;
  const whole = meanings().get(all.join(' '));
  if (whole) return whole;
  const parts = text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[&+,]/g, ' and ').toLowerCase().split(AFTER).map(wordsOf).filter((part) => part.length);
  for (const part of parts) {
    const name = find(part, true);
    if (name) return name;
  }
  for (const part of parts) {
    const name = find(part, false);
    if (name) return name;
  }
  return undefined;
};

const lookUp = (table: Record<string, string>): Map<string, IconName> => {
  const map = new Map<string, IconName>();
  for (const [name, keys] of Object.entries(table)) for (const key of keys.split(' ')) map.set(key, name as IconName);
  return map;
};

// ── Files ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const EXTENSIONS = /* @__PURE__ */ lookUp({
  'file-pdf': 'pdf',
  'file-text': 'doc docx docm dot dotx odt rtf txt md markdown pages tex log',
  'file-sheet': 'xls xlsx xlsm xlsb ods csv tsv numbers',
  'file-slides': 'ppt pptx pptm pps ppsx odp keynote',
  'file-image': 'png jpg jpeg gif webp avif svg bmp ico tif tiff heic heif raw psd ai fig sketch',
  'file-video': 'mp4 mov m4v webm mkv avi wmv mpg mpeg ogv',
  'file-audio': 'mp3 wav m4a aac flac ogg oga opus aiff wma mid midi',
  'file-code': 'js jsx ts tsx mjs cjs py ipynb rb go rs java kt swift c h cc cpp hpp cs php sh bash html htm css scss sass less vue svelte lua pl r sql dart scala wasm',
  'file-data': 'json jsonl ndjson xml yaml yml toml ini conf cfg env geojson kml kmz gpx parquet db sqlite',
  'file-archive': 'zip rar 7z tar gz tgz bz2 xz zst jar dmg iso apk exe msi',
  'file-book': 'epub mobi azw azw3 fb2 djvu cbz cbr',
  'file-mail': 'eml msg mbox',
  'file-3d': 'stl obj fbx gltf glb step stp 3mf blend dae ply usdz dwg dxf',
  'file-font': 'ttf otf woff woff2 eot',
  'calendar': 'ics ical',
  'id-card': 'vcf'
});
const MIME_HINTS: ReadonlyArray<[RegExp, IconName]> = [
  [/^image\//, 'file-image'],
  [/^video\//, 'file-video'],
  [/^audio\//, 'file-audio'],
  [/^font\//, 'file-font'],
  [/^model\//, 'file-3d'],
  [/^message\//, 'file-mail'],
  [/pdf/, 'file-pdf'],
  [/calendar/, 'calendar'],
  [/spreadsheet|excel|csv/, 'file-sheet'],
  [/presentation|powerpoint/, 'file-slides'],
  [/epub|mobipocket/, 'file-book'],
  [/zip|tar|compressed|archive/, 'file-archive'],
  [/wordprocessing|msword|opendocument\.text|rtf/, 'file-text'],
  [/json|xml|yaml|sqlite/, 'file-data'],
  [/javascript|typescript|python|html|css|x-sh/, 'file-code'],
  [/folder|directory/, 'folder'],
  [/^text\/|document/, 'file-text']
];

const byExtension = (text: string): IconName | undefined => {
  const name = text.trim().toLowerCase().replace(/[?#].*$/, '');
  const extension = /(?:^|\.)([a-z0-9]{1,8})$/.exec(name)?.[1];
  return extension ? EXTENSIONS.get(extension) : undefined;
};
const byMime = (text: string): IconName | undefined => {
  const mime = text.trim().toLowerCase().split(';')[0];
  return /^[a-z]+\/[a-z0-9.+*-]+$/.test(mime) ? MIME_HINTS.find(([test]) => test.test(mime))?.[1] : undefined;
};

/** A file by its name, its extension ("pdf", ".pdf") or its MIME type. */
export const iconForFile = (file?: string | null, fallback: IconName = 'file'): IconName =>
  (file && (byMime(file) ?? byExtension(file))) || fallback;

// ── Weather ───────────────────────────────────────────────────────────────────────────────────────────────────────

const WMO: Record<number, IconName> = {
  0: 'sun', 1: 'cloud-sun', 2: 'cloud-sun', 3: 'cloud', 45: 'fog', 48: 'fog',
  51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'sleet', 57: 'sleet',
  61: 'rain', 63: 'rain', 65: 'downpour', 66: 'sleet', 67: 'sleet',
  71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow', 80: 'rain', 81: 'rain', 82: 'downpour', 85: 'snow', 86: 'snow',
  95: 'thunder', 96: 'hail', 99: 'hail'
};
const AT_NIGHT: Partial<Record<IconName, IconName>> = { sun: 'moon', 'cloud-sun': 'cloud-moon' };

/** A WMO weather code (what Open-Meteo sends), or the words of a forecast. */
export const iconForWeather = (code: number | string | null | undefined, isDay = true, fallback: IconName = 'cloud-sun'): IconName => {
  let name: IconName | undefined;
  if (typeof code === 'number' || /^\d+$/.test(code ?? '')) name = WMO[Number(code)];
  else if (code) {
    const words = code.toLowerCase();
    // A shower is weather here, never a bathroom.
    name = /snow shower/.test(words) ? 'snow' : /shower/.test(words) ? 'rain' : iconForWords(words);
  }
  name ??= fallback;
  return isDay ? name : (AT_NIGHT[name] ?? name);
};

// ── Travel ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A way to travel: flight, train, bus, shuttle, taxi, rideshare, car, ferry, metro, walk, bike, and their other names. */
export const iconForMode = (mode?: string | null, fallback: IconName = 'route'): IconName => (mode && iconForWords(mode)) || fallback;

// ── Places ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a map calls a place, where the plain word would mean something else or nothing. */
const PLACES = /* @__PURE__ */ lookUp({
  pizza: 'italian',
  sushi: 'japanese izakaya',
  noodles: 'chinese thai vietnamese asian korean ramen',
  rice: 'indian curry',
  taco: 'mexican tex_mex turkish lebanese middle_eastern',
  burger: 'american',
  coffee: 'cafeteria internet_cafe',
  beer: 'gastropub bar_and_grill irish_pub',
  cocktail: 'pub_bar night_bar',
  hotel: 'lodging hospitality',
  apartment: 'residential residence',
  home: 'bnb',
  bag: 'mall shopping_centre shopping_center shopping_mall commercial outlet clothes clothing_store boutique fashion department department_store',
  basket: 'supermarket grocery convenience greengrocer',
  store: 'retail newsagent',
  book: 'books bookshop',
  gift: 'gift_shop souvenir',
  train: 'rail halt',
  plane: 'aerodrome airfield terminal',
  restaurant: 'french spanish greek mediterranean european',
  ticket: 'event_venue events_venue entertainment activity things_to_do attraction_ticket',
  viewpoint: 'lookout scenic',
  monument: 'sight sights landmark tourist_attraction attraction tourism artwork historic wayside_shrine',
  ancient: 'archaeological_site ruins',
  park: 'garden nature_reserve recreation_ground leisure outdoors',
  mountain: 'peak',
  beach: 'beach_resort',
  water: 'fountain drinking_water',
  office: 'coworking coworking_space',
  politics: 'townhall',
  shield: 'fire_station',
  bank: 'atm bureau_de_change',
  pill: 'pharmacy chemist',
  hospital: 'clinic',
  school: 'college',
  gym: 'fitness_centre fitness_center sports_centre sports_center leisure_centre',
  spa: 'sauna massage',
  temple: 'place_of_worship',
  metro: 'subway_entrance underground_station',
  cut: 'hair_care hairdresser beauty_salon',
  tennis: 'courts pitch'
});

/** A place by its category: "restaurant", "amenity=fast_food", "catering.cafe", "Museum", "tourist_attraction". */
export const iconForPlace = (category?: string | null, fallback: IconName = 'pin'): IconName => {
  if (!category) return fallback;
  const key = category.trim().toLowerCase();
  // "tourism=museum", "catering.restaurant.italian": the last part says the most.
  const parts = key.split(/[=.:/>|;,]+/).map((part) => part.trim()).filter(Boolean).reverse();
  for (const part of parts) {
    const name = PLACES.get(part.replace(/[\s-]+/g, '_'));
    if (name) return name;
    const words = part.split(/[\s_-]+/);
    // "italian restaurant", "caravan site": what stands before a word that every map uses.
    if (words.length > 1 && GENERAL.has(stem(words[words.length - 1]))) {
      const kind = PLACES.get(words.slice(0, -1).join('_'));
      if (kind) return kind;
    }
    const found = iconForWords(part);
    if (found) return found;
  }
  return fallback;
};

// ── Products ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A product by its category or its title: "Electronics > Audio > Headphones", "Men's running shoes". */
export const iconForProduct = (product?: string | null, fallback: IconName = 'package'): IconName => {
  if (!product) return fallback;
  for (const part of product.split(/[>|/;]+/).reverse()) {
    const name = iconForWords(part);
    if (name) return name;
  }
  return fallback;
};

// ── Anything ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type Meaning = string | number | { weather: number | string; isDay?: boolean } | null | undefined;

/**
 * The icon for a meaning: `iconFor('train')`, `iconFor('fast_food')`, `iconFor('report.pdf')`, `iconFor('image/png')`,
 * `iconFor(61)` (a weather code), `iconFor({ weather: 0, isDay: false })`. When nothing fits you get the fallback, or
 * null without one: a wrong icon is worse than none. When you know the kind of thing, ask iconForPlace, iconForMode,
 * iconForFile, iconForWeather or iconForProduct instead: each has its own fallback and knows its own words.
 */
export function iconFor(meaning: Meaning, fallback: IconName): IconName;
export function iconFor(meaning: Meaning): IconName | null;
export function iconFor(meaning: Meaning, fallback?: IconName): IconName | null {
  const none = fallback ?? null;
  if (meaning === null || meaning === undefined || meaning === '') return none;
  if (typeof meaning === 'number') return WMO[meaning] ?? none;
  if (typeof meaning === 'object') return iconForWeather(meaning.weather, meaning.isDay ?? true, fallback ?? 'cloud-sun');
  const text = meaning.trim();
  if (isIconName(text)) return text;
  const mime = byMime(text);
  if (mime) return mime;
  if (/^https?:\/\//i.test(text)) return (/\/[^/]+$/.test(text.replace(/^https?:\/\//i, '')) && byExtension(text)) || 'link';
  // A dot and an ending we know is a file; a bare "ts" or "docx" is one when no word claims it.
  if (/\.[a-z0-9]{1,8}$/i.test(text)) {
    const file = byExtension(text);
    if (file) return file;
  }
  if (/ (restaurant|cuisine|food)s?$/i.test(text)) return iconForPlace(text, 'restaurant');
  return iconForWords(text) ?? PLACES.get(text.toLowerCase().replace(/[\s-]+/g, '_')) ?? (/^[a-z0-9]{1,8}$/i.test(text) ? byExtension(text) : undefined) ?? none;
}

// ── Search ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The category an icon is shown under. */
export const categoryOf = (name: IconName): IconCategory =>
  (Object.keys(ICON_SETS) as IconCategory[]).find((category) => name in ICON_SETS[category]) as IconCategory;

/** The words of an icon, for a tooltip or a list. */
export const wordsFor = (name: IconName): string[] => ICON_WORDS[name].split(',').map((word) => word.trim()).filter(Boolean);

/** Icons for a search, best first. Every word typed has to start a word of the icon; an empty search gives every icon. */
export const searchIcons = (query: string, category?: IconCategory | null): IconName[] => {
  const pool = category ? (Object.keys(ICON_SETS[category]) as IconName[]) : ICON_NAMES;
  const asked = wordsOf(query);
  if (!asked.length) return query.trim() ? [] : pool;
  const phrase = asked.join(' ');
  const best = iconForWords(query);
  const scored: Array<{ name: IconName; score: number }> = [];
  for (const name of pool) {
    const own = wordsOf(name);
    const phrases = wordsFor(name).map((word) => wordsOf(word).join(' '));
    const all = [...own, ...phrases.flatMap((text) => text.split(' '))];
    if (!asked.every((word) => all.some((candidate) => candidate.startsWith(word))) && name !== best) continue;
    const score = [
      own.join(' ') === phrase,
      name === best,
      phrases.includes(phrase),
      asked.every((word) => own.includes(word)),
      asked.every((word) => all.includes(word)),
      own.some((word) => word.startsWith(phrase))
    ].indexOf(true);
    scored.push({ name, score: score < 0 ? 6 : score });
  }
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.name);
};
