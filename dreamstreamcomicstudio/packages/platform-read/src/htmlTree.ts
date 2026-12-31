// A web page's text as a tree, however carelessly it was written: tags left open, attributes without quotes, a "<" in the
// middle of a sentence. It is read in the reader's worker, where there is no browser to ask, and closes what was left open
// as a browser does. Nothing here runs, loads or keeps anything of the page but its words and names.
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';
import { HTML_ENTITIES } from './entities.js';
import type { XmlNode } from './xml.js';

const EMPTY = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Everything up to their own end tag is one piece of text. */
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noembed', 'noframes', 'iframe']);
const BLOCKS = /^(?:address|article|aside|blockquote|center|details|dialog|dd|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|li|main|menu|nav|ol|p|pre|search|section|summary|table|ul)$/;
/** An element of the first kind is over when one of the second kind starts, up to a border neither crosses. */
const ENDS: readonly [closes: RegExp, by: RegExp, border: RegExp][] = [
  [/^p$/, BLOCKS, /^(?:button|table|td|th|caption|object|template)$/],
  [/^li$/, /^li$/, /^(?:ul|ol|menu|dir)$/],
  [/^d[dt]$/, /^d[dt]$/, /^dl$/],
  [/^option$/, /^(?:option|optgroup)$/, /^select$/],
  [/^r[bpt]c?$/, /^r[bpt]c?$/, /^ruby$/],
  [/^t[dh]$/, /^(?:t[dhr]|tbody|thead|tfoot)$/, /^table$/],
  [/^tr$/, /^(?:tr|tbody|thead|tfoot)$/, /^table$/],
  [/^(?:tbody|thead|tfoot)$/, /^(?:tbody|thead|tfoot)$/, /^table$/],
  [/^(?:caption|colgroup)$/, /^(?:tbody|thead|tfoot|tr)$/, /^table$/]
];
/** How words look: their end may stand across the end of a paragraph, and nothing else ends with them. */
const MARKS = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u']);
const CELL = /^t[dh]$/;

const letterOf = (code: number): string => {
  if (code >= 0x80 && code <= 0x9f) return new TextDecoder('windows-1252').decode(Uint8Array.of(code));
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
};
const BASIC = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]]);
export const plainLetters = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,30}));?/gi, (all, hex: string | undefined, digits: string | undefined, name: string | undefined) => {
        if (hex) return letterOf(parseInt(hex, 16));
        if (digits) return letterOf(Number(digits));
        const known = BASIC.get((name as string).toLowerCase()) ?? (Object.hasOwn(HTML_ENTITIES, name as string) ? HTML_ENTITIES[name as string] : undefined);
        return known ?? all;
      })
    : s;

export const htmlTree = (html: string, caps: ReadCaps = READ_CAPS): XmlNode => {
  const root: XmlNode = { name: 'html', full: 'html', attrs: {}, children: [] };
  const open: XmlNode[] = [root];
  let nodes = 0;
  const top = (): XmlNode => open[open.length - 1];
  const say = (text: string): void => {
    if (text) top().children.push(plainLetters(text));
  };
  /** The first paragraph, list or box that is open inside `at`; -1 when there is none. */
  const blockIn = (at: number): number => {
    for (let i = at + 1; i < open.length; i += 1) if (BLOCKS.test(open[i].name)) return i;
    return -1;
  };
  /** A mark that ends inside a paragraph it began outside of: the paragraph goes on without it, its words so far keep it. */
  const endMark = (at: number): void => {
    const from = blockIn(at);
    if (from < 0) {
      open.length = at;
      return;
    }
    // Whatever is open is the last thing in what holds it.
    const block = open[from];
    open[from - 1].children.pop();
    open[at - 1].children.push(block);
    const still = from < open.length - 1 ? block.children.pop() : undefined;
    if (block.children.length) block.children = [{ ...open[at], children: block.children }];
    if (still) block.children.push(still);
    open.splice(at, from - at);
  };
  const close = (name: string): void => {
    const heading = /^h[1-6]$/.test(name);
    let at = open.length - 1;
    while (at > 0 && open[at].name !== name && !(heading && /^h[1-6]$/.test(open[at].name))) at -= 1;
    // An end tag for something that is not open says nothing; one across a table's cell stops there.
    if (at <= 0 || (name !== 'table' && !/^t[rdh]$|^t(?:body|head|foot)$/.test(name) && open.slice(at + 1).some((n) => CELL.test(n.name)))) return;
    if (MARKS.has(name)) endMark(at);
    else if (BLOCKS.test(name) || /^t|^(?:body|caption|button|object|option|optgroup|ruby|r[bpt]c?|template|title|video|audio|svg|math)$/.test(name) || blockIn(at) < 0) open.length = at;
  };
  const space = /[\s/]/;
  let at = 0;
  let words = 0;
  while (at < html.length) {
    const from = html.indexOf('<', at);
    if (from === -1) break;
    const next = html[from + 1] ?? '';
    if (!/[a-z!?/]/i.test(next) || (next === '/' && !/[a-z]/i.test(html[from + 2] ?? ''))) {
      // A "<" that starts nothing is a sign like any other.
      at = from + 1;
      continue;
    }
    say(html.slice(words, from));
    if (next === '!' || next === '?') {
      const [opens, ends] = html.startsWith('<!--', from) ? [4, '-->'] : html.startsWith('<![CDATA[', from) ? [9, ']]>'] : [2, '>'];
      const stop = html.indexOf(ends, from + opens);
      if (opens === 9) top().children.push(html.slice(from + 9, stop === -1 ? html.length : stop));
      at = words = stop === -1 ? html.length : stop + ends.length;
      continue;
    }
    // The name, then attributes up to the ">" that ends the tag; a tag that never ends takes the rest with it.
    let to = from + (next === '/' ? 2 : 1);
    const start = to;
    while (to < html.length && !space.test(html[to]) && html[to] !== '>') to += 1;
    const full = html.slice(start, to).toLowerCase();
    const attrs = Object.create(null) as XmlNode['attrs'];
    let closed = false;
    while (to < html.length && html[to] !== '>') {
      closed = html[to] === '/' && html[to + 1] === '>';
      if (space.test(html[to])) {
        to += 1;
        continue;
      }
      const key = to;
      to += 1;
      while (to < html.length && !space.test(html[to]) && html[to] !== '>' && html[to] !== '=') to += 1;
      const name = html.slice(key, to).toLowerCase();
      let after = to;
      while (/\s/.test(html[after] ?? '')) after += 1;
      let value = '';
      if (html[after] === '=') {
        to = after + 1;
        while (/\s/.test(html[to] ?? '')) to += 1;
        const quote = html[to] === '"' || html[to] === "'" ? html[to] : '';
        const begins = quote ? to + 1 : to;
        if (quote) {
          const stop = html.indexOf(quote, begins);
          to = stop === -1 ? html.length : stop + 1;
          value = html.slice(begins, stop === -1 ? html.length : stop);
        } else {
          while (to < html.length && !/[\s>]/.test(html[to])) to += 1;
          value = html.slice(begins, to);
        }
      }
      if (!(name in attrs)) attrs[name] = plainLetters(value);
    }
    at = words = Math.min(html.length, to + 1);
    if (to >= html.length) break;
    if (next === '/') {
      close(full.slice(full.indexOf(':') + 1));
      continue;
    }
    if ((nodes += 1) > caps.xmlNodes) throw new ReadRefusal('too-large');
    const name = full.slice(full.indexOf(':') + 1);
    if (name === 'html' || name === 'body') {
      // One of each, whatever the page says.
      const holder = name === 'html' ? root : open.find((n) => n.name === 'body');
      if (holder) {
        holder.attrs = { ...attrs, ...holder.attrs };
        continue;
      }
    }
    for (const [closes, by, border] of ENDS) {
      if (!by.test(name)) continue;
      for (let i = open.length - 1; i > 0 && !border.test(open[i].name); i -= 1)
        if (closes.test(open[i].name)) {
          open.length = i;
          break;
        }
    }
    // A link cannot stand in a link: the one before was never ended.
    if (name === 'a') for (let i = open.length - 1; i > 0 && !/^(?:table|t[dh]|caption|object|template)$/.test(open[i].name); i -= 1) if (open[i].name === 'a') endMark(i);
    const node: XmlNode = { name, full, attrs, children: [] };
    top().children.push(node);
    if (EMPTY.has(name) || closed) continue;
    if (RAW.has(name)) {
      const end = new RegExp(`</${name}\\s*>`, 'gi');
      end.lastIndex = at;
      const stop = end.exec(html);
      const text = html.slice(at, stop ? stop.index : html.length);
      if (text) node.children.push(name === 'title' || name === 'textarea' ? plainLetters(text) : text);
      at = words = stop ? end.lastIndex : html.length;
      continue;
    }
    // Past this depth what comes stands beside, not inside: nobody nests like that on purpose.
    if (open.length < caps.xmlDepth) open.push(node);
  }
  say(html.slice(words));
  return root;
};
