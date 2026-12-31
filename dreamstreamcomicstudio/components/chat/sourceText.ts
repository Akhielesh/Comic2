// What a source is called, when it was read, and which sentence of ours it stands behind. Pure text and a little DOM
// reading (claimAround), no React: the links, the marks, the sources row and the panel all say it the same way.
import { fileLink } from '../../services/reader/fileLink';
import { parseDate } from './artifacts/kit/timeAxis';

/** A page something here stands on. Everything but the address may be missing. */
export interface LinkSource {
  url: string;
  title?: string;
  /** Who publishes it. Without it the address says so. */
  site?: string;
  /** The page's own words, copied. */
  snippet?: string;
  /** When we read it (ISO). */
  readAt?: string;
  /** When it says it was published (ISO, or YYYY-MM-DD). */
  publishedAt?: string;
  /** The credit its licence asks for. */
  credit?: string;
}

/** Names people know better than the address. */
const KNOWN: Record<string, string> = {
  'wikipedia.org': 'Wikipedia', 'wikivoyage.org': 'Wikivoyage', 'wikimedia.org': 'Wikimedia', 'wikidata.org': 'Wikidata',
  'github.com': 'GitHub', 'arxiv.org': 'arXiv', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'news.ycombinator.com': 'Hacker News',
  'openstreetmap.org': 'OpenStreetMap', 'npmjs.com': 'npm', 'pypi.org': 'PyPI', 'nasa.gov': 'NASA'
};

const parsed = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** "perurail.com": the address without its "www." (and without a language in front: "en.wikipedia.org" is wikipedia.org). */
export const hostOf = (url: string): string => (parsed(url)?.hostname ?? '').replace(/^www\./i, '').toLowerCase();

const knownName = (host: string): string | undefined => {
  if (KNOWN[host]) return KNOWN[host];
  const parts = host.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const name = KNOWN[parts.slice(i).join('.')];
    if (name) return name;
  }
  return undefined;
};

/** "1 source", "3 sources". */
export const sourceCount = (n: number): string => `${n} ${n === 1 ? 'source' : 'sources'}`;

/** What to call a source. */
export const siteOf = (source: Pick<LinkSource, 'url' | 'site'>): string => {
  const given = source.site?.trim().replace(/^www\./i, '');
  if (given) return knownName(given.toLowerCase()) ?? given;
  const host = hostOf(source.url);
  return knownName(host) ?? (host || 'Source');
};

/** The letter on its tile: the first of its name that is one ("the" and "www" say nothing). */
export const tileLetter = (site: string): string => {
  const name = site.replace(/^the\s+/i, '');
  return (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '?').toUpperCase();
};

const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/**
 * An address as a person would say it: the site, and the part of the path that names the page. "https://www.perurail.com/
 * trains/the-voyager?ref=x" is perurail.com and "the voyager". A path that is only an id or a number says nothing.
 */
export const readableUrl = (url: string): { site: string; page: string } => {
  const u = parsed(url);
  if (!u) return { site: url, page: '' };
  const last = u.pathname.split('/').filter(Boolean).at(-1) ?? '';
  const page = decoded(last).replace(/\.(?:html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
  const isWords = /\p{L}{2}/u.test(page) && !/^(?:index|home|default)$/i.test(page) && !/\d{5}|^[0-9a-f]{12,}$/i.test(page.replace(/\s/g, ''));
  return { site: u.hostname.replace(/^www\./i, ''), page: isWords ? (page.length > 48 ? `${page.slice(0, 47).trimEnd()}…` : page) : '' };
};

/** Whether the words of a link are only its address again. */
export const isBareUrl = (words: string, href: string): boolean => {
  const plain = (s: string): string => decoded(s).trim().replace(/^(?:https?:\/\/)?(?:www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
  const said = plain(words);
  return said.length > 0 && (said === plain(href) || (/^(?:https?:\/\/|www\.)\S+$/i.test(words.trim()) && plain(href).startsWith(said.replace(/(?:…|\.\.\.)$/, ''))));
};

const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dateOf = (value: string | undefined): Date | null => {
  if (!value) return null;
  const d = parseDate(value);
  return Number.isNaN(d.getTime()) ? null : d;
};
const dayWords = (d: Date, now: Date): string =>
  new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).format(d);

/** "Published 3 Nov 2025", or nothing when nobody said. The year only when it is not this one. */
export const publishedWords = (publishedAt: string | undefined, now = new Date()): string => {
  const d = dateOf(publishedAt);
  if (!d) return '';
  return sameDay(d, now) ? 'Published today' : `Published ${dayWords(d, now)}`;
};

/** "Checked today at 14:05", "Checked 3 Nov": when we last saw the words. */
export const checkedWords = (readAt: string | undefined, now = new Date()): string => {
  const d = dateOf(readAt);
  if (!d) return '';
  if (sameDay(d, now)) return `Checked today at ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d)}`;
  return `Checked ${dayWords(d, now)}`;
};

/** The short date a list shows: "3 Nov". */
export const shortDay = (publishedAt: string | undefined, now = new Date()): string => {
  const d = dateOf(publishedAt);
  return d ? dayWords(d, now) : '';
};

/** Pages the reader has nothing to read on: a video, a map, a picture, a download. */
const NOT_AN_ARTICLE = /(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com|spotify\.com|openstreetmap\.org|instagram\.com|tiktok\.com|x\.com|twitter\.com|facebook\.com)$/i;
const NOT_A_PAGE = /\.(?:jpe?g|png|gif|webp|svg|mp[34]|mov|zip|gz|csv|xlsx?|docx?|pptx?|pdf)$/i;

/** Whether "Read here" has a chance: a web page with words, or a file the reader opens. */
export const canReadHere = (url: string): boolean => {
  const u = parsed(url);
  if (!u || !/^https?:$/.test(u.protocol)) return false;
  if (fileLink(url)) return true;
  if (NOT_AN_ARTICLE.test(u.hostname) || NOT_A_PAGE.test(u.pathname)) return false;
  return !(/(?:^|\.)google\./i.test(u.hostname) && u.pathname.startsWith('/maps')) && u.hostname !== 'maps.app.goo.gl';
};

// --------------------------------------------- the sentence a mark follows -----

/** Elements that begin a line of their own. */
const LINE_TAGS = new Set(['P', 'LI', 'UL', 'OL', 'DIV', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DT', 'DD', 'DL', 'TR', 'TABLE', 'BLOCKQUOTE', 'BR', 'FIGCAPTION', 'HEADER', 'FOOTER']);
const BLOCK = '[data-fact],p,li,dd,dt,tr,figcaption,blockquote,h1,h2,h3,h4,h5,h6';
/** Words that are not part of what is said: other marks, and what only a screen reader hears. */
const NOT_SAID = '[data-source-mark],.sr-only,[aria-hidden="true"]';
const SENTENCE_BREAK = /[.!?…]["'”’)\]]*\s+|[。！？]/gu;

/**
 * What a link stands behind: the sentence it is in, or, when it follows a finished sentence, that one. Read from the
 * page only when a panel opens. A card can say it outright with `data-fact` on the element that holds the fact.
 */
export const claimAround = (el: Element | null): string => (el ? sentenceAt(el).replace(/\s+/g, ' ').trim() : '');

const sentenceAt = (el: Element): string => {
  let block: Element | null = el.closest(BLOCK) ?? el.parentElement;
  let before = '';
  let whole = '';
  // A mark alone on its line, or beside a bare figure: the words are in the line around it.
  for (let up = 0; block && up < 4; up += 1, block = block.parentElement) {
    whole = '';
    before = '';
    let found = false;
    const walk = (node: Node): void => {
      if (node === el) {
        before = whole;
        found = true;
        if (el.matches(NOT_SAID)) return;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        whole += (node.nodeValue ?? '').replace(/\s+/g, ' ');
        return;
      }
      if (!(node instanceof Element) || (node !== el && node.matches(NOT_SAID))) return;
      const line = LINE_TAGS.has(node.tagName);
      if (line && whole && !whole.endsWith('\n')) whole += '\n';
      node.childNodes.forEach(walk);
      if (line && whole && !whole.endsWith('\n')) whole += '\n';
      // Cells and flex items stand apart without a space between them in the page's text.
      else if (whole && !/\s$/.test(whole) && (node.tagName === 'TD' || node.tagName === 'TH')) whole += ' ';
    };
    walk(block);
    if (!found) return '';
    if (whole.replace(/\s+/g, ' ').trim().length >= 12) break;
  }
  const at = before.length;
  // The line the mark is on, or the one before it when it has nothing of its own.
  let from = whole.lastIndexOf('\n', at - 1) + 1;
  let to = whole.indexOf('\n', at);
  if (to < 0) to = whole.length;
  if (!whole.slice(from, to).trim() && from > 0) {
    to = from - 1;
    from = whole.lastIndexOf('\n', to - 1) + 1;
  }
  const line = whole.slice(from, to);
  const place = Math.min(at - from, line.length);
  // The sentence that holds the mark. A mark right after a full stop belongs to the sentence that ended there.
  let start = 0;
  let end = line.length;
  for (const m of line.matchAll(SENTENCE_BREAK)) {
    const stop = m.index + m[0].length;
    if (stop >= place) {
      end = stop;
      break;
    }
    start = stop;
  }
  const own = line.slice(start, end).trim();
  if (/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(own)) return own;
  const earlier = line.slice(0, start).trim();
  const last = [...earlier.matchAll(SENTENCE_BREAK)].at(-1);
  return last ? earlier.slice(last.index + last[0].length) : earlier;
};
