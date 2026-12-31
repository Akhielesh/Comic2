// A small, forgiving HTML tree for reading public pages (articleExtract.ts). Not a browser parser:
// it knows enough about unclosed and void tags to find a page's text, and it is linear in the size
// of the page whatever the page holds (one pass, each character looked at a fixed number of times),
// because the pages come from strangers.

import { asciiLower, parseAttributes } from './htmlScan.js';

export interface PageElement {
  tag: string;
  attrs: Map<string, string>;
  parent: PageElement | null;
  children: PageNode[];
}
/** A run of text (entities not decoded yet) or an element. */
export type PageNode = string | PageElement;

export interface Page {
  root: PageElement;
  /** The bodies of `<script type="application/ld+json">`, in page order. */
  jsonLd: string[];
}

/** Deeper than this, elements are laid flat, so walking a page never runs out of stack. */
const MAX_DEPTH = 100;
/** Real pages of this size have some ten thousand; past it, tags are skipped and their text kept. */
const MAX_ELEMENTS = 40_000;
const MAX_JSON_LD = 400_000;

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
/** Their content is not markup. */
const RAW = new Set('script style textarea title iframe noembed noframes xmp'.split(' '));
/** Starting one of these ends an open paragraph. */
const ENDS_P = new Set(
  'address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul'.split(' ')
);
/** Starting the key ends an open sibling of these kinds, looking no further up than the fences. */
const ENDS_SIBLING: Record<string, { ends: string[]; fence: string[] }> = {
  li: { ends: ['li'], fence: ['ul', 'ol', 'menu'] },
  dt: { ends: ['dt', 'dd'], fence: ['dl'] },
  dd: { ends: ['dt', 'dd'], fence: ['dl'] },
  tr: { ends: ['tr', 'td', 'th'], fence: ['table', 'tbody', 'thead', 'tfoot'] },
  td: { ends: ['td', 'th'], fence: ['tr', 'table'] },
  th: { ends: ['td', 'th'], fence: ['tr', 'table'] },
  tbody: { ends: ['tr', 'td', 'th', 'thead', 'tbody'], fence: ['table'] },
  tfoot: { ends: ['tr', 'td', 'th', 'tbody'], fence: ['table'] },
  option: { ends: ['option'], fence: ['select'] }
};
/** A closing tag does not reach past these to close something further out. */
const CLOSE_FENCE = new Set(['table', 'td', 'th', 'article', 'main', 'body']);

/** "<div/>" opens a div all the same, as in a browser; "/>" closes only tags HTML does not know. */
const SLASH_IGNORED = new Set('a article b blockquote div em i li ol p pre section span strong table td th tr ul'.split(' '));

const NAME = /[a-zA-Z0-9:-]/;
const isLetter = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

export const parsePage = (html: string): Page => {
  const lower = asciiLower(html);
  const n = html.length;
  const root: PageElement = { tag: '#page', attrs: new Map(), parent: null, children: [] };
  const jsonLd: string[] = [];
  let jsonLdSize = 0;
  const stack: PageElement[] = [root];
  let elements = 0;
  let textFrom = 0;
  let i = 0;
  // Once a quote or an end marker is known to be missing from here on, it is not searched for again.
  const noMore = { '"': false, "'": false };

  const top = () => stack[stack.length - 1];
  const flushText = (to: number) => {
    if (to > textFrom) top().children.push(html.slice(textFrom, to));
  };
  const popTo = (index: number) => {
    stack.length = Math.max(1, index);
  };
  /** Close the nearest open element named in `ends`, unless a fence is met first. */
  const endOpen = (ends: readonly string[], fence: readonly string[]) => {
    for (let k = stack.length - 1; k > 0; k -= 1) {
      const t = stack[k].tag;
      if (ends.includes(t)) {
        popTo(k);
        return true;
      }
      if (fence.includes(t)) return false;
    }
    return false;
  };

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    const next = html.charCodeAt(lt + 1);
    // <!-- … -->, <!doctype …>, <?xml …>
    if (next === 33 || next === 63) {
      const comment = html.startsWith('<!--', lt);
      const end = html.indexOf(comment ? '-->' : '>', lt + (comment ? 4 : 2));
      flushText(lt);
      if (end === -1) {
        textFrom = n;
        break;
      }
      i = end + (comment ? 3 : 1);
      textFrom = i;
      continue;
    }
    const closing = next === 47;
    const nameAt = lt + (closing ? 2 : 1);
    if (!isLetter(html.charCodeAt(nameAt))) {
      i = lt + 1; // a stray "<" is text
      continue;
    }
    let p = nameAt + 1;
    while (p < n && p - nameAt < 60 && NAME.test(html[p])) p += 1;
    const tag = lower.slice(nameAt, p);
    const attrsAt = p;
    // To the tag's ">", stepping over quoted values. A "<" first means the tag was never closed.
    let end = -1;
    while (p < n) {
      const c = html[p];
      if (c === '>') {
        end = p;
        break;
      }
      if (c === '<') break;
      if ((c === '"' || c === "'") && !noMore[c] && /[=\s]/.test(html[p - 1])) {
        const q = html.indexOf(c, p + 1);
        if (q === -1) noMore[c] = true;
        else p = q;
      }
      p += 1;
    }
    const inner = html.slice(attrsAt, end === -1 ? p : end);
    flushText(lt);
    i = end === -1 ? p : end + 1;
    textFrom = i;

    if (closing) {
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === tag) {
          popTo(k);
          break;
        }
        if (CLOSE_FENCE.has(stack[k].tag)) break;
      }
      continue;
    }

    if (RAW.has(tag)) {
      const close = lower.indexOf(`</${tag}`, i);
      const bodyEnd = close === -1 ? n : close;
      if (tag === 'script') {
        if (jsonLdSize < MAX_JSON_LD && /ld\+json/i.test(inner.slice(0, 2_000))) {
          const body = html.slice(i, bodyEnd);
          if (body.length + jsonLdSize <= MAX_JSON_LD) {
            jsonLd.push(body);
            jsonLdSize += body.length;
          }
        }
      }
      const gt = close === -1 ? -1 : html.indexOf('>', close);
      i = close === -1 || gt === -1 ? n : gt + 1;
      textFrom = i;
      continue;
    }

    if (ENDS_P.has(tag)) endOpen(['p'], ['div', 'section', 'article', 'main', 'li', 'td', 'th', 'blockquote', 'figure', 'button', 'table']);
    const sibling = ENDS_SIBLING[tag];
    if (sibling) endOpen(sibling.ends, sibling.fence);

    if (elements >= MAX_ELEMENTS) continue;
    elements += 1;
    const el: PageElement = { tag, attrs: inner.length > 1 ? parseAttributes(inner.slice(0, 16_000)) : new Map(), parent: top(), children: [] };
    top().children.push(el);
    if (!VOID.has(tag) && !(inner.endsWith('/') && !SLASH_IGNORED.has(tag)) && stack.length < MAX_DEPTH) stack.push(el);
  }
  if (textFrom < n) flushText(n);
  return { root, jsonLd };
};

const LATIN1 = (
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest ' +
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');
const ENTITIES = new Map<string, string>([
  ...LATIN1.map((name, k): [string, string] => [name, String.fromCharCode(160 + k)]),
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' '], ['shy', ''], ['zwnj', ''], ['zwj', ''],
  ['ndash', '\u2013'], ['mdash', '\u2014'], ['lsquo', '\u2018'], ['rsquo', '\u2019'], ['sbquo', '\u201a'], ['ldquo', '\u201c'], ['rdquo', '\u201d'], ['bdquo', '\u201e'],
  ['hellip', '\u2026'], ['bull', '\u2022'], ['prime', '\u2032'], ['Prime', '\u2033'], ['lsaquo', '\u2039'], ['rsaquo', '\u203a'], ['euro', '\u20ac'], ['trade', '\u2122'],
  ['larr', '\u2190'], ['uarr', '\u2191'], ['rarr', '\u2192'], ['darr', '\u2193'], ['minus', '\u2212'], ['ne', '\u2260'], ['le', '\u2264'], ['ge', '\u2265'], ['asymp', '\u2248'],
  ['ensp', ' '], ['emsp', ' '], ['thinsp', ' '], ['lrm', '\u200e'], ['rlm', '\u200f'], ['OElig', '\u0152'], ['oelig', '\u0153'], ['Scaron', '\u0160'], ['scaron', '\u0161'], ['dagger', '\u2020']
]);

/** Character references as text. One pass, so "&amp;lt;" reads "&lt;", as a browser shows it. */
export const decodeText = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));?/g, (whole, dec?: string, hex?: string, name?: string) => {
        if (name) return ENTITIES.get(name) ?? whole;
        let code = dec ? Number(dec) : parseInt(hex as string, 16);
        // Windows-1252 numbers that old pages use for quotes and dashes.
        if (code >= 128 && code <= 159) code = '\u20ac\ufffd\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\ufffd\u017d\ufffd\ufffd\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\ufffd\u017e\u0178'.charCodeAt(code - 128);
        if (code === 160) return ' ';
        if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
        return String.fromCodePoint(code);
      })
    : s;

/** Every element under `from`, in page order. */
export const allElements = (from: PageElement): PageElement[] => {
  const out: PageElement[] = [];
  const visit = (el: PageElement) => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      out.push(c);
      visit(c);
    }
  };
  visit(from);
  return out;
};

/** All the text under a node, spaces collapsed. */
export const textOf = (node: PageNode, max = 200_000): string => {
  const parts: string[] = [];
  let size = 0;
  const visit = (x: PageNode) => {
    if (size > max) return;
    if (typeof x === 'string') {
      parts.push(x);
      size += x.length;
    } else {
      if (x.tag === 'br') parts.push(' ');
      for (const c of x.children) visit(c);
      if (!INLINE.has(x.tag)) parts.push(' ');
    }
  };
  visit(node);
  return decodeText(parts.join('')).replace(/\s+/g, ' ').trim();
};

/** Elements that sit inside a line of text. */
export const INLINE = new Set(
  'a abbr acronym b bdi bdo big cite code data del dfn em font i ins kbd label mark q rp rt ruby s samp small span strike strong sub sup time tt u var wbr'.split(' ')
);
