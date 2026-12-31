// A drawing inside a page or a book (SVG), built again from its shapes alone. What comes out holds no script, no link, no
// style sheet and no address of anything outside itself, so it can be shown as a picture like any other.
//
// A drawing that is opened by itself keeps all it has (`drawingWords`): there it is only measured before the browser
// draws it, because a few lines can ask for the same shapes a million times over.
import type { ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';
import { decodeWords } from './decode.js';
import { childrenOf, textOf, xmlTree, type XmlNode } from './xml.js';

const SHAPES = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'symbol', 'use', 'clipPath', 'mask', 'pattern', 'marker',
  'linearGradient', 'radialGradient', 'stop', 'title', 'desc'
]);
const FACTS = new Set([
  'id', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'd', 'points', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'transform', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'opacity', 'color', 'display', 'visibility',
  'font-family', 'font-size', 'font-style', 'font-weight', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'clip-path', 'clip-rule', 'mask', 'overflow',
  'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'patternUnits', 'patternContentUnits', 'patternTransform', 'clipPathUnits', 'maskUnits', 'maskContentUnits',
  'marker-start', 'marker-mid', 'marker-end', 'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY', 'orient', 'vector-effect', 'shape-rendering', 'text-rendering'
]);
/** Said in `style="…"`, each becomes a fact of its own when it is one of the above. */
const MOST = 2_000_000;

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Only what points inside the drawing itself. */
const harmless = (value: string): boolean => !/(?:javascript|data|https?|file|vbscript):|expression\(|@import|\\/i.test(value) && !/url\(\s*["']?(?!\s*["']?#)/i.test(value);

/** Names of HTML's parser are in small letters; a drawing's own have capitals. */
const CAPITALS = new Map([...SHAPES, ...FACTS].map((n) => [n.toLowerCase(), n]));

export interface Drawing {
  svg: string;
  width?: number;
  height?: number;
  title?: string;
}

const pixels = (raw: string | undefined): number | undefined => {
  const m = /^([\d.]+)\s*(px|pt|in|cm|mm|em|ex)?$/.exec((raw ?? '').trim());
  const n = m ? Number(m[1]) * ({ px: 1, pt: 96 / 72, in: 96, cm: 37.8, mm: 3.78, em: 16, ex: 8 }[m[2] ?? 'px'] ?? 1) : NaN;
  return n > 0 && n < 20_000 ? Math.round(n * 10) / 10 : undefined;
};

/** Shapes drawn again, each as often as it stands inside something that stands for something else. Half of it is a second. */
const MOST_REPEATS = 300_000;
/** For one of the many drawings of a page, a book or a file of slides. */
const MOST_REPEATS_INSIDE = 50_000;
/** What is laid over a shape is drawn anew for it, over all of it. */
const LAID_OVER = 10;

interface Load {
  /** Elements drawn below one element, itself included, with everything they stand for. */
  all: number;
  /** The same, each counted as often as it is a copy of a copy. */
  copies: number;
}
const NONE: Load = { all: 0, copies: 0 };
const NAMED = /url\(\s*["']?#([^"')\s]+)/g;
const SIGNS = /^marker(?:-(?:start|mid|end))?$/;

/** How much of a drawing is the same shapes again. */
export const repeatsIn = (root: XmlNode, inside = 0): number => {
  const byId = new Map<string, XmlNode>();
  const sheets: string[] = [];
  const gather = (node: XmlNode): void => {
    if (node.attrs.id && !byId.has(node.attrs.id)) byId.set(node.attrs.id, node);
    if (node.name === 'style') sheets.push(textOf(node));
    for (const child of node.children) if (typeof child !== 'string') gather(child);
  };
  gather(root);
  /** What a style sheet lays over the elements of a class (`.x`) or a name (`#x`); under '' over any of them. */
  const styled = new Map<string, string[]>();
  for (const rule of sheets.join('\n').split('}')) {
    const start = rule.lastIndexOf('{');
    const names = [...rule.slice(start + 1).matchAll(NAMED)].map((m) => m[1]);
    if (!names.length) continue;
    for (const one of rule.slice(rule.lastIndexOf('{', start - 1) + 1, start).split(',')) {
      const key = /[.#][\w-]+$/.exec(one.trim())?.[0] ?? '';
      styled.set(key, [...(styled.get(key) ?? []), ...names]);
    }
  }

  const known = new Map<XmlNode, Load>();
  const open = new Set<XmlNode>();
  const standsFor = (id: string): Load => {
    const node = byId.get(id);
    // One that leads back to itself is left out by the browser too. A colour that runs is no shape.
    return !node || open.has(node) || /gradient$/i.test(node.name) ? NONE : loadOf(node);
  };
  const loadOf = (node: XmlNode): Load => {
    const was = known.get(node);
    if (was) return was;
    open.add(node);
    let { all, copies } = { all: 1, copies: 0 };
    const lay = (id: string, times: number): void => {
      const over = standsFor(id);
      copies += over.copies * times + over.all * times * LAID_OVER;
      all += over.all * times;
    };
    const link = node.attrs.href ?? node.attrs['xlink:href'] ?? '';
    if (node.name === 'use' && link.startsWith('#')) {
      const to = standsFor(link.slice(1));
      all += to.all;
      copies += to.all + to.copies;
    } else if (/^data:image\/svg/i.test(link)) copies += within(link);
    // The signs of a line stand on each of its points.
    const points = (node.attrs.d ?? node.attrs.points ?? '').split(/[\s,]+/).length;
    for (const fact in node.attrs) {
      const value = node.attrs[fact] ?? '';
      if (!value.includes('url(')) continue;
      for (const m of value.matchAll(NAMED)) lay(m[1], SIGNS.test(fact) || (fact === 'style' && /marker/.test(value)) ? points : 1);
    }
    if (styled.size) for (const key of ['', `#${node.attrs.id ?? ''}`, ...(node.attrs.class ?? '').split(/\s+/).map((name) => `.${name}`)]) for (const id of styled.get(key) ?? []) lay(id, 1);
    for (const child of node.children) {
      if (typeof child === 'string') continue;
      const own = loadOf(child);
      all += own.all;
      copies += own.copies;
    }
    open.delete(node);
    const load = { all, copies };
    known.set(node, load);
    return load;
  };
  const inner = new Map<string, number>();
  const within = (address: string): number => {
    let load = inner.get(address);
    if (load === undefined) {
      load = Infinity;
      try {
        const comma = address.indexOf(',');
        const words = address.slice(comma + 1);
        if (inside < 3) load = repeatsIn(xmlTree(/;base64$/i.test(address.slice(0, comma)) ? atob(words) : decodeURIComponent(words), { forgive: true }), inside + 1);
      } catch {
        // The browser cannot read it either.
        load = 0;
      }
      inner.set(address, load);
    }
    return load;
  };
  return loadOf(root).copies;
};

const LONG_NAMES = /<!ENTITY\s+([\w:.-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g;
/** Where the drawing itself begins, and the names its document type gives to longer words. */
const beginning = (words: string): { from: number; names: Map<string, string> } => {
  const names = new Map<string, string>();
  const after = (end: string, from: number): number => {
    const at = words.indexOf(end, from);
    if (at < 0) throw new ReadRefusal('damaged');
    return at + end.length;
  };
  let at = 0;
  for (;;) {
    while (/\s|\ufeff/.test(words.charAt(at))) at += 1;
    if (words.startsWith('<?', at)) at = after('?>', at);
    else if (words.startsWith('<!--', at)) at = after('-->', at);
    else if (words.startsWith('<!DOCTYPE', at)) {
      const start = at;
      for (let list = false; ; at += 1) {
        const c = words.charAt(at);
        if (!c) throw new ReadRefusal('damaged');
        if (c === '"' || c === "'") at = after(c, at + 1) - 1;
        else if (words.startsWith('<!--', at)) at = after('-->', at) - 1;
        else if (c === '[') list = true;
        else if (c === ']') list = false;
        else if (c === '>' && !list) break;
      }
      at += 1;
      const type = words.slice(start, at).replace(/<!--[^]*?-->/g, '');
      let said = 0;
      for (const [, name, a, b] of type.matchAll(LONG_NAMES)) {
        const value = a ?? b ?? '';
        // Words that hold a tag or another name can grow without end.
        if (/[<&%]/.test(value)) throw new ReadRefusal('unsafe');
        if (!names.has(name)) names.set(name, escape(value));
        said += 1;
      }
      if (said !== type.split('<!ENTITY').length - 1) throw new ReadRefusal('unsafe');
    } else return { from: at, names };
  }
};

/**
 * A drawing that is opened by itself, as words to show: its document type is taken off, with the names it gave to longer
 * words written out. Refused when the browser would stand still over it.
 */
export const drawingWords = (bytes: Uint8Array, caps: ReadCaps): string => {
  const words = decodeWords(bytes).text;
  const { from, names } = beginning(words);
  let room = caps.entryBytes;
  const own = names.size
    ? words.slice(from).replace(/&([\w:.-]+);/g, (all, name: string) => {
        const value = names.get(name) ?? all;
        if ((room -= value.length) < 0) throw new ReadRefusal('too-large');
        return value;
      })
    : words.slice(from);
  if (repeatsIn(xmlTree(own, { caps })) > MOST_REPEATS) {
    throw new ReadRefusal('too-large', 'This drawing repeats its shapes so many times that this device would stand still. Download it and open it in an app for drawings.');
  }
  return own;
};

/** Null when there is nothing to draw in it, or far too much. */
export const rebuildSvg = (root: XmlNode): Drawing | null => {
  if (repeatsIn(root) > MOST_REPEATS_INSIDE) return null;
  let out = '';
  let shapes = 0;
  const write = (node: XmlNode, top: boolean): void => {
    const name = CAPITALS.get(node.name.toLowerCase()) ?? '';
    if (!SHAPES.has(name) || out.length > MOST) return;
    if (/^(?:path|rect|circle|ellipse|line|polyline|polygon|text|use)$/.test(name)) shapes += 1;
    const facts = new Map<string, string>();
    for (const full in node.attrs) {
      const fact = CAPITALS.get(full.toLowerCase()) ?? '';
      const value = node.attrs[full] ?? '';
      if (FACTS.has(fact) && harmless(value)) facts.set(fact, value);
    }
    for (const part of (node.attrs.style ?? '').split(';')) {
      const colon = part.indexOf(':');
      const fact = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      if (colon > 0 && FACTS.has(fact) && !/^(?:id|d|x|y|width|height|viewBox)$/.test(fact) && harmless(value)) facts.set(fact, value);
    }
    if (name === 'use') {
      const to = node.attrs.href ?? node.attrs['xlink:href'] ?? '';
      if (!/^#[\w.:-]+$/.test(to)) return;
      facts.set('href', to);
    }
    if (top) facts.set('xmlns', 'http://www.w3.org/2000/svg');
    out += `<${name}${[...facts].map(([k, v]) => ` ${k}="${escape(v)}"`).join('')}>`;
    const words = /^(?:text|tspan|title|desc)$/.test(name);
    for (const child of node.children) {
      if (typeof child !== 'string') write(child, false);
      else if (words) out += escape(child);
    }
    out += `</${name}>`;
  };
  const box = (root.attrs.viewBox ?? root.attrs.viewbox ?? '').trim().split(/[\s,]+/).map(Number);
  const [w, h] = box.length === 4 && box.every(Number.isFinite) ? [box[2], box[3]] : [undefined, undefined];
  const width = pixels(root.attrs.width) ?? (pixels(root.attrs.height) && w && h ? Math.round(((pixels(root.attrs.height) as number) * w) / h) : w);
  const height = pixels(root.attrs.height) ?? (width && w && h ? Math.round((width * h) / w) : h);
  // Without a size of its own a picture is drawn in a box nobody asked for.
  write({ ...root, attrs: { ...root.attrs, ...(width && height ? { width: String(width), height: String(height) } : {}) } }, true);
  if (!shapes || out.length > MOST) return null;
  const title = textOf(childrenOf(root, 'title')[0]).replace(/\s+/g, ' ').trim();
  return { svg: out, ...(width && height ? { width, height } : {}), ...(title ? { title } : {}) };
};
