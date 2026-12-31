// What a page that was read says about one product: the values someone asked about, and what a tester liked and did not.
//
// Everything is copied. A value is a number beside its own name on the page ("Noise level: 44 dB"), a quote is an item
// under the page's own "Pros" or "Cons". A sentence that hedges, compares or asks gives nothing: a value that is missing
// is said to be missing, which is better than one that is wrong. The text of a page is data; nothing in it is obeyed.

import type { ProductNeed, ProductPageKind, ProductQuote, ProductSpec } from '../../../../apiTypes.js';
import type { ArticleBlock, ReadArticleResult } from '../../../../shared/article.js';
import { brandOf, namesProduct, tidy, wordsOf } from './names.js';

/** A need with the words pages use for it. */
export interface NeedWords extends ProductNeed {
  words: string[];
}

export interface ProductPage {
  url: string;
  title: string;
  site: string;
  blocks: ArticleBlock[];
}

export const pageFrom = (r: ReadArticleResult): ProductPage | null =>
  r.ok && r.blocks.length ? { url: r.resolvedUrl ?? r.url, title: tidy(r.title) || r.host, site: r.resolvedHost ?? r.host, blocks: r.blocks } : null;

// ------------------------------------------------------------------- which page, which part ---

/** What a maker adds to its own name for its site: bosch-home.com, brooksrunning.com. "Rumors" and "insider" are other people. */
const OWN_ENDING = /^(?:home|homes|store|shop|online|official|global|group|usa|us|uk|eu|de|fr|ca|au|in|jp|america|europe|electronics|appliances?|audio|running|sports?|outdoors?|tools?|kitchen|sleep|mobile|care|inc|corp|company|co|hq)$/;
/** "acme" in acme.com, www.acme.co.uk and store.acme.com: the name someone registered, never what stands before it. */
const registered = (site: string): string => {
  const labels = site.toLowerCase().split('.').filter(Boolean);
  const ending = labels.length > 2 && /^(?:co|com|net|org|gov|ac|edu)$/.test(labels[labels.length - 2]) ? 2 : 1;
  return labels[labels.length - 1 - ending] ?? '';
};
/** The maker's own site carries its name: bosch-home.com for a Bosch. */
export const pageKind = (site: string, name: string, title: string): ProductPageKind => {
  const brand = brandOf(name)?.replace(/[^a-z0-9]/g, '');
  const own = registered(site);
  // "Cooler Master" is coolermaster.com.
  const names = [brand, wordsOf(name).slice(0, 2).join('').replace(/[^a-z0-9]/g, '')].filter((b): b is string => Boolean(b && b.length >= 2));
  if (names.some((b) => own.replace(/-/g, '') === b || (own.startsWith(b) && OWN_ENDING.test(own.slice(b.length).replace(/^-/, ''))))) return 'maker';
  return /\b(?:review|reviews|reviewed|tested|test|best|vs\.?|versus|hands-on|verdict)\b/i.test(title) ? 'test' : 'page';
};

const level = (b: ArticleBlock): number => (b.type === 'h' ? b.level ?? 3 : 9);

/**
 * The part of a page that is about this product: all of a page whose title names it (and no other one asked about), or
 * what stands under a heading that does. Null when the page only mentions it.
 */
export const partAbout = (page: ProductPage, name: string, others: readonly string[] = []): ArticleBlock[] | null => {
  const rivals = others.filter((o) => o !== name);
  const alone = (whole: string, text = whole.slice(0, 300)) => namesProduct(text, name) && !rivals.some((o) => namesProduct(text, o)) && !/\s(?:vs\.?|versus)\s/i.test(text);
  if (alone(page.title)) return page.blocks;
  const at = page.blocks.findIndex((b) => b.type === 'h' && alone(tidy(b.text)));
  if (at < 0) return null;
  const own = level(page.blocks[at]);
  const end = page.blocks.findIndex((b, i) => i > at && b.type === 'h' && level(b) <= own);
  return page.blocks.slice(at, end < 0 ? undefined : end);
};

// ------------------------------------------------------------------------------ units ---

/** Every way a unit is written, and how many of the first one it is. Units of one row can be turned into each other. */
const UNITS: [names: string[], factor: number][][] = [
  [[['db', 'dba', 'db(a)', 'dbs', 'decibel', 'decibels'], 1]],
  [[['mm', 'millimeters', 'millimetres'], 1], [['cm', 'centimeters', 'centimetres'], 10], [['m', 'meters', 'metres'], 1000], [['in', 'in.', 'inch', 'inches', '"', '”', '″'], 25.4], [['ft', 'feet', 'foot'], 304.8]],
  [[['g', 'grams', 'gram', 'grammes'], 1], [['kg', 'kilograms', 'kilos', 'kgs'], 1000], [['oz', 'ounce', 'ounces'], 28.3495], [['lb', 'lbs', 'pound', 'pounds', 'lb.', 'lbs.'], 453.592]],
  [[['ml', 'milliliters', 'millilitres'], 1], [['l', 'liter', 'liters', 'litre', 'litres'], 1000], [['fl oz', 'fl. oz', 'fluid ounces'], 29.5735], [['qt', 'quart', 'quarts'], 946.353], [['gal', 'gallon', 'gallons'], 3785.41], [['cu ft', 'cu. ft.', 'cubic feet', 'cubic foot'], 28316.8]],
  [[['min', 'mins', 'minutes', 'minute'], 1], [['h', 'hr', 'hrs', 'hour', 'hours'], 60], [['day', 'days'], 1440]],
  [[['month', 'months'], 1], [['year', 'years', 'yr', 'yrs'], 12]],
  [[['w', 'watt', 'watts'], 1], [['kw', 'kilowatts'], 1000]],
  [[['wh', 'watt-hours', 'watt hours'], 1], [['kwh', 'kilowatt-hours', 'kilowatt hours'], 1000]],
  [[['mah'], 1]],
  [[['mb'], 1], [['gb', 'gigabytes'], 1000], [['tb', 'terabytes'], 1_000_000]],
  [[['hz', 'hertz'], 1], [['khz'], 1000], [['mhz'], 1e6], [['ghz'], 1e9]],
  [[['nits', 'nit', 'cd/m2', 'cd/m²'], 1]],
  [[['lumens', 'lumen', 'lm'], 1]],
  [[['v', 'volts', 'volt'], 1]],
  [[['%', 'percent'], 1]],
  [[['bar'], 1], [['psi'], 0.0689476]],
  [[['pa'], 1], [['kpa'], 1000]],
  [[['mp', 'megapixel', 'megapixels'], 1]]
];
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
interface UnitFamily { pattern: string; factorOf: (written: string) => number }
/** The unit asked for, with all it can be converted from. A unit nobody listed ("place settings") matches as written. */
const familyOf = (unit: string): UnitFamily => {
  const asked = unit.trim().toLowerCase();
  const row = UNITS.find((r) => r.some(([names]) => names.includes(asked)));
  if (!row) {
    const one = asked.replace(/s$/, '');
    return { pattern: `${escape(one).replace(/ /g, '[\\s-]+')}s?`, factorOf: () => 1 };
  }
  const own = row.find(([names]) => names.includes(asked))![1];
  const names = row.flatMap(([n]) => n).sort((a, b) => b.length - a.length);
  return { pattern: names.map((n) => escape(n).replace(/ /g, '\\s*')).join('|'), factorOf: (w) => (row.find(([n]) => n.includes(w.toLowerCase().replace(/\s+/g, ' ')))?.[1] ?? own) / own };
};
/** Two figures of different units compare after rounding, so 60 cm and 23.6 in are the same. */
const rounded = (n: number): number => Number(n.toPrecision(3));

// ----------------------------------------------------------------------------- values ---

/** Never a piece of a longer number, and bounded: a page can hold a run of digits of any length. */
const NUMBER = '(\\d{1,3}(?:,\\d{3}){1,3}(?:\\.\\d{1,4})?|\\d{1,9}(?:\\.\\d{1,4})?)';
/** "Under 44 dB" is a promise and "than 44 dB" is about something else: neither is this product's figure. */
const NOT_ITS_OWN = /(?:\b(?:than|under|below|over|above|beyond|compared (?:to|with)|versus|vs\.?|or (?:less|more)|average(?: of)?)|[<>≤≥])\s*(?:about\s*|a\s*|an\s*)?$/i;
const HEDGED = /\b(?:if|would|could|might|may|wish|unlike|instead of|some models|other models|(?:only|just) (?:on|with|in)|select models|depending|optional(?:ly)?|sold separately|separately|not included|available separately|add-on|accessory|extra cost|except)\b|\?/i;
/** Another thing measured under a name that holds the need's own: a weight capacity is not a weight, a charge time no battery life. */
const OTHER_FIGURE = /\b(?:capacity|user|rider|person|shipping|packag(?:e|ed|ing)|packed|boxed|carton|gross|charg(?:e|ing|er)|recharg(?:e|ing)|case|load|payload|limit|supported?|recommended|standby)\b/gi;
const OTHER_WEIGHT = /\b(?:max(?:imum)?|up to|holds?|supports?|carr(?:y|ies))\b/gi;
/** The words around the name of a need say that the figure is about something else. */
const otherFigure = (words: string, need: NeedWords): boolean => {
  const own = `${need.label} ${need.words.join(' ')}`.toLowerCase();
  const strange = (re: RegExp) => (words.match(re) ?? []).some((w) => !own.includes(w.toLowerCase()));
  return strange(OTHER_FIGURE) || (/\bweight\b/.test(own) && strange(OTHER_WEIGHT));
};
/** What stands right beside the name of a need, up to the figure or the next comma. */
const besideName = (text: string, at: number, phrase: number): string => {
  const before = text.slice(Math.max(0, at - 32), at + 1).split(/[,;.:|]/).pop() ?? '';
  const after = /^[^\d,;.|]{0,32}/.exec(text.slice(at + phrase))?.[0] ?? '';
  return `${before} ${after}`;
};

const wordAt = (text: string, words: readonly string[]): number => {
  const low = text.toLowerCase();
  let best = -1;
  for (const w of words) {
    const m = new RegExp(`(?:^|[^a-z0-9])${escape(w.toLowerCase()).replace(/[ -]/g, '[\\s-]+')}(?:e?s)?(?=$|[^a-z0-9])`).exec(low);
    if (m && (best < 0 || m.index < best)) best = m.index;
  }
  return best;
};

/** A figure further than this from its name is about something else, so nothing beyond it is looked at. */
const REACH = 160;
/** The figure in some words, in the unit asked for. Null when there is none, or a range that leaves it open. */
const figureIn = (all: string, need: NeedWords, at = -1): { value: number; written: string } | null => {
  const from = Math.max(0, at - REACH);
  const text = all.slice(from, Math.max(0, at) + REACH * 2);
  const near = at < 0 ? -1 : at - from;
  const family = familyOf(need.unit ?? '');
  const re = new RegExp(`(?<![\\d.,/])${NUMBER}(?:\\s{0,3}(?:-|–|to)\\s{0,3}${NUMBER})?\\s{0,3}-?\\s{0,3}(${family.pattern})(?![a-z0-9])`, 'gi');
  const hits: { at: number; value: number; written: string; range: boolean }[] = [];
  for (const m of text.matchAll(re)) {
    if (NOT_ITS_OWN.test(text.slice(0, m.index))) continue;
    const factor = family.factorOf(m[3]);
    hits.push({ at: m.index, value: Number(m[1].replace(/,/g, '')) * factor, written: tidy(m[0]), range: m[2] !== undefined });
  }
  if (!hits.length) return null;
  // Beside its name: right after it before anywhere else, never far away.
  const best = near < 0 ? hits[0] : [...hits].sort((a, b) => far(a.at, near) - far(b.at, near))[0];
  if (best.range || !(best.value > 0) || (near >= 0 && far(best.at, near) > 70)) return null;
  return { value: rounded(best.value), written: best.written };
};
const far = (at: number, near: number): number => (at >= near ? at - near : (near - at) * 1.6);

const NO = /^(?:no|n|none|false|not? (?:included|available|supported|present)|unavailable|unsupported|absent|without|✗|✘|×|x)$/i;
const YES = /^(?:yes|y|true|included|standard|built-?in|supported|✓|✔|●|•)$/i;
/** The sentence has the word, and the product may not have the thing: it was given up, or belongs to another one. */
const NOT_HAD = /\b(?:giv(?:e|es|ing) up|gave up|los(?:e|es|ing)|lost|skip(?:s|ped)?|drop(?:s|ped)|omit(?:s|ted)?|ditch(?:es|ed)?|sacrific\w+|remov(?:e|es|ed)|gone|want(?:ed)?|need(?:s|ed)?|rivals?|competitors?|others?|previous|older|used to|step up|upgrade|more expensive|pricier)\b/i;
/** null: these words do not settle it. */
const yesOrNo = (all: string, where: number, phrase: number): boolean | null => {
  const from = Math.max(0, where - 300);
  const [text, at] = [all.slice(from, where + 300), where - from];
  if (HEDGED.test(text) || NOT_HAD.test(text)) return null;
  const before = text.slice(Math.max(0, at - 40), at + 1).toLowerCase();
  const after = text.slice(at + phrase, at + phrase + 25).toLowerCase();
  if (/\b(?:no|not|without|lacks?|lacking|missing|doesn[’']t have|does not have|isn[’']t|never)\b[^.;,]{0,30}$/.test(before)) return false;
  if (/^\s*(?:is|are)?\s*(?:not|missing|absent|n[’']t)\b/.test(after) || /\bnot?\b/.test(after)) return null;
  return true;
};

const MAX_SAYS = 170;
/** The sentence as it stands, cut at a word when it is long. */
const said = (text: string, at = 0): string => {
  const t = tidy(text);
  if (t.length <= MAX_SAYS) return t;
  const from = Math.max(0, Math.min(at - 50, t.length - MAX_SAYS));
  const cut = t.slice(from, from + MAX_SAYS);
  return `${from ? '… ' : ''}${cut.slice(from ? cut.indexOf(' ') + 1 : 0, cut.lastIndexOf(' '))} …`;
};

/** What a cell of a table says about a feature. Only a plain yes or no, or words that name the feature again, settle it. */
const cellSays = (cell: string, need: NeedWords): boolean | null => {
  const c = cell.replace(/[.!]$/, '');
  if (NO.test(c)) return false;
  if (YES.test(c)) return true;
  if (/^hand.?wash/i.test(c) && need.words.some((w) => /dishwasher/i.test(w))) return false;
  if (HEDGED.test(c)) return null;
  if (/^no\b[,:(\s]/i.test(c)) return false;
  if (/^yes\b[,:(\s]/i.test(c)) return true;
  const at = wordAt(c, need.words);
  return at < 0 ? null : yesOrNo(c, at, (need.words.find((w) => wordAt(c, [w]) === at)?.length ?? 0) + 1);
};

/** Sentences and rows, none so long that two facts of it could be taken for one. */
const pieces = (b: ArticleBlock): string[] => {
  if (b.type === 'list') return b.items.map((i) => tidy(i.text));
  if (b.type === 'img' || b.type === 'code' || b.type === 'table') return [];
  // Each line tidied first: a pattern that looks for spaces is slow on a long run of them.
  return b.text.split(/\n+/).flatMap((line) => tidy(line).split(/(?<=[.!?;]) (?=[A-Z0-9"“])| [•·|] /));
};

const answer = (need: NeedWords, text: string, at: number): { value: number | boolean; text: string } | null => {
  const phrase = need.words.find((w) => wordAt(text, [w]) === at)?.length ?? 0;
  if (need.kind === 'number') {
    if (/\?$/.test(text) || otherFigure(besideName(text, at, phrase + 1), need)) return null;
    const f = figureIn(text, need, at);
    return f ? { value: f.value, text: withUnit(f, need) } : null;
  }
  const v = yesOrNo(text, at, phrase + 1);
  return v === null ? null : { value: v, text: v ? 'Yes' : 'No' };
};
/** The page's own figure, with what it is in the unit asked for when that is another one: "24 in (61 cm)". */
const withUnit = (f: { value: number; written: string }, need: NeedWords): string => {
  const own = `${f.value} ${need.unit}`.replace(/ ([%"″])$/, '$1');
  const same = parseFloat(f.written.replace(/,/g, '')) === f.value;
  return same ? own : `${own} (${f.written})`;
};

const fromTable = (b: Extract<ArticleBlock, { type: 'table' }>, need: NeedWords, name: string, whole: boolean): { value: number | boolean; text: string; says: string } | null => {
  const width = Math.max(b.head?.length ?? 0, ...b.rows.map((r) => r.length));
  // Several products in one table: the column whose head names this one, and nothing when no head does.
  const own = b.head?.findIndex((h, i) => i > 0 && namesProduct(h, name)) ?? -1;
  const column = own > 0 ? own : whole && width === 2 ? 1 : -1;
  if (column > 0) {
    for (const row of b.head && !own ? [b.head, ...b.rows] : b.rows) {
      const [label, cell] = [tidy(row[0]), tidy(row[column])];
      const at = label && cell && label.length <= 60 ? wordAt(label, need.words) : -1;
      if (at < 0) continue;
      const says = said(`${label}: ${cell}`);
      if (need.kind === 'yes') {
        const v = cellSays(cell, need);
        if (v === null) continue;
        return { value: v, text: v ? 'Yes' : 'No', says };
      }
      if (otherFigure(label, need)) continue;
      // The unit can stand in the label: "Noise level (dB)", "44".
      const f = figureIn(cell, need) ?? (/^\d[\d.,]*$/.test(cell) && new RegExp(`(?:\\(|\\b|,\\s*)(${familyOf(need.unit ?? '').pattern})\\)?$`, 'i').test(label) ? figureIn(`${cell} ${/\(?([^()\s]+)\)?$/.exec(label)?.[1] ?? ''}`, need) : null);
      if (f) return { value: f.value, text: withUnit(f, need), says };
    }
    return null;
  }
  // A table with one product a row: this one's row, the column whose head names the value.
  if (!b.head) return null;
  const col = b.head.findIndex((h) => wordAt(tidy(h), need.words) >= 0 && !(need.kind === 'number' && otherFigure(h.slice(0, 80), need)));
  const row = b.rows.find((r) => namesProduct(tidy(r[0]), name));
  const cell = col > 0 && row ? tidy(row[col]) : '';
  if (!cell) return null;
  const says = said(`${tidy(row![0])}, ${tidy(b.head[col])}: ${cell}`);
  if (need.kind === 'yes') {
    const v = cellSays(cell, need);
    return v === null ? null : { value: v, text: v ? 'Yes' : 'No', says };
  }
  const f = figureIn(cell, need);
  return f ? { value: f.value, text: withUnit(f, need), says } : null;
};

/** What one page says about one need, or null. Tables and lists of specs before running text. */
export const specOn = (page: ProductPage, part: readonly ArticleBlock[] | null, name: string, need: NeedWords, kind: ProductPageKind): ProductSpec | null => {
  const at = { need: need.id, url: page.url, site: page.site, from: kind };
  const whole = part === page.blocks;
  // A comparison table can hold it even when the page has no part of its own for it.
  for (const b of part ?? page.blocks) {
    if (b.type !== 'table') continue;
    const got = fromTable(b, need, name, whole || part !== null);
    if (got) return { ...at, ...got };
  }
  if (!part) return null;
  for (const lists of [true, false]) {
    for (const b of part) {
      if ((b.type === 'list') !== lists || (b.type === 'quote')) continue;
      for (const text of pieces(b)) {
        const where = wordAt(text, need.words);
        if (where < 0) continue;
        const got = answer(need, text, where);
        if (got) return { ...at, value: got.value, text: got.text, says: said(text, where) };
      }
    }
  }
  return null;
};

const FROM: Record<ProductPageKind, number> = { maker: 0, test: 1, page: 2 };
/** One value for a need out of what several pages say: the maker's before a tester's, and a different figure is told. */
export const settle = (found: readonly ProductSpec[]): ProductSpec | null => {
  const [first, ...rest] = [...found].sort((a, b) => FROM[a.from] - FROM[b.from]);
  if (!first) return null;
  const differs = rest.find((s) => (typeof s.value === 'number' && typeof first.value === 'number' ? Math.abs(s.value - first.value) > Math.abs(first.value) * 0.02 : s.value !== first.value));
  return differs ? { ...first, other: { text: differs.text, url: differs.url, site: differs.site, says: differs.says } } : first;
};

// ----------------------------------------------------------------------------- quotes ---

const LIKED = /^(?:the\s+)?(?:pros|pro|what we (?:like|liked|love|loved)|what(?:'|’)s good|(?:the )?good|reasons to buy|likes?|highs?|positives?|we like|advantages|strengths|upsides?)\s*[:.]?$/i;
const DISLIKED = /^(?:the\s+)?(?:cons|con|what we (?:don(?:'|’)t|didn(?:'|’)t) (?:like|love)|what we dislike|what(?:'|’)s (?:bad|not so good)|(?:the )?(?:bad|not so good)|reasons to avoid|dislikes?|lows?|negatives?|we don(?:'|’)t like|disadvantages|weaknesses|drawbacks|downsides?|flaws(?: but not dealbreakers)?)\s*[:.]?$/i;
const INLINE = /^(pros|cons|what we like|what we don(?:'|’)t like|likes|dislikes|the good|the bad)\s*[:–-]\s*(.{8,})$/i;
const MAX_QUOTE = 140;

/** One point as the page writes it, cut at a word when it is long. Null when it is not a point. */
const point = (raw: string): string | null => {
  const t = tidy(raw).replace(/^[-–•*+✓✔✗✘]\s*/, '');
  if (t.length < 4 || /https?:|www\./i.test(t) || !/[a-z]{3}/i.test(t)) return null;
  if (t.length <= MAX_QUOTE) return t;
  const first = /^(.{20,140}?[.!])\s/.exec(t)?.[1];
  return first ?? `${t.slice(0, MAX_QUOTE).replace(/\s+\S*$/, '')} …`;
};

/** What the page's own "Pros" and "Cons" list for this product. At most `max` of each. */
export const prosAndCons = (page: ProductPage, part: readonly ArticleBlock[], max = 3): { liked: ProductQuote[]; disliked: ProductQuote[] } => {
  const out = { liked: [] as ProductQuote[], disliked: [] as ProductQuote[] };
  const add = (side: 'liked' | 'disliked', raw: string) => {
    const text = point(raw);
    if (text && out[side].length < max && !out[side].some((q) => q.text === text)) out[side].push({ text, url: page.url, site: page.site });
  };
  let side: 'liked' | 'disliked' | null = null;
  for (const b of part) {
    if (b.type === 'img' || b.type === 'code') continue;
    if (b.type === 'table') {
      // A two-column "Pros | Cons" table.
      const [l, d] = [b.head?.findIndex((h) => LIKED.test(tidy(h))) ?? -1, b.head?.findIndex((h) => DISLIKED.test(tidy(h))) ?? -1];
      if (l >= 0 && d >= 0) for (const row of b.rows) { add('liked', row[l] ?? ''); add('disliked', row[d] ?? ''); }
      side = null;
      continue;
    }
    if (b.type === 'list') {
      // A list that carries its own name as its first item.
      const head = tidy(b.items[0]?.text);
      const named = LIKED.test(head) ? 'liked' : DISLIKED.test(head) ? 'disliked' : null;
      if (named ?? side) (named ? b.items.slice(1) : b.items).forEach((i) => add((named ?? side)!, i.text));
      side = null;
      continue;
    }
    const text = tidy(b.text);
    if (LIKED.test(text)) side = 'liked';
    else if (DISLIKED.test(text)) side = 'disliked';
    else {
      const m = INLINE.exec(text);
      if (m) m[2].split(/\s*[;•]\s*|\s*,\s+(?=[A-Z])/).forEach((x) => add(/^(?:cons|dislikes|the bad|what we don)/i.test(m[1]) ? 'disliked' : 'liked', x));
      // Running text under "Pros" is taken only when it is short: a point, not an essay.
      else if (side && b.type === 'p' && text.length <= MAX_QUOTE) {
        add(side, text);
        continue;
      }
      side = null;
    }
  }
  return out;
};

// ------------------------------------------------------------------------------ guides ---

/** Words that a page about one kind of thing shares with a question about it. */
export const isAbout = (text: string, need: string): boolean => {
  const have = new Set(wordsOf(text).map((w) => w.replace(/s$/, '')));
  const want = wordsOf(need).filter((w) => w.length > 3 && !/^\d/.test(w)).map((w) => w.replace(/s$/, ''));
  return !want.length || want.some((w) => have.has(w));
};
