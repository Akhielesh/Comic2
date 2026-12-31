// Travel guides from Wikivoyage: the page of a place as plain sections ("Get in", "Get in/By plane", "Climate") and
// its listings (sights, food, stays) with the figures editors wrote down. Keyless; text is CC BY-SA 4.0, so every
// fact shown from here carries WIKIVOYAGE_CREDIT and the page's address.
//
// Prices and hours are kept by volunteers and may be old: `edited` and `revisedAt` say when, and a fact from here is
// "reported", never "live". The parser makes one pass with a list of matching brackets, so a page written to be
// slow to read is not.

import { TtlCache } from '../cache.js';
import { kmBetween, orStop, wikiApi, wikiPageUrl } from './wikimedia.js';

export const WIKIVOYAGE_CREDIT = 'Wikivoyage, CC BY-SA 4.0';
const HOST = 'en.wikivoyage.org';

export type ListingKind = 'see' | 'do' | 'buy' | 'eat' | 'drink' | 'sleep' | 'go' | 'other';

export interface Listing {
  kind: ListingKind;
  name: string;
  alt?: string;
  /** Its own site, http or https as written. */
  url?: string;
  address?: string;
  directions?: string;
  lat?: number;
  lng?: number;
  hours?: string;
  price?: string;
  content?: string;
  /** Wikidata item, "Q676203". */
  wikidata?: string;
  /** Title of its English Wikipedia article. */
  wikipedia?: string;
  /** Commons file name without "File:". Look its licence up before showing it. */
  image?: string;
  /** The day an editor last checked it (YYYY-MM-DD). */
  edited?: string;
  /** Where it stands on its page: "See/Museums". */
  section: string;
  /** The page it is on: a big city keeps its listings on district pages. */
  pageTitle: string;
  pageUrl: string;
}

export interface Guide {
  url: string;
  title: string;
  /**
   * Plain text by heading. "Get in" holds everything under it, "Get in/By plane" only that part, and a part whose
   * name is used once is also there by its own name ("Climate"). "Intro" is the opening.
   */
  sections: Record<string, string>;
  listings: Listing[];
  /** When the page was last edited (ISO). */
  revisedAt?: string;
}

export interface GuidePlace {
  name: string;
  country?: string;
  lat?: number;
  lng?: number;
}

// ------------------------------------------------------- wikitext to words ------

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', minus: '−', times: '×', deg: '°',
  euro: '€', pound: '£', yen: '¥', cent: '¢', frac12: '½', frac14: '¼', eacute: 'é', hellip: '…', thinsp: ' ', ensp: ' ', emsp: ' ', middot: '·', rarr: '→', larr: '←'
};
const DROPPED_BLOCKS = /^<(ref|gallery|math|score|timeline|templatestyles|syntaxhighlight|mapframe|maplink|imagemap|references)\b/i;

/** The page without comments, footnotes and galleries. Everything after this looks only a short way ahead. */
const withoutBlocks = (text: string): string => {
  const out: string[] = [];
  const unclosed = new Set<string>();
  let from = 0;
  for (let i = text.indexOf('<'); i >= 0; i = text.indexOf('<', i)) {
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      out.push(text.slice(from, i));
      if (end < 0) return out.join('');
      from = i = end + 3;
      continue;
    }
    const name = DROPPED_BLOCKS.exec(text.slice(i, i + 24))?.[1];
    if (!name) {
      i += 1;
      continue;
    }
    const tagEnd = text.slice(i, i + 600).indexOf('>');
    if (tagEnd < 0) {
      i += 1;
      continue;
    }
    out.push(text.slice(from, i));
    let end = i + tagEnd + 1;
    if (text[end - 2] !== '/' && !unclosed.has(name)) {
      const close = text.indexOf(`</${name}`, end);
      const after = close < 0 ? -1 : text.indexOf('>', close);
      if (after < 0) unclosed.add(name);
      else end = after + 1;
    }
    from = i = end;
  }
  out.push(text.slice(from));
  return out.join('');
};

/** Where each {{ and [[ closes. */
const bracketPairs = (text: string): Map<number, number> => {
  const pairs = new Map<number, number>();
  const open: { at: number; curly: boolean }[] = [];
  const count = { curly: 0, square: 0 };
  const find = /\{\{|\}\}|\[\[|\]\]/g;
  for (let m = find.exec(text); m; m = find.exec(text)) {
    const curly = m[0] === '{{' || m[0] === '}}';
    const kind = curly ? 'curly' : 'square';
    if (m[0] === '{{' || m[0] === '[[') {
      open.push({ at: m.index, curly });
      count[kind] += 1;
      continue;
    }
    while (count[kind] > 0) {
      const last = open.pop()!;
      count[last.curly ? 'curly' : 'square'] -= 1;
      if (last.curly !== curly) continue;
      pairs.set(last.at, m.index);
      break;
    }
  }
  return pairs;
};

const LISTING_NAMES = new Set(['see', 'do', 'buy', 'eat', 'drink', 'sleep', 'go', 'listing']);
const KINDS = new Set<string>(['see', 'do', 'buy', 'eat', 'drink', 'sleep', 'go']);
const UNITS = new Set(['km', 'm', 'cm', 'mi', 'mile', 'miles', 'ft', 'kg', 'km2', 'ha', 'l', 'mph', 'km/h']);
const BOXES = new Set(['cautionbox', 'warningbox', 'infobox', 'notebox', 'caution', 'warning']);
const FIRST_WORDS = new Set(['station', 'iata', 'phone', 'nowrap', 'small', 'big', 'smallcaps', 'abbr', 'sic']);
const SIGNS: Record<string, string> = { USD: 'US$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', HKD: 'HK$', THB: '฿', KRW: '₩' };
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
const MAX_DEPTH = 12;

interface Span {
  from: number;
  to: number;
}
interface Template {
  name: string;
  list: Span[];
  named: Map<string, Span>;
}

class Wikitext {
  readonly text: string;
  readonly pairs: Map<number, number>;

  constructor(source: string) {
    this.text = withoutBlocks(source);
    this.pairs = bracketPairs(this.text);
  }

  /** The parts between the bars of a template or a link, not looking inside nested ones. */
  private parts(from: number, to: number): Span[] {
    const out: Span[] = [];
    const find = /\||\{\{|\[\[/g;
    find.lastIndex = from;
    let start = from;
    for (let m = find.exec(this.text); m && m.index < to; m = find.exec(this.text)) {
      if (m[0] === '|') {
        out.push({ from: start, to: m.index });
        start = m.index + 1;
        continue;
      }
      const close = this.pairs.get(m.index);
      if (close !== undefined && close < to) find.lastIndex = close + 2;
    }
    out.push({ from: start, to });
    return out;
  }

  template(at: number, close: number): Template {
    const [head, ...rest] = this.parts(at + 2, close);
    const list: Span[] = [];
    const named = new Map<string, Span>();
    for (const part of rest) {
      const key = /^\s*([\w -]{1,30}?)\s*=/.exec(this.text.slice(part.from, Math.min(part.to, part.from + 60)));
      if (key) named.set(key[1].toLowerCase(), { from: part.from + key[0].length, to: part.to });
      else list.push(part);
    }
    return { name: this.text.slice(head.from, Math.min(head.to, head.from + 60)).trim().toLowerCase().replace(/_/g, ' '), list, named };
  }

  /** The value of a named field, as plain words on one line. */
  field(t: Template, name: string): string {
    const span = t.named.get(name);
    return span ? oneLine(this.render(span.from, span.to)) : '';
  }

  private nth(t: Template, n: number, depth: number): string {
    const span = t.list[n] ?? t.named.get(String(n + 1));
    return span ? oneLine(this.render(span.from, span.to, depth)) : '';
  }

  /** What a template reads like on the page. Unknown ones (icons, maps, page furniture) read as nothing. */
  private say(at: number, close: number, depth: number): string {
    const t = this.template(at, close);
    if (LISTING_NAMES.has(t.name)) {
      const f = (name: string) => this.field(t, name);
      const head = [f('name') + (f('alt') ? ` (${f('alt')})` : ''), f('address'), f('directions')].filter(Boolean).join(', ');
      return sentences([head, f('hours'), f('content'), f('price')]);
    }
    if (t.name === 'marker') return this.field(t, 'name');
    const first = this.nth(t, 0, depth);
    if (UNITS.has(t.name)) return first && `${first} ${t.name.replace('km2', 'km²')}`;
    if (t.name === 'convert' || t.name === 'cvt') return first && `${first} ${this.nth(t, 1, depth)}`;
    if (t.name === 'c' || t.name === 'f') return first && `${first} °${t.name.toUpperCase()}`;
    if (t.name === 'frac') return first && `${first}/${this.nth(t, 1, depth)}`;
    if (t.name === 'nbsp' || t.name === 'spaces') return ' ';
    if (t.name === 'lang') return this.nth(t, 1, depth);
    if (BOXES.has(t.name)) return `\n${sentences([first, this.nth(t, 1, depth)])}\n`;
    if (FIRST_WORDS.has(t.name) || t.name.startsWith('lang-')) return first;
    const code = t.name.toUpperCase();
    if (/^\d/.test(first) && CURRENCIES.has(code)) return SIGNS[code] ? `${SIGNS[code]}${first}` : `${code} ${first}`;
    return '';
  }

  render(from: number, to: number, depth = 0): string {
    const { text } = this;
    const out: string[] = [];
    // Bars and closing brackets are in the list so that a search never runs far past the end of a short part.
    const find = /[{[<'&|}\]]/g;
    let i = from;
    while (i < to) {
      find.lastIndex = i;
      const m = find.exec(text);
      const at = m && m.index < to ? m.index : to;
      if (at > i) out.push(text.slice(i, at));
      if (at === to) break;
      i = at;
      const two = text.slice(i, i + 2);
      if (two === '{{' || two === '[[') {
        const close = this.pairs.get(i);
        if (close === undefined || close >= to) {
          i += 2;
          continue;
        }
        if (depth < MAX_DEPTH) out.push(two === '{{' ? this.say(i, close, depth + 1) : this.link(i, close, depth + 1));
        i = close + 2;
        continue;
      }
      const c = text[i];
      if (c === "'" && text[i + 1] === "'") {
        while (text[i] === "'") i += 1;
        continue;
      }
      if (c === '[') {
        // Up to its own closing bracket only, so that a link never closed costs next to nothing.
        const near = text.slice(i, Math.min(to, i + 800));
        const end = near.indexOf(']');
        const web = end > 0 ? /^\[(?:https?:)?\/\/[^\s\]]+(?:\s+([^\]\n]*))?\]/.exec(near.slice(0, end + 1)) : null;
        if (web) {
          const start = i + web[0].length - 1 - (web[1]?.length ?? 0);
          if (web[1] && depth < MAX_DEPTH) out.push(this.render(start, start + web[1].length, depth + 1));
          i += web[0].length;
          continue;
        }
      }
      if (c === '<') {
        const tag = /^<\/?([a-z][a-z0-9]*)[^<>]*>/i.exec(text.slice(i, Math.min(to, i + 400)));
        if (tag) {
          if (/^(br|p|div|li)$/i.test(tag[1])) out.push(' ');
          i += tag[0].length;
          continue;
        }
      }
      if (c === '&') {
        const e = /^&(?:#(x?)([0-9a-f]{1,6})|([a-z0-9]{2,8}));/i.exec(text.slice(i, i + 12));
        const code = e?.[2] ? parseInt(e[2], e[1] ? 16 : 10) : NaN;
        const said = e?.[3] ? ENTITIES[e[3].toLowerCase()] : code > 31 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : undefined;
        if (e && said !== undefined) {
          out.push(said);
          i += e[0].length;
          continue;
        }
      }
      out.push(c);
      i += 1;
    }
    return out.join('');
  }

  private link(at: number, close: number, depth: number): string {
    const parts = this.parts(at + 2, close);
    const target = this.text.slice(parts[0].from, Math.min(parts[0].to, parts[0].from + 200)).trim();
    const space = /^:?([\w-]+):/.exec(target)?.[1].toLowerCase();
    if (space === 'file' || space === 'image' || space === 'category') return '';
    const last = parts[parts.length - 1];
    if (parts.length > 1) return this.render(last.from, last.to, depth);
    // Links to the same page in other languages show nothing.
    return space && /^[a-z]{2,3}(-[a-z]+)?$/.test(space) ? '' : target.replace(/^:/, '').replace(/_/g, ' ');
  }
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1').trim();

/** Parts put one after another as sentences. */
const sentences = (parts: string[]): string =>
  parts.map((p) => p.trim()).filter(Boolean).map((p) => (/[.!?…:]$/.test(p) ? p : `${p}.`)).join(' ');

const headingOf = (line: string): { level: number; from: number; to: number } | null => {
  if (!line.startsWith('==')) return null;
  const end = line.trimEnd().length;
  let level = 0;
  while (level < 6 && line[level] === '=' && line[end - 1 - level] === '=') level += 1;
  return level >= 2 && end > level * 2 ? { level, from: level, to: end - level } : null;
};

/** Rendered text as clean lines: no list marks, no heading marks, tables read across. */
const tidy = (rendered: string): string => {
  const out: string[] = [];
  let table = false;
  for (const raw of rendered.split('\n')) {
    let line = raw.trim();
    if (line.startsWith('{|')) table = true;
    else if (line.startsWith('|}')) table = false;
    else if (table && (line.startsWith('|-') || line.startsWith('|+'))) continue;
    else {
      if (table && (line[0] === '|' || line[0] === '!')) {
        line = line.slice(1).split(/\|\||!!/).map((cell) => (/^[^|]{0,200}=[^|]{0,200}\|/.test(cell) ? cell.slice(cell.indexOf('|') + 1) : cell).trim()).filter(Boolean).join(', ');
      }
      const h = headingOf(line);
      if (h) line = line.slice(h.from, h.to);
      line = oneLine(line.replace(/^[*#:;]+/, '').replace(/__[A-Z]+__/g, ''));
      if (/[\p{L}\p{N}]/u.test(line)) out.push(line);
    }
  }
  return out.join('\n');
};

// ------------------------------------------------------------- listings ------

const MAX_LISTINGS = 400;
const SECTION_CHARS = 20_000;

const coordinate = (written: string, limit: number): number | undefined => {
  const n = /^-?\d{1,3}(\.\d+)?$/.test(written) ? Number(written) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= limit && n !== 0 ? n : undefined;
};

const webAddress = (raw: string): string | undefined => {
  try {
    const u = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : undefined;
  } catch {
    return undefined;
  }
};

/** A page's wikitext as sections and listings. Pure. */
export const parseGuidePage = (title: string, source: string): Pick<Guide, 'sections' | 'listings'> => {
  const wiki = new Wikitext(source);
  const { text } = wiki;

  interface Part {
    level: number;
    name: string;
    path: string;
    from: number;
    to: number;
  }
  const parts: Part[] = [{ level: 2, name: 'Intro', path: 'Intro', from: 0, to: text.length }];
  let top = parts[0];
  let sub: Part | null = null;
  for (let at = 0; at < text.length; ) {
    const nl = text.indexOf('\n', at);
    const end = nl < 0 ? text.length : nl;
    const h = text[at] === '=' ? headingOf(text.slice(at, end)) : null;
    if (h && h.level <= 3) {
      const name = oneLine(wiki.render(at + h.from, at + h.to)).slice(0, 80);
      if (sub) sub.to = at;
      sub = null;
      const part: Part = { level: h.level, name, path: h.level === 3 ? `${top.name}/${name}` : name, from: end, to: text.length };
      if (h.level === 2) {
        top.to = at;
        top = part;
      } else sub = part;
      parts.push(part);
    }
    at = end + 1;
  }

  const sections: Record<string, string> = {};
  const add = (key: string, words: string) => {
    if (words && key !== '__proto__' && !Object.hasOwn(sections, key)) sections[key] = words;
  };
  const seen = new Map<string, number>();
  for (const p of parts) seen.set(p.name, (seen.get(p.name) ?? 0) + 1);
  const rendered = parts.map((p) => ({ ...p, words: tidy(wiki.render(p.from, p.to)).slice(0, SECTION_CHARS) }));
  for (const p of rendered) add(p.path, p.words);
  for (const p of rendered) if (p.level === 3 && seen.get(p.name) === 1) add(p.name, p.words);

  const listings: Listing[] = [];
  const pageUrl = wikiPageUrl(HOST, title);
  const inOrder = [...wiki.pairs].filter(([at]) => text[at] === '{').sort((a, b) => a[0] - b[0]);
  let now = 0;
  for (const [at, close] of inOrder) {
    if (listings.length >= MAX_LISTINGS) break;
    while (now + 1 < parts.length && parts[now + 1].from <= at) now += 1;
    const head = /^\{\{\s*([a-z]+)\s*[|\n]/i.exec(text.slice(at, at + 40))?.[1].toLowerCase();
    if (!head || !(LISTING_NAMES.has(head) || head === 'marker')) continue;
    const t = wiki.template(at, close);
    const f = (name: string, max: number): string | undefined => wiki.field(t, name).slice(0, max) || undefined;
    const type = (f('type', 20) ?? '').toLowerCase();
    const kind = (KINDS.has(head) ? head : KINDS.has(type) ? type : 'other') as ListingKind;
    const name = f('name', 120);
    if (!name || (head === 'marker' && kind === 'other')) continue;
    let content = f('content', 1_500);
    if (head === 'marker') {
      // A marker sits inside a sentence of the guide: that line is what the guide says about it.
      const start = text.lastIndexOf('\n', at) + 1;
      const end = text.indexOf('\n', close);
      if (at - start < 1_000) content = tidy(wiki.render(start, Math.min(end < 0 ? text.length : end, close + 1_500))).slice(0, 600) || undefined;
    }
    const lat = coordinate(wiki.field(t, 'lat'), 90);
    const lng = coordinate(wiki.field(t, 'long') || wiki.field(t, 'lon'), 180);
    const wikidata = /^Q\d{1,12}$/.exec(wiki.field(t, 'wikidata'))?.[0];
    const edited = /^\d{4}-\d{2}-\d{2}$/.exec(wiki.field(t, 'lastedit'))?.[0];
    const url = webAddress(wiki.field(t, 'url'));
    // "es:Plaza Mayor" is an article in another language.
    const article = f('wikipedia', 200)?.replace(/^:?en:/i, '');
    const wikipedia = article && !/^:?[a-z]{2,3}(-[a-z]+)?:/i.test(article) ? article : undefined;
    const image = f('image', 240)?.replace(/^(file|image):/i, '').trim();
    const optional = {
      alt: f('alt', 120), url, address: f('address', 160), directions: f('directions', 200),
      hours: f('hours', 200), price: f('price', 240), content, wikidata, wikipedia, image: image || undefined, edited,
      ...(lat !== undefined && lng !== undefined ? { lat, lng } : {})
    };
    listings.push({
      kind, name, section: parts[now].path, pageTitle: title, pageUrl,
      ...(Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) as Partial<Listing>)
    });
  }
  return { sections, listings };
};

/** A listing's own words, as the guide prints them: what a source shows. Name the figures to leave the story out. */
export const listingWords = (l: Listing, only?: ('hours' | 'price' | 'content')[]): string => {
  const has = (k: 'hours' | 'price' | 'content') => (!only || only.includes(k) ? l[k] ?? '' : '');
  return sentences([l.name + (l.alt ? ` (${l.alt})` : ''), has('hours'), has('price'), has('content')]);
};

/** The source of a fact from the guide, with the credit its licence asks for (for env.book.src). */
export const guideSource = (guide: Guide, words: string, listing?: Listing) => ({
  url: listing?.pageUrl ?? guide.url,
  title: `${listing?.pageTitle ?? guide.title} travel guide`,
  snippet: words,
  credit: WIKIVOYAGE_CREDIT,
  ...(listing?.edited ? { publishedAt: listing.edited } : guide.revisedAt ? { publishedAt: guide.revisedAt } : {})
});

// ------------------------------------------------------- finding the page ------

interface Page {
  title: string;
  index?: number;
  missing?: boolean;
  revisions?: { timestamp?: string; slots?: { main?: { content?: string } } }[];
  coordinates?: { lat: number; lon: number }[];
  pageprops?: { disambiguation?: string };
}
interface Answer {
  query?: { pages?: Page[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] };
}

const CONTENT = { prop: 'revisions|coordinates|pageprops', rvprop: 'content|timestamp', rvslots: 'main', colimit: '50', ppprop: 'disambiguation', redirects: '1' };
/** The centre of a place and the point on its guide are rarely further apart than this. */
const SAME_PLACE_KM = 60;
/** A region or an island is wide: the name and the country must both agree too. */
const SAME_REGION_KM = 250;
const MAX_DISTRICTS = 6;
const ENOUGH_SIGHTS = 8;

const words = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const titleOf = (s: string): string => s.replace(/[|[\]{}#<>_\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const sourceOf = (p: Page): string => p.revisions?.[0]?.slots?.main?.content ?? '';

const pointOf = (p: Page): { lat: number; lng: number } | null => {
  const c = p.coordinates?.[0];
  if (c && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return { lat: c.lat, lng: c.lon };
  const geo = /\{\{\s*geo\s*\|\s*(-?\d{1,3}(?:\.\d{1,9})?)\s*\|\s*(-?\d{1,3}(?:\.\d{1,9})?)/i.exec(sourceOf(p));
  return geo ? { lat: Number(geo[1]), lng: Number(geo[2]) } : null;
};

const isGuide = (p: Page): boolean =>
  !p.missing && !!sourceOf(p) && p.pageprops?.disambiguation === undefined && !/\{\{\s*disamb(ig|iguation)?\s*[|}]/i.test(sourceOf(p));

/** Is this page about this place? Its point decides; without one, the country must be on it. */
export const isSamePlace = (page: Page, place: GuidePlace): boolean => {
  const country = place.country ? words(place.country) : '';
  const named = (): boolean => !country || words(page.title).includes(country) || ` ${words(sourceOf(page).slice(0, 12_000))} `.includes(` ${country} `);
  // The middle of a country says little about where its guide's point is.
  if (country && country === words(place.name)) return words(page.title).startsWith(country);
  const at = pointOf(page);
  if (at && place.lat !== undefined && place.lng !== undefined) {
    const km = kmBetween(at, { lat: place.lat, lng: place.lng });
    if (km <= SAME_PLACE_KM) return true;
    return km <= SAME_REGION_KM && !!country && named() && words(page.title).startsWith(words(place.name));
  }
  return named();
};

const findPage = async (place: GuidePlace): Promise<Page | null> => {
  const name = titleOf(place.name);
  const country = titleOf(place.country ?? '');
  if (!name) return null;
  const isCountry = !country || words(country) === words(name);
  const wanted = [name, ...(isCountry ? [`${name} (country)`] : [`${name} (${country})`, `${name} (city)`])];
  const byName = await wikiApi<Answer>(HOST, { ...CONTENT, titles: wanted.join('|') });
  const pages = byName.query?.pages ?? [];
  const moved = new Map([...(byName.query?.normalized ?? []), ...(byName.query?.redirects ?? [])].map((r) => [r.from, r.to]));
  for (const w of wanted) {
    let title = w;
    for (let i = 0; i < 3 && moved.has(title); i += 1) title = moved.get(title)!;
    const page = pages.find((p) => p.title === title);
    if (page && isGuide(page) && isSamePlace(page, place)) return page;
  }
  if (isCountry && place.lat === undefined) return null;

  const found = await wikiApi<Answer>(HOST, { ...CONTENT, generator: 'search', gsrsearch: `${name} ${country}`.trim(), gsrlimit: '5', gsrnamespace: '0' });
  const hit = [...(found.query?.pages ?? [])]
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    // Found by words, so the title has to say the place too, and the place has to be where they said.
    .find((p) => isGuide(p) && !p.title.includes('/') && ` ${words(p.title)} `.includes(` ${words(name)} `) && isSamePlace(p, place));
  if (hit) return hit;
  if (place.lat === undefined || place.lng === undefined) return null;

  // Another name for the same spot: the guide whose own point is there.
  const near = await wikiApi<Answer>(HOST, { ...CONTENT, generator: 'geosearch', ggscoord: `${place.lat}|${place.lng}`, ggsradius: '5000', ggslimit: '5' });
  const here = { lat: place.lat, lng: place.lng };
  return (
    (near.query?.pages ?? [])
      .filter(isGuide)
      .map((p) => ({ p, at: pointOf(p) }))
      .filter((x): x is { p: Page; at: { lat: number; lng: number } } => !!x.at && kmBetween(x.at, here) <= 5)
      .sort((a, b) => Number(a.p.title.includes('/')) - Number(b.p.title.includes('/')) || kmBetween(a.at, here) - kmBetween(b.at, here))[0]?.p ?? null
  );
};

/** Titles of the district pages a city's guide links to, in its own order. */
const districtsOf = (title: string, source: string): string[] => {
  const out = new Set<string>();
  const mark = `[[${title}/`;
  for (let at = source.indexOf(mark); at >= 0 && out.size < 50; at = source.indexOf(mark, at + mark.length)) {
    const name = /^[^\]|#\n]{1,80}/.exec(source.slice(at + mark.length, at + mark.length + 80))?.[0].trim();
    if (name) out.add(`${title}/${name}`);
  }
  return [...out];
};

/** Listings from the districts nearest the middle of a city that is split into several pages. */
const districtListings = async (page: Page, place: GuidePlace): Promise<Listing[]> => {
  const titles = districtsOf(page.title, sourceOf(page));
  if (!titles.length) return [];
  let near = titles;
  const middle = place.lat !== undefined && place.lng !== undefined ? { lat: place.lat, lng: place.lng } : pointOf(page);
  if (titles.length > MAX_DISTRICTS && middle) {
    const points = await wikiApi<Answer>(HOST, { prop: 'coordinates', titles: titles.join('|'), colimit: '50', redirects: '1' }).catch(() => null);
    const placed = (points?.query?.pages ?? []).map((p) => ({ title: p.title, at: pointOf(p) })).filter((p): p is { title: string; at: { lat: number; lng: number } } => !!p.at);
    if (placed.length) near = placed.sort((a, b) => kmBetween(a.at, middle) - kmBetween(b.at, middle)).map((p) => p.title);
  }
  const answer = await wikiApi<Answer>(HOST, { ...CONTENT, titles: near.slice(0, MAX_DISTRICTS).join('|') });
  const order = new Map(near.map((t, i) => [t, i]));
  return (answer.query?.pages ?? [])
    .filter(isGuide)
    .sort((a, b) => (order.get(a.title) ?? 99) - (order.get(b.title) ?? 99))
    .flatMap((p) => parseGuidePage(p.title, sourceOf(p)).listings);
};

const load = async (place: GuidePlace): Promise<Guide | null> => {
  const page = await findPage(place);
  if (!page) return null;
  const { sections, listings } = parseGuidePage(page.title, sourceOf(page));
  // The city's own page is worth having without its districts.
  const more = listings.filter((l) => l.kind === 'see').length < ENOUGH_SIGHTS ? await districtListings(page, place).catch(() => []) : [];
  const revisedAt = page.revisions?.[0]?.timestamp;
  return { url: wikiPageUrl(HOST, page.title), title: page.title, sections, listings: [...listings, ...more], ...(revisedAt ? { revisedAt } : {}) };
};

const DAY_MS = 86_400_000;
const guides = new TtlCache<Guide | null>(DAY_MS, 60);

/** Test hook. */
export const __resetGuides = (): void => guides.clear();

export interface GuideAnswer {
  guide: Guide | null;
  /** False when the site did not answer: then nobody knows whether there is a page about the place. */
  answered: boolean;
}
/**
 * The guide of a place (a city, a region, a country), and whether the site answered at all. Never throws. Kept for a day
 * and shared, so every specialist may ask for the same place.
 */
export const askGuide = (place: GuidePlace, signal?: AbortSignal): Promise<GuideAnswer> => {
  const key = [words(place.name), words(place.country ?? ''), place.lat?.toFixed(1), place.lng?.toFixed(1)].join('|');
  const shared = guides.getOrSet(key, () => load(place)).then((guide) => {
    // A guide may be written tomorrow; "none" is remembered for an hour.
    if (!guide) guides.set(key, null, DAY_MS / 24);
    return guide;
  });
  return orStop<GuideAnswer, GuideAnswer>(shared.then((guide) => ({ guide, answered: true })), signal, { guide: null, answered: false });
};
/** The guide, or null when there is none or the site does not answer. */
export const fetchGuide = (place: GuidePlace, signal?: AbortSignal): Promise<Guide | null> => askGuide(place, signal).then((a) => a.guide);
