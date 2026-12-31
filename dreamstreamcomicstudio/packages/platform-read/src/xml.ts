// XML as events or as a small tree. No document type is acted on and no entity beyond XML's own five is ever replaced, so
// a file cannot grow itself or name another one. Depth and size are held to the caps while it is read.
import { SaxesParser } from 'saxes';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';

/**
 * An element's attributes, each under its full name (`r:id`) and, when no other attribute has it, without its prefix
 * (`id`). An attribute written without a prefix always keeps its own name.
 */
export type XmlAttrs = Record<string, string | undefined>;

export interface XmlEvents {
  /** `name` without its prefix; `full` as it is written. */
  open?(name: string, attrs: XmlAttrs, full: string): void;
  close?(name: string, full: string): void;
  /** Words between tags, CDATA included, spaces as they are. */
  text?(text: string): void;
}

export interface XmlOptions {
  caps?: Pick<ReadCaps, 'xmlDepth' | 'xmlNodes'>;
  /** Names of characters (`nbsp`) that a web page or a book may use without saying what they are: HTML_ENTITIES. */
  entities?: Readonly<Record<string, string>>;
  /** Read on past mistakes instead of refusing the file as damaged. */
  forgive?: boolean;
}

export interface XmlReader {
  write(words: string): void;
  /** Nothing more comes. Refuses a file that stops in the middle. */
  end(): void;
}

const localName = (full: string): string => {
  const colon = full.indexOf(':');
  return colon === -1 ? full : full.slice(colon + 1);
};

const bothForms = (raw: Record<string, string>): XmlAttrs => {
  const attrs: XmlAttrs = Object.create(null) as XmlAttrs;
  let prefixed = false;
  for (const full in raw) {
    attrs[full] = raw[full];
    if (full.includes(':')) prefixed = true;
  }
  if (prefixed) for (const full in raw) if (full.includes(':')) attrs[localName(full)] ??= raw[full];
  return attrs;
};

/** For a part that comes in pieces (`Zip.pieces`). */
export const xmlReader = (on: XmlEvents, options: XmlOptions = {}): XmlReader => {
  const { xmlDepth, xmlNodes } = options.caps ?? READ_CAPS;
  const parser = new SaxesParser({ position: false });
  // Added to the parser's own object: XML's five (&amp; &lt; …) are inherited there and a copy would lose them.
  if (options.entities) Object.assign(parser.ENTITIES, options.entities);
  let depth = 0;
  let nodes = 0;
  const names = new Map<string, string>();
  const standing: string[] = [];
  const short = (full: string): string => {
    let name = names.get(full);
    if (name === undefined) {
      name = localName(full);
      if (names.size < 2000) names.set(full, name);
    }
    return name;
  };
  parser.on('error', (error) => {
    // An entity nobody defined stays in the words as it is written; it never stands for anything.
    if (options.forgive || /entity/.test(error.message)) return;
    throw new ReadRefusal('damaged');
  });
  parser.on('opentag', (tag) => {
    depth += 1;
    nodes += 1;
    if (depth > xmlDepth) throw new ReadRefusal('unsafe');
    if (nodes > xmlNodes) throw new ReadRefusal('too-large');
    if (options.forgive) standing.push(tag.name);
    on.open?.(short(tag.name), bothForms(tag.attributes as Record<string, string>), tag.name);
  });
  parser.on('closetag', (tag) => {
    depth -= 1;
    standing.pop();
    on.close?.(short(tag.name), tag.name);
  });
  if (on.text) {
    const say = (words: string): void => on.text?.(words);
    parser.on('text', say);
    parser.on('cdata', say);
  }
  return {
    write: (words) => void parser.write(words),
    end() {
      parser.close();
      // Forgiven for stopping early: whoever listens still hears every element end.
      for (let full = standing.pop(); full !== undefined; full = standing.pop()) on.close?.(short(full), full);
    }
  };
};

export const readXml = (text: string, on: XmlEvents, options?: XmlOptions): void => {
  const reader = xmlReader(on, options);
  reader.write(text);
  reader.end();
};

export interface XmlNode {
  name: string;
  full: string;
  attrs: XmlAttrs;
  children: (XmlNode | string)[];
}

/** A whole small part (relations, styles, a book's contents) as a tree. A sheet or a story is read as events instead. */
export const xmlTree = (text: string, options?: XmlOptions): XmlNode => {
  const root: XmlNode = { name: '', full: '', attrs: {}, children: [] };
  const open: XmlNode[] = [root];
  readXml(
    text,
    {
      open(name, attrs, full) {
        const node: XmlNode = { name, full, attrs, children: [] };
        open[open.length - 1].children.push(node);
        open.push(node);
      },
      close: () => void open.pop(),
      text: (words) => void open[open.length - 1].children.push(words)
    },
    options
  );
  const top = root.children.find((c): c is XmlNode => typeof c !== 'string');
  if (!top) throw new ReadRefusal('damaged');
  return top;
};

export const childrenOf = (node: XmlNode | undefined, name?: string): XmlNode[] =>
  node ? node.children.filter((c): c is XmlNode => typeof c !== 'string' && (name === undefined || c.name === name)) : [];
export const childOf = (node: XmlNode | undefined, name: string): XmlNode | undefined => childrenOf(node, name)[0];
/** The first element of that name anywhere below. */
export const findNode = (node: XmlNode | undefined, name: string): XmlNode | undefined => {
  for (const child of childrenOf(node)) {
    const found = child.name === name ? child : findNode(child, name);
    if (found) return found;
  }
  return undefined;
};
export const textOf = (node: XmlNode | undefined): string => (node ? node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('') : '');
