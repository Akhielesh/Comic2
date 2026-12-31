// What a model meant, from how it wrote it. Small models send the right design in the wrong clothes: a list inside a
// string, "1400mm" for 1400, {x, y, z} for [x, y, z], components keyed by id. Each of those has one sensible reading,
// so it is read, not refused. Nothing here decides whether a figure is good: normalize.ts does that afterwards.

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fields that are words: "1" there is a name, not a number. */
const WORDS: ReadonlySet<string> = new Set(['id', 'name', 'note', 'text', 'title', 'summary', 'object', 'group', 'on', 'mount', 'to', 'parent', 'part', 'cut', 'of', 'use', 'kind', 'type', 'shape', 'color', 'material', 'style', 'face', 'axis', 'remove', 'focus', 'fluid', 'use_for']);
/** Fields that are three numbers. */
const VECTORS: ReadonlySet<string> = new Set(['position', 'at', 'rotation', 'rotate', 'size', 'offset', 'step', 'about']);
const LISTS: ReadonlySet<string> = new Set(['parts', 'components', 'callouts']);

const LENGTH: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, ft: 304.8, foot: 304.8, feet: 304.8, "'": 304.8 };
/** Units whose figure is already in what the field is in. */
const AS_IT_IS: ReadonlySet<string> = new Set(['w', 'wh', 'v', 'a', 'ah', 'mah', 'g', '°', 'deg', 'degrees', '%', 'km/h', 'kmh', 'kph', 'c', '°c', 'mw']);
/** Heights above sea level are in metres. */
const METRES = /altitude/i;

const NUMBER = /^\s*([+-]?(?:\d[\d,]*\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Z°%"'/³²]*)\s*$/;

/** "1400mm" is 1400, "60 cm" is 600, "6,000 ft" of altitude is 1829 (m), "35 kW" is 35000 (W). Anything else stays as it was. */
export const numberIn = (text: string, key: string): number | undefined => {
  const m = NUMBER.exec(text);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return undefined;
  const unit = m[2].toLowerCase();
  const tidy = (v: number): number => Math.round(v * 1e6) / 1e6;
  if (!unit) return n;
  if (METRES.test(key)) return unit in LENGTH ? tidy((n * LENGTH[unit]) / 1000) : unit === 'km' ? n * 1000 : n;
  if (unit in LENGTH) return tidy(n * LENGTH[unit]);
  if (unit === 'kw' || unit === 'kwh') return /kw/i.test(key) ? n : tidy(n * 1000);
  if (unit === 'kg') return /kg/i.test(key) ? n : tidy(n * 1000);
  // An unknown word after a number: it was not a figure ("2026 edition").
  return AS_IT_IS.has(unit) ? n : undefined;
};

const vector = (v: unknown, key: string): unknown => {
  if (typeof v === 'string') {
    const bits = [...v.replace(/[x×*]\s*(?=[\d.+-])/gi, ' ').matchAll(/([+-]?(?:\d+\.?\d*|\.\d+))\s*(mm|cm|m|inches|inch|in|feet|foot|ft|"|°|deg)?(?![a-z\d.])/gi)];
    // "100 x 50 x 20 cm": a unit said once, at the end, is for all three.
    const shared = bits.slice(0, -1).every((b) => !b[2]) ? (bits[bits.length - 1]?.[2] ?? '') : '';
    const n = bits.map((b) => numberIn(b[1] + (b[2] ?? shared), key));
    return n.length === 3 && n.every((x) => x !== undefined) ? n : v;
  }
  if (isRecord(v) && ('x' in v || 'y' in v || 'z' in v)) return ['x', 'y', 'z'].map((k) => (typeof v[k] === 'string' ? (numberIn(v[k], key) ?? 0) : (v[k] ?? 0)));
  return v;
};

const parsed = (v: unknown): unknown => {
  if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return v;
  }
};

const read = (value: unknown, key: string, depth: number): unknown => {
  if (depth > 12 || WORDS.has(key)) return value;
  const v = VECTORS.has(key) ? vector(parsed(value), key) : parsed(value);
  if (typeof v === 'string') return numberIn(v, key) ?? v;
  if (Array.isArray(v)) return v.map((x) => read(x, isRecord(x) ? '' : key === 'position' || VECTORS.has(key) ? 'n' : key, depth + 1));
  if (!isRecord(v)) return v;
  const out: Raw = {};
  for (const [k, x] of Object.entries(v)) out[k] = read(x, k, depth + 1);
  return out;
};

/** {front: {use: "wheel"}} is [{id: "front", use: "wheel"}]; one lone item is a list of one. */
const listed = (v: unknown): unknown => {
  if (!isRecord(v)) return v;
  if ('use' in v || 'kind' in v || 'id' in v) return [v];
  return Object.entries(v).flatMap(([id, item]) => (isRecord(item) ? [{ id, ...item }] : []));
};

/** A tool call's arguments with every such slip read as it was meant. What was well written comes back equal. */
export const loosen = <T>(input: T): T => {
  const whole = parsed(input);
  if (!isRecord(whole)) return {} as T;
  const out: Raw = {};
  for (const [k, v] of Object.entries(whole)) {
    // A list of ids given as one string, or as a list in a string.
    if (k === 'remove' || k === 'focus') out[k] = typeof v === 'string' ? (Array.isArray(parsed(v)) ? parsed(v) : v.split(/\s*,\s*/).filter(Boolean)) : v;
    else if (k === 'base') out[k] = typeof parsed(v) === 'string' ? v : read(v, k, 0);
    else out[k] = LISTS.has(k) ? listed(read(v, '', 0)) : read(v, k, 0);
  }
  return out as T;
};
