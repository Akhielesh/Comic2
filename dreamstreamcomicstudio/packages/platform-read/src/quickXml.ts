// XML of one plain kind, very quickly: the cells of a sheet, which can be hundreds of megabytes of the same three elements.
// About ten times as fast as xml.ts, because an element's attributes stay one string until somebody asks for one of them.
// What it leaves out it refuses: a document type is `unsafe`, and tags that do not close each other are `damaged`.
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';
import type { XmlAttrs, XmlNode } from './xml.js';

export interface QuickEvents {
  /** `name` without its prefix; ask for attributes with `attrIn`. An empty element is also closed. */
  open(name: string, attrs: string): void;
  close(name: string): void;
  /** Words between tags, perhaps in several pieces. */
  text?(words: string): void;
}
export interface QuickReader {
  write(words: string): void;
  end(): void;
}

const FIVE: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** The five signs of XML and characters by number. Any other name stays as it is written. */
export const plainWords = (words: string): string =>
  words.includes('&')
    ? words.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
        if (name) return FIVE[name] ?? all;
        const code = hex ? parseInt(hex, 16) : Number(dec);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : '';
      })
    : words;

/** One attribute of an element, by its name as written; undefined when it has none. */
export const attrIn = (attrs: string, name: string): string | undefined => {
  for (let at = attrs.indexOf(name); at >= 0; at = attrs.indexOf(name, at + 1)) {
    const before = at === 0 ? 32 : attrs.charCodeAt(at - 1);
    if (before > 32) continue;
    let i = at + name.length;
    while (attrs.charCodeAt(i) <= 32) i += 1;
    if (attrs.charCodeAt(i) !== 61) continue;
    i += 1;
    while (attrs.charCodeAt(i) <= 32) i += 1;
    const quote = attrs[i];
    if (quote !== '"' && quote !== "'") continue;
    const end = attrs.indexOf(quote, i + 1);
    return end < 0 ? undefined : plainWords(attrs.slice(i + 1, end));
  }
  return undefined;
};

/** All of them, for the small elements of a large part. */
export const attrsIn = (attrs: string): XmlAttrs => {
  const out: XmlAttrs = Object.create(null) as XmlAttrs;
  for (const m of attrs.matchAll(/(?<![^\s="'])([^\s="']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const value = plainWords(m[2] ?? m[3]);
    out[m[1]] = value;
    const colon = m[1].indexOf(':');
    if (colon >= 0) out[m[1].slice(colon + 1)] ??= value;
  }
  return out;
};

/** Elements below one that is of interest, as a small tree: a conditional format, a comment. */
export class TreeKeeper {
  private stack: XmlNode[] = [];
  private nodes = 0;
  constructor(private readonly most = 200_000) {}
  get on(): boolean {
    return this.stack.length > 0;
  }
  open(name: string, attrs: string): void {
    if ((this.nodes += 1) > this.most) throw new ReadRefusal('too-large');
    const node: XmlNode = { name, full: name, attrs: attrsIn(attrs), children: [] };
    this.stack[this.stack.length - 1]?.children.push(node);
    this.stack.push(node);
  }
  text(words: string): void {
    this.stack[this.stack.length - 1]?.children.push(words);
  }
  /** The whole tree when its first element ends, else null. */
  close(): XmlNode | null {
    const node = this.stack.pop();
    return node && !this.stack.length ? node : null;
  }
}

/** Where a tag ends: the first ">" that does not stand inside of an attribute. -1 when it is not all here yet. */
const endOf = (xml: string, from: number): number => {
  for (let end = xml.indexOf('>', from); end >= 0; end = xml.indexOf('>', end + 1)) {
    const before = xml.charCodeAt(end - 1);
    // Nearly every tag ends right after a quote that closes, or has no attributes at all.
    if (before === 34 && xml.charCodeAt(end - 2) !== 61) return end;
    let quote = 0;
    for (let i = from; i < end; i += 1) {
      const c = xml.charCodeAt(i);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === 34 || c === 39) quote = c;
    }
    if (!quote) return end;
  }
  return -1;
};

/** The longest tag there can be: past this it is not one, and waiting for its end would fill the memory. */
const LONGEST_TAG = 4 * 1024 * 1024;

export const quickXml = (on: QuickEvents, caps: Pick<ReadCaps, 'xmlDepth'> = READ_CAPS): QuickReader => {
  const damaged = (): ReadRefusal => new ReadRefusal('damaged');
  const standing: string[] = [];
  const names = new Map<string, string>();
  let rest = '';
  let started = false;

  const local = (full: string): string => {
    let name = names.get(full);
    if (name === undefined) {
      name = full.slice(full.indexOf(':') + 1);
      if (names.size < 2000) names.set(full, name);
    }
    return name;
  };
  /** Reads as far as it can, and gives back where it stopped. */
  const read = (xml: string): number => {
    let at = 0;
    for (;;) {
      const tag = xml.indexOf('<', at);
      const stop = tag < 0 ? xml.length : tag;
      if (stop > at && on.text && standing.length) {
        // A sign cut in two by the end of a piece waits for the next one.
        const cut = tag < 0 ? xml.lastIndexOf('&') : -1;
        if (cut >= at && xml.length - cut < 12 && !xml.includes(';', cut)) {
          if (cut > at) on.text(plainWords(xml.slice(at, cut)));
          return cut;
        }
        on.text(plainWords(xml.slice(at, stop)));
      }
      if (tag < 0) return xml.length;
      const next = xml.charCodeAt(tag + 1);
      if (Number.isNaN(next)) return tag;
      if (next === 33) {
        if (xml.startsWith('<!--', tag)) {
          const end = xml.indexOf('-->', tag + 4);
          if (end < 0) return tag;
          at = end + 3;
        } else if (xml.startsWith('<![CDATA[', tag)) {
          const end = xml.indexOf(']]>', tag + 9);
          if (end < 0) return tag;
          if (standing.length) on.text?.(xml.slice(tag + 9, end));
          at = end + 3;
        } else if (xml.length - tag < 9) return tag;
        else throw new ReadRefusal(xml.startsWith('<!DOCTYPE', tag) ? 'unsafe' : 'damaged');
        continue;
      }
      if (next === 63) {
        const end = xml.indexOf('?>', tag + 2);
        if (end < 0) return tag;
        at = end + 2;
        continue;
      }
      const end = endOf(xml, tag + 1);
      if (end < 0) return tag;
      at = end + 1;
      if (next === 47) {
        const full = xml.slice(tag + 2, end).trimEnd();
        if (standing.pop() !== full) throw damaged();
        on.close(local(full));
        continue;
      }
      const empty = xml.charCodeAt(end - 1) === 47;
      let i = tag + 1;
      const last = empty ? end - 1 : end;
      while (i < last && xml.charCodeAt(i) > 32) i += 1;
      const full = xml.slice(tag + 1, i);
      if (!full) throw damaged();
      started = true;
      const name = local(full);
      on.open(name, i < last ? xml.slice(i + 1, last) : '');
      if (empty) on.close(name);
      else {
        standing.push(full);
        if (standing.length > caps.xmlDepth) throw new ReadRefusal('unsafe');
      }
    }
  };
  return {
    write(words) {
      const xml = rest ? rest + words : words;
      const at = read(xml);
      rest = at < xml.length ? xml.slice(at) : '';
      if (rest.length > LONGEST_TAG) throw damaged();
    },
    end() {
      if (rest.trim() || standing.length || !started) throw damaged();
    }
  };
};
