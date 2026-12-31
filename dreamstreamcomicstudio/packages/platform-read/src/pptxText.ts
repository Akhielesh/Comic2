// PowerPoint slides as words with places: titles, text in reading order, tables, charts, speaker notes, what a picture
// shows, and which slides are hidden. It is what the assistant reads, what find looks through, what the contents list, and
// what a slide is shown as when it cannot be drawn.
//
//   readPptx(bytes, caps)        every slide as pieces, each with the box it stands in
//   pptxText(bytes, caps)        the same as sections of words (contract `ReadText`); a place is `s:<slide>`
//
// PowerPoint reads a slide in the order its boxes were made, which is seldom the order a person reads it in. The boxes are
// parted by the widest gap between them, again and again, so a column stays a column and a row a row (`inOrder`).
import { cleanAlt, cleanLanguage, directionOf, plural } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { seriesFormat, valueSays } from './chartPlain.js';
import { ReadRefusal, type ReadSection, type ReadText } from './contract.js';
import { numberIn } from './listNumbers.js';
import { ommlText } from './mathText.js';
import { writeWith } from './numberFormat.js';
import { cleanAuthor, cleanTitle, partFrom, relationsOf, type Relation } from './officePackage.js';
import { shiftedText } from './raised.js';
import { signs } from './symbols.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import { openZip, type Zip } from './zip.js';

/** Where something stands, as parts of the slide: 0 is its left or top edge, 1 its right or bottom one. */
export interface SlideBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface SlideLine {
  text: string;
  /** The same with what is crossed out between ~~ and ~~, for somebody who does not see it. */
  crossed?: string;
  /** How far it is set in, from 0. */
  level: number;
  /** Its sign or number, when the slide shows one. */
  mark?: string;
  direction?: 'rtl';
}
export interface SlideSeries {
  name: string;
  values: (number | null)[];
  /** How its numbers are written, when it is not plainly: '0.0"%"'. See `valueSays`. */
  format?: string;
}
export type SlidePiece = { box?: SlideBox } & (
  | { as: 'words'; role?: 'title' | 'subtitle'; lines: SlideLine[] }
  /** `joined`: the empty places, as `row:column`, that a cell before or above them reaches over. */
  | { as: 'table'; rows: string[][]; head: boolean; joined?: Record<string, 'before' | 'above'> }
  /** `part`: the picture in the package. Without one it is a drawing, and only what it shows is known. */
  | { as: 'picture'; part?: string; alt?: string }
  /** `more`: points left out before the last one, when there are too many to list. */
  | { as: 'chart'; title?: string; labels: string[]; series: SlideSeries[]; more?: number }
  | { as: 'film' | 'sound'; part?: string; ending?: string; alt?: string }
);
export interface SlideText {
  /** Its place among the slides, from 1. */
  number: number;
  /** The slide's own title, or the line that stands as one. Empty when it has none. */
  title: string;
  hidden?: true;
  pieces: SlidePiece[];
  notes: SlideLine[];
  /** The part it is in, and how much there is to draw on it, counted in shapes: one with thousands of them is not drawn. */
  part: string;
  shapes: number;
}
export interface Deck {
  title?: string;
  author?: string;
  language?: string;
  /** In CSS pixels. */
  width: number;
  height: number;
  slides: SlideText[];
  /** Named groups of slides, by the number each starts at. */
  sections: { title: string; from: number }[];
}

const EMU = 914_400 / 96;
const MOST_LINES = 4000;
const MOST_POINTS = 60;
const MOST_SERIES = 12;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How a group's own coordinates lie on the slide. */
interface Lie {
  x: number;
  y: number;
  sx: number;
  sy: number;
}
const FLAT: Lie = { x: 0, y: 0, sx: 1, sy: 1 };

const number = (raw: string | undefined): number => {
  const n = Number(raw);
  return raw !== undefined && Number.isFinite(n) ? n : 0;
};
const on = (raw: string | undefined): boolean => raw === '1' || raw === 'true' || raw === 'on';
const rectOf = (xfrm: XmlNode | undefined): Rect | undefined => {
  const [off, ext] = [childOf(xfrm, 'off'), childOf(xfrm, 'ext')];
  if (!off || !ext) return undefined;
  const rect = { x: number(off.attrs.x), y: number(off.attrs.y), w: number(ext.attrs.cx), h: number(ext.attrs.cy) };
  // Stood on its side: the box it takes up is the one turned with it.
  const turn = Math.abs(number(xfrm?.attrs.rot) / 60_000) % 180;
  return turn > 45 && turn < 135 ? { x: rect.x + (rect.w - rect.h) / 2, y: rect.y + (rect.h - rect.w) / 2, w: rect.h, h: rect.w } : rect;
};
const laid = (rect: Rect, lie: Lie): Rect => ({ x: lie.x + rect.x * lie.sx, y: lie.y + rect.y * lie.sy, w: rect.w * lie.sx, h: rect.h * lie.sy });

/** The branch of a file that offers more than one: the plain one when there is one, for it is what every program knows. */
const KNOWN_BRANCH = /^(?:a14|p14|a16|p15|v2|a|p|r)$/;
const branches = (node: XmlNode): XmlNode[] =>
  childrenOf(node).flatMap((child) => {
    if (child.name !== 'AlternateContent') return [child];
    const choice = childrenOf(child, 'Choice').find((c) => (c.attrs.Requires ?? '').split(/\s+/).every((n) => KNOWN_BRANCH.test(n)));
    const taken = choice ?? childOf(child, 'Fallback') ?? childOf(child, 'Choice');
    return taken ? branches(taken) : [];
  });

/** What it takes to draw one of these, next to a shape. All the rest is a point of a line, a colour or a measure. */
const WEIGHTS: ReadonlyMap<string, number> = new Map([['sp', 1], ['pic', 1], ['graphicFrame', 1], ['grpSp', 1], ['cxnSp', 1], ['chart', 20], ['tc', 1 / 8], ['r', 1 / 16], ['fld', 1 / 16], ['br', 1 / 16]]);
const SPECK = 1 / 400;
const weigh = (node: XmlNode | undefined): number => {
  let sum = 0;
  for (const child of node ? branches(node) : []) sum += (WEIGHTS.get(child.name) ?? SPECK) + weigh(child);
  return sum;
};

// ── The order a slide is read in ─────────────────────────────────────────────────────────────────────────────────────

interface Placed<T> {
  item: T;
  rect?: Rect;
}
/**
 * Boxes in reading order. The widest empty band that runs across all of them parts them, a level one before an upright one
 * of the same width; where nothing parts them they keep the order of the file. `rightFirst`: slides that read from the right.
 */
export const inOrder = <T>(all: readonly Placed<T>[], rightFirst = false): T[] => {
  const known = all.filter((p): p is Placed<T> & { rect: Rect } => p.rect !== undefined && (p.rect.w > 0 || p.rect.h > 0));
  const loose = all.filter((p) => !known.includes(p as Placed<T> & { rect: Rect })).map((p) => p.item);
  const part = (items: readonly (Placed<T> & { rect: Rect })[], depth: number): T[] => {
    if (items.length < 2 || depth > 40) return items.map((i) => i.item);
    const widest = (from: (r: Rect) => number, size: (r: Rect) => number): { gap: number; at: number } => {
      const sorted = [...items].sort((a, b) => from(a.rect) - from(b.rect));
      let end = from(sorted[0].rect) + size(sorted[0].rect);
      let best = { gap: -Infinity, at: 0 };
      for (const { rect } of sorted.slice(1)) {
        const gap = from(rect) - end;
        if (gap > best.gap) best = { gap, at: from(rect) };
        end = Math.max(end, from(rect) + size(rect));
      }
      return best;
    };
    const down = widest((r) => r.y, (r) => r.h);
    const across = widest((r) => r.x, (r) => r.w);
    // Boxes of text have empty edges, so two that lie a little over each other are still apart.
    const slack = Math.min(...items.map((i) => Math.min(i.rect.w || Infinity, i.rect.h || Infinity))) * 0.25;
    const level = down.gap >= across.gap;
    const best = level ? down : across;
    if (best.gap < -slack) return items.map((i) => i.item);
    const before = items.filter(({ rect }) => (level ? rect.y : rect.x) < best.at);
    const after = items.filter(({ rect }) => (level ? rect.y : rect.x) >= best.at);
    if (!before.length || !after.length) return items.map((i) => i.item);
    const [first, second] = level || !rightFirst ? [before, after] : [after, before];
    return [...part(first, depth + 1), ...part(second, depth + 1)];
  };
  return [...part(known, 0), ...loose];
};

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Written {
  lines: SlideLine[];
  /** The largest letters in it, in hundredths of a point; 0 when the box does not say. */
  size: number;
}
interface TextWay {
  /** Lines of a list by default: the body of a slide. */
  listed: boolean;
  slide: number;
  room: { lines: number; characters: number };
}

const runText = (node: XmlNode): string => {
  const props = childOf(node, 'rPr');
  const face = childOf(props, 'sym')?.attrs.typeface ?? childOf(props, 'latin')?.attrs.typeface;
  const text = signs(textOf(childOf(node, 't')), face);
  const raised = number(props?.attrs.baseline);
  return raised ? shiftedText(text, raised > 0 ? 'up' : 'down') : text;
};
const FORMATS: Readonly<Record<string, string>> = { arabic: 'decimal', romanUc: 'upperRoman', romanLc: 'lowerRoman', alphaUc: 'upperLetter', alphaLc: 'lowerLetter' };
/** The number of a list's line as PowerPoint writes it: "3.", "(c)", "IV)". */
const counted = (scheme: string, n: number): string => {
  const [, kind = 'arabic', style = 'Period'] = /^(arabic|romanUc|romanLc|alphaUc|alphaLc)(\w*)$/.exec(scheme) ?? [];
  const text = numberIn(n, FORMATS[kind]);
  return style === 'ParenBoth' ? `(${text})` : style === 'ParenR' ? `${text})` : style === 'Plain' ? text : `${text}.`;
};

const tidyLine = (text: string): string => text.replace(/[\u000b\t]+/g, ' ').replace(/[ \u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(); // eslint-disable-line no-control-regex

const writtenIn = (body: XmlNode | undefined, way: TextWay): Written => {
  const lines: SlideLine[] = [];
  let size = 0;
  const counts = new Map<string, number>();
  for (const p of childrenOf(body, 'p')) {
    if (way.room.lines <= 0 || way.room.characters <= 0) break;
    let text = '';
    /** Where the words are crossed out, in pairs: from, to. */
    const struck: number[] = [];
    for (const child of branches(p)) {
      if (child.name === 'r') {
        const from = text.length;
        text += runText(child);
        if (/^(?:sng|dbl)Strike$/.test(childOf(child, 'rPr')?.attrs.strike ?? '') && text.slice(from).trim()) {
          if (struck[struck.length - 1] === from) struck.pop();
          else struck.push(from);
          struck.push(text.trimEnd().length);
        }
        size = Math.max(size, number(childOf(child, 'rPr')?.attrs.sz));
      } else if (child.name === 'br') text += '\n';
      else if (child.name === 'fld') text += /^slidenum$/i.test(child.attrs.type ?? '') ? String(way.slide) : textOf(childOf(child, 't'));
      else if (child.name === 'm' || child.name === 'oMathPara' || child.name === 'oMath') text += ommlText(child);
    }
    const crossed = struck.length ? tidyLine(struck.reduce((all, at, i) => all + text.slice(struck[i - 1] ?? 0, at) + '~~', '') + text.slice(struck[struck.length - 1])) : '';
    text = tidyLine(text);
    if (text.length > way.room.characters) text = text.slice(0, way.room.characters);
    const props = childOf(p, 'pPr');
    const level = Math.min(8, Math.max(0, number(props?.attrs.lvl)));
    const auto = childOf(props, 'buAutoNum');
    let mark: string | undefined;
    // A line further in does not end the count of the steps above it.
    const forget = (from: number): void => {
      for (const other of [...counts.keys()]) if (Number(other.split(':')[0]) >= from) counts.delete(other);
    };
    if (!text) {
      if (!auto) forget(level);
      continue;
    }
    if (auto) {
      const key = `${level}:${auto.attrs.type ?? ''}`;
      const n = (counts.get(key) ?? number(auto.attrs.startAt ?? '1') - 1) + 1;
      forget(level);
      counts.set(key, n);
      mark = counted(auto.attrs.type ?? 'arabicPeriod', n);
    } else {
      forget(level);
      const sign = childOf(props, 'buChar');
      if (sign || (way.listed && !childOf(props, 'buNone'))) mark = '\u2022';
    }
    way.room.lines -= 1;
    way.room.characters -= text.length;
    lines.push({ text, ...(crossed ? { crossed } : {}), level, ...(mark ? { mark } : {}), ...(on(props?.attrs.rtl) || directionOf(text) === 'rtl' ? { direction: 'rtl' as const } : {}) });
  }
  return { lines, size };
};

// ── Charts and drawings made of words ────────────────────────────────────────────────────────────────────────────────

type Points = Map<number, string>;
const pointsOf = (node: XmlNode | undefined): Points => {
  const cache = findNode(node, 'strCache') ?? findNode(node, 'numCache') ?? childOf(findNode(node, 'multiLvlStrCache'), 'lvl') ?? findNode(node, 'strLit') ?? findNode(node, 'numLit');
  return new Map(childrenOf(cache, 'pt').map((pt) => [number(pt.attrs.idx), textOf(childOf(pt, 'v')).trim()]));
};
const countOf = (points: Points): number => {
  let last = -1;
  for (const at of points.keys()) if (at > last) last = at;
  return last + 1;
};
const chartPiece = (root: XmlNode): Extract<SlidePiece, { as: 'chart' }> => {
  const chart = root.name === 'chart' ? root : findNode(root, 'chart');
  const title = childrenOf(findNode(childOf(chart, 'title'), 'rich'), 'p')
    .map((p) => childrenOf(p, 'r').map(runText).join(''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const found: { name: string; values: Points; format?: string }[] = [];
  let labels: Points = new Map();
  const area = childOf(chart, 'plotArea');
  const formatOf = (node: XmlNode | undefined): { code?: string; linked: boolean } | null => {
    const own = childOf(node, 'numFmt');
    return own ? { code: own.attrs.formatCode, linked: on(own.attrs.sourceLinked) } : null;
  };
  const nameAxis = formatOf(childOf(area, 'catAx') ?? childOf(area, 'dateAx'));
  const numbers = formatOf(childOf(area, 'valAx'));
  const cells = (node: XmlNode | undefined): string | undefined => textOf(childOf(findNode(node, 'numCache'), 'formatCode')).trim() || undefined;
  const date1904 = on(childOf(root, 'date1904')?.attrs.val);
  for (const plot of childrenOf(area))
    for (const ser of childrenOf(plot, 'ser')) {
      if (found.length >= MOST_SERIES) break;
      const names = childOf(ser, 'cat') ?? childOf(ser, 'xVal');
      const written = (nameAxis && !nameAxis.linked ? nameAxis.code : undefined) ?? cells(names);
      const cats = pointsOf(names);
      if (written && findNode(names, 'numCache')) for (const [at, c] of cats) if (c && Number.isFinite(Number(c))) cats.set(at, writeWith(written, Number(c), { date1904 }).trim());
      if (countOf(cats) > countOf(labels)) labels = cats;
      const from = childOf(ser, 'val') ?? childOf(ser, 'yVal');
      const format = seriesFormat(formatOf(childOf(ser, 'dLbls')) ?? formatOf(childOf(plot, 'dLbls')), cells(from), numbers);
      const tx = childOf(ser, 'tx');
      found.push({ name: (pointsOf(tx).get(0) ?? textOf(childOf(tx, 'v'))).trim(), values: pointsOf(from), ...(format ? { format } : {}) });
    }
  // Of a long line the first stretch and the last point, and how many stand between them.
  const all = found.reduce((n, s) => Math.max(n, countOf(s.values)), countOf(labels));
  const more = Math.max(0, all - MOST_POINTS - 1);
  const shown = <T>(points: Points, as: (words: string) => T, count = all): T[] => [...Array.from({ length: more ? MOST_POINTS : count }, (_, i) => as(points.get(i) ?? '')), ...(more ? [as(points.get(all - 1) ?? '')] : [])];
  const value = (v: string): number | null => (v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1e6) / 1e6);
  return { as: 'chart', ...(title ? { title } : {}), labels: labels.size ? shown(labels, (c) => c) : [], series: found.map(({ values, ...s }) => ({ ...s, values: shown(values, value, countOf(values)) })), ...(more ? { more } : {}) };
};
/** A drawing made from a list (SmartArt), as the list it was made from. */
const diagramLines = (root: XmlNode, way: TextWay): SlideLine[] => {
  const points = new Map<string, XmlNode>();
  let top = '';
  for (const pt of childrenOf(childOf(root, 'ptLst'), 'pt')) {
    const id = pt.attrs.modelId ?? '';
    const type = pt.attrs.type ?? 'node';
    if (type === 'doc') top = id;
    if (type === 'node' || type === 'asst' || type === 'doc') points.set(id, pt);
  }
  const under = new Map<string, { to: string; at: number }[]>();
  for (const cxn of childrenOf(childOf(root, 'cxnLst'), 'cxn')) {
    if ((cxn.attrs.type ?? 'parOf') !== 'parOf') continue;
    const from = cxn.attrs.srcId ?? '';
    const list = under.get(from) ?? [];
    list.push({ to: cxn.attrs.destId ?? '', at: number(cxn.attrs.srcOrd) });
    under.set(from, list);
  }
  const lines: SlideLine[] = [];
  const seen = new Set<string>();
  const go = (id: string, level: number): void => {
    if (seen.has(id) || level > 12) return;
    seen.add(id);
    const words = id === top ? [] : writtenIn(childOf(points.get(id), 't'), way).lines;
    if (words.length) lines.push({ ...words[0], text: words.map((l) => l.text).join(' '), level: Math.min(8, level), mark: '\u2022' });
    for (const { to } of (under.get(id) ?? []).sort((a, b) => a.at - b.at)) go(to, id === top ? 0 : level + (words.length ? 1 : 0));
  };
  if (top) go(top, 0);
  for (const id of points.keys()) go(id, 0);
  return lines;
};

// ── A slide ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const TITLES = new Set(['title', 'ctrTitle']);
/** Placeholders with something the layout repeats on every slide. */
const FURNITURE = new Set(['dt', 'ftr', 'sldNum', 'hdr']);

interface Holders {
  byIndex: Map<string, Rect>;
  byType: Map<string, Rect>;
}
/** The box for a kind of placeholder, or for the one it goes back to. */
const nearest = ({ byType }: Holders, type: string): Rect | undefined => byType.get(type) ?? byType.get(type === 'title' ? 'ctrTitle' : type === 'ctrTitle' ? 'title' : 'body');
interface Found {
  piece: SlidePiece;
  /** Pieces of a group stay together. */
  inner?: Placed<Found>[];
  size: number;
}

const SOUNDS = new Set(['mp3', 'm4a', 'aac', 'wav', 'wma', 'oga', 'mid', 'midi', 'aif', 'aiff', 'au', 'flac']);
/** A part that only adds to a slide: one that is damaged is left out, and the slide is read without it. */
const unlessBroken = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch (error) {
    if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
    return undefined;
  }
};

class Slides {
  private holders = new Map<string, Holders>();
  /** What a layout, or the slides behind all others, has to draw. */
  private weights = new Map<string, number>();
  private room: TextWay['room'];
  private languages = new Map<string, number>();

  /** What the charts and drawings of the slide being read add to it. */
  private drawn = 0;

  constructor(
    private zip: Zip,
    private caps: ReadCaps
  ) {
    this.room = { lines: caps.blocks, characters: caps.textCharacters };
  }
  private tree(part: string): XmlNode {
    return xmlTree(this.zip.text(part), { caps: this.caps });
  }

  private weightOf(part: string): number {
    const known = this.weights.get(part);
    if (known !== undefined) return known;
    const weight = weigh(unlessBroken(() => this.tree(part)));
    this.weights.set(part, weight);
    return weight;
  }

  private holdersOf(part: string, above?: Holders): Holders {
    const known = this.holders.get(part);
    if (known) return known;
    const out: Holders = { byIndex: new Map(), byType: new Map(above?.byType) };
    this.holders.set(part, out);
    if (!this.zip.has(part)) return out;
    const look = (node: XmlNode | undefined): void => {
      for (const child of node ? branches(node) : []) {
        if (child.name === 'grpSp') look(child);
        const ph = findNode(childrenOf(child).find((c) => /^nv\w*Pr$/.test(c.name)), 'ph');
        if (!ph) continue;
        const rect = rectOf(childOf(childOf(child, 'spPr'), 'xfrm'));
        const type = ph.attrs.type ?? 'obj';
        const from = rect ?? nearest(out, type);
        if (!from) continue;
        if (ph.attrs.idx !== undefined) out.byIndex.set(ph.attrs.idx, from);
        if (rect || !out.byType.has(type)) out.byType.set(type, from);
      }
    };
    const shown = childOf(childOf(unlessBroken(() => this.tree(part)), 'cSld'), 'spTree');
    look(shown);
    this.weights.set(part, weigh(shown));
    return out;
  }
  private layoutOf(relations: Map<string, Relation>): Holders | undefined {
    const layout = [...relations.values()].find((r) => r.type === 'slideLayout' && !r.outside);
    if (!layout || !this.zip.has(layout.target)) return undefined;
    const known = this.holders.get(layout.target);
    if (known) return known;
    const master = [...relationsOf(this.zip, layout.target, this.caps).values()].find((r) => r.type === 'slideMaster' && !r.outside);
    const out = this.holdersOf(layout.target, master ? this.holdersOf(master.target) : undefined);
    // Both are drawn under every slide that has this layout.
    this.weights.set(layout.target, (this.weights.get(layout.target) ?? 0) + (master ? (this.weights.get(master.target) ?? 0) : 0));
    return out;
  }
  private weightUnder(relations: Map<string, Relation>): number {
    const layout = [...relations.values()].find((r) => r.type === 'slideLayout' && !r.outside);
    return (layout && this.weights.get(layout.target)) ?? 0;
  }

  read(part: string, at: number, width: number, height: number, rightFirst: boolean): SlideText {
    const root = this.tree(part);
    const relations = relationsOf(this.zip, part, this.caps);
    const holders = this.layoutOf(relations);
    this.drawn = 0;
    const way = (listed: boolean): TextWay => ({ listed, slide: at, room: this.room });

    const nodesIn = (parent: XmlNode, lie: Lie): Placed<Found>[] => {
      const out: Placed<Found>[] = [];
      for (const child of branches(parent)) {
        if (!/^(?:sp|pic|graphicFrame|grpSp|cxnSp)$/.test(child.name)) continue;
        const about = childrenOf(child).find((c) => /^nv\w*Pr$/.test(c.name));
        const names = childOf(about, 'cNvPr');
        if (on(names?.attrs.hidden)) continue;
        if (child.name === 'grpSp') {
          const xfrm = childOf(childOf(child, 'grpSpPr'), 'xfrm');
          const [own, inner] = [rectOf(xfrm), childOf(xfrm, 'chOff')];
          const extent = childOf(xfrm, 'chExt');
          const [sx, sy] = own && extent ? [number(extent.attrs.cx) > 0 ? own.w / number(extent.attrs.cx) : 1, number(extent.attrs.cy) > 0 ? own.h / number(extent.attrs.cy) : 1] : [1, 1];
          const nested: Lie = own && inner ? { sx: lie.sx * sx, sy: lie.sy * sy, x: lie.x + (own.x - number(inner.attrs.x) * sx) * lie.sx, y: lie.y + (own.y - number(inner.attrs.y) * sy) * lie.sy } : lie;
          const all = nodesIn(child, nested);
          if (!all.length) continue;
          const alt = cleanAlt(names?.attrs.descr);
          // A drawing put together from shapes, with a word on what it shows.
          if (alt && all.every(({ item }) => item.piece.as === 'picture')) out.push({ item: { piece: { as: 'picture', alt }, size: 0 }, rect: own && laid(own, lie) });
          else out.push({ item: { piece: all[0].item.piece, inner: all, size: 0 }, rect: own && laid(own, lie) });
          continue;
        }
        const found = this.piece(child, { relations, part, way, holders });
        if (found) out.push({ item: { piece: found.piece, size: found.size }, rect: found.rect && laid(found.rect, lie) });
      }
      return out;
    };
    const tree = childOf(childOf(root, 'cSld'), 'spTree');
    const placed = tree ? nodesIn(tree, FLAT) : [];

    const flat = (all: Placed<Found>[]): (Found & { rect?: Rect })[] => inOrder(all.map((p) => ({ item: p, rect: p.rect })), rightFirst).flatMap((p) => (p.item.inner ? flat(p.item.inner) : [{ ...p.item, rect: p.rect }]));
    let nodes = flat(placed.filter((p) => !(p.item.piece.as === 'words' && p.item.piece.role === 'title')));
    const titled = placed.filter((p) => p.item.piece.as === 'words' && p.item.piece.role === 'title').map((p) => ({ ...p.item, rect: p.rect }));
    if (!titled.length) {
      // Nobody used the box for a title: the short line in the largest letters near the top stands as one, and on the first slide wherever it is.
      const large = Math.max(0, ...nodes.map((n) => n.size));
      const own = nodes.find((n) => n.piece.as === 'words' && n.size === large && large >= 1800 && (n.rect?.y ?? 0) < height * EMU * (at === 1 ? 0.8 : 0.45) && n.piece.lines.length <= 2 && n.piece.lines[0].text.length <= 120 && !n.piece.lines[0].mark);
      if (own && nodes.length > 1) {
        nodes = nodes.filter((n) => n !== own);
        titled.push({ ...own, rect: own.rect, piece: { ...(own.piece as Extract<SlidePiece, { as: 'words' }>), role: 'title' } });
      }
    }
    const pieces = [...titled, ...nodes].map(({ piece, rect }): SlidePiece => {
      if (!rect) return piece;
      const part4 = (n: number): number => Math.round(n * 10_000) / 10_000;
      return { ...piece, box: { x: part4(rect.x / EMU / width), y: part4(rect.y / EMU / height), width: part4(rect.w / EMU / width), height: part4(rect.h / EMU / height) } };
    });
    const first = pieces[0];
    const title = first?.as === 'words' && first.role === 'title' ? first.lines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim() : '';
    return {
      number: at,
      title: title.length > 300 ? `${title.slice(0, 299)}\u2026` : title,
      ...(root.attrs.show !== undefined && !on(root.attrs.show) ? { hidden: true as const } : {}),
      pieces,
      notes: this.notes(relations, at),
      part,
      shapes: Math.ceil(this.weightUnder(relations) + weigh(tree) + this.drawn)
    };
  }

  private piece(child: XmlNode, from: { relations: Map<string, Relation>; part: string; way(listed: boolean): TextWay; holders?: Holders }): { piece: SlidePiece; rect?: Rect; size: number } | null {
    const about = childrenOf(child).find((c) => /^nv\w*Pr$/.test(c.name));
    const names = childOf(about, 'cNvPr');
    const plain = !on(findNode(names, 'decorative')?.attrs.val);
    const alt = plain ? (cleanAlt(names?.attrs.descr) ?? cleanAlt(names?.attrs.title)) : undefined;
    const own = childOf(about, 'nvPr');
    const ph = childOf(own, 'ph');
    const type = ph?.attrs.type ?? (ph ? 'obj' : '');
    if (FURNITURE.has(type)) return null;
    const rect =
      rectOf(childOf(childOf(child, 'spPr') ?? child, 'xfrm')) ?? (ph ? (ph.attrs.idx !== undefined ? from.holders?.byIndex.get(ph.attrs.idx) : undefined) ?? (from.holders && nearest(from.holders, type)) : undefined);
    const inside = (id: string | undefined): Relation | undefined => {
      const r = id ? from.relations.get(id) : undefined;
      return r && !r.outside && this.zip.has(r.target) ? r : undefined;
    };

    if (child.name === 'pic') {
      const film = childOf(own, 'videoFile') ?? childOf(own, 'quickTimeFile');
      const sound = childOf(own, 'audioFile') ?? childOf(own, 'wavAudioFile');
      if (film || sound) {
        const target = inside(findNode(childOf(own, 'extLst'), 'media')?.attrs.embed) ?? inside((film ?? sound)?.attrs.link ?? (film ?? sound)?.attrs.embed);
        const ending = target && /\.(\w{1,5})$/.exec(target.target)?.[1]?.toLowerCase();
        // Some programs call every sound a film.
        const as = film && !(ending && SOUNDS.has(ending)) ? ('film' as const) : ('sound' as const);
        return { piece: { as, ...(target ? { part: target.target, ending } : {}), ...(alt ? { alt } : {}) }, rect, size: 0 };
      }
      const picture = inside(findNode(childOf(child, 'blipFill'), 'blip')?.attrs.embed);
      return picture || alt ? { piece: { as: 'picture', ...(picture ? { part: picture.target } : {}), ...(alt ? { alt } : {}) }, rect, size: 0 } : null;
    }
    if (child.name === 'graphicFrame') {
      const data = childOf(childOf(child, 'graphic'), 'graphicData');
      const tbl = childOf(data, 'tbl');
      if (tbl) {
        // A cell joined to the one before it, or to the one above, keeps its place: every value stays in its own column.
        const joined: Record<string, 'before' | 'above'> = {};
        const rows = childrenOf(tbl, 'tr').map((tr, r) =>
          childrenOf(tr, 'tc').map((tc, c) => {
            const to = on(tc.attrs.hMerge) ? 'before' : on(tc.attrs.vMerge) ? 'above' : null;
            if (to) joined[`${r}:${c}`] = to;
            return to ? '' : writtenIn(childOf(tc, 'txBody'), from.way(false)).lines.map((l) => (l.mark ? `${l.mark} ${l.text}` : l.text)).join('\n');
          })
        );
        return rows.some((r) => r.some(Boolean)) ? { piece: { as: 'table', rows, head: on(childOf(tbl, 'tblPr')?.attrs.firstRow), ...(Object.keys(joined).length ? { joined } : {}) }, rect, size: 0 } : null;
      }
      const chart = inside(childOf(data, 'chart')?.attrs.id);
      if (chart) {
        const drawn = unlessBroken(() => this.tree(chart.target));
        if (!drawn) return alt ? { piece: { as: 'picture', alt }, rect, size: 0 } : null;
        this.drawn += weigh(drawn);
        const piece = chartPiece(drawn);
        return { piece: alt && !piece.title ? { ...piece, title: alt } : piece, rect, size: 0 };
      }
      const list = inside(childOf(data, 'relIds')?.attrs.dm);
      if (list) {
        for (const [id, r] of from.relations) if (r.type === 'diagramDrawing' && inside(id)) this.drawn += this.weightOf(r.target);
        const drawn = unlessBroken(() => this.tree(list.target));
        const lines = drawn ? diagramLines(drawn, from.way(true)) : [];
        return lines.length ? { piece: { as: 'words', lines }, rect, size: 0 } : alt ? { piece: { as: 'picture', alt }, rect, size: 0 } : null;
      }
      // An embedded object is shown as the picture that stands for it.
      const picture = inside(findNode(findNode(data, 'pic') ?? data, 'blip')?.attrs.embed);
      return picture || alt ? { piece: { as: 'picture', ...(picture ? { part: picture.target } : {}), ...(alt ? { alt } : {}) }, rect, size: 0 } : null;
    }
    const written = writtenIn(childOf(child, 'txBody'), from.way(Boolean(ph) && !TITLES.has(type) && type !== 'subTitle'));
    if (written.lines.length) {
      this.language(childOf(child, 'txBody'), written.lines);
      return { piece: { as: 'words', ...(TITLES.has(type) ? { role: 'title' as const } : type === 'subTitle' ? { role: 'subtitle' as const } : {}), lines: written.lines }, rect, size: written.size };
    }
    const fill = inside(findNode(childOf(childOf(child, 'spPr'), 'blipFill'), 'blip')?.attrs.embed);
    return alt || fill ? { piece: { as: 'picture', ...(fill ? { part: fill.target } : {}), ...(alt ? { alt } : {}) }, rect, size: 0 } : null;
  }

  private language(body: XmlNode | undefined, lines: readonly SlideLine[]): void {
    const tag = cleanLanguage(findNode(body, 'rPr')?.attrs.lang);
    if (tag) this.languages.set(tag, (this.languages.get(tag) ?? 0) + lines.reduce((n, l) => n + l.text.length, 0));
  }
  get mainLanguage(): string | undefined {
    return [...this.languages].sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  private notes(relations: Map<string, Relation>, slide: number): SlideLine[] {
    const page = [...relations.values()].find((r) => r.type === 'notesSlide' && !r.outside);
    if (!page || !this.zip.has(page.target)) return [];
    const tree = childOf(childOf(unlessBroken(() => this.tree(page.target)), 'cSld'), 'spTree');
    const lines: SlideLine[] = [];
    for (const sp of tree ? branches(tree) : []) {
      const ph = findNode(childOf(sp, 'nvSpPr'), 'ph');
      // Beside the notes the page holds the slide's picture, a date and a number.
      if (sp.name === 'sp' && (ph?.attrs.type ?? '') === 'body') lines.push(...writtenIn(childOf(sp, 'txBody'), { listed: false, slide, room: this.room }).lines);
    }
    return lines.slice(0, MOST_LINES);
  }
}

const NO_NAME = /^(?:powerpoint[- ](?:presentation|pr[äa]sentation)|presentation\d*|pr[äa]sentation\d*|pptx? presentation|slide \d+|no slide title|untitled presentation|pr[ée]sentation powerpoint|presentaci[óo]n de powerpoint)$/i;

/** The start of the package and the slides in their order. */
export const slidesOf = (zip: Zip, caps: ReadCaps): { main: string; root: XmlNode; parts: { id: string; part: string }[] } => {
  if (zip.names.includes('EncryptedPackage')) throw new ReadRefusal('password');
  const main = [...relationsOf(zip, '', caps).values()].find((r) => r.type === 'officeDocument' && !r.outside)?.target ?? 'ppt/presentation.xml';
  if (!zip.has(main)) throw new ReadRefusal('damaged');
  const root = xmlTree(zip.text(main), { caps });
  if (root.name !== 'presentation') throw new ReadRefusal('damaged');
  const relations = relationsOf(zip, main, caps);
  const parts = childrenOf(childOf(root, 'sldIdLst'), 'sldId').flatMap((node) => {
    const target = relations.get(node.attrs['r:id'] ?? Object.entries(node.attrs).find(([k, v]) => k.endsWith(':id') && v)?.[1] ?? '');
    return target && !target.outside && target.type === 'slide' && zip.has(target.target) ? [{ id: node.attrs.id ?? '', part: target.target }] : [];
  });
  if (parts.length > caps.slides) throw new ReadRefusal('too-large', `There are ${parts.length.toLocaleString('en')} slides in it. Up to ${caps.slides.toLocaleString('en')} can be shown here.`);
  return { main, root, parts };
};

export const readDeck = (zip: Zip, caps: ReadCaps = READ_CAPS, progress?: (done: number) => void): Deck => {
  const { root, parts } = slidesOf(zip, caps);
  if (!parts.length) throw new ReadRefusal('empty');
  const size = childOf(root, 'sldSz');
  const pixels = (raw: string | undefined, otherwise: number): number => {
    const n = number(raw) / EMU;
    return n >= 1 && n <= 20_000 ? Math.round(n * 100) / 100 : otherwise;
  };
  const [width, height] = [pixels(size?.attrs.cx, 960), pixels(size?.attrs.cy, 720)];
  const reader = new Slides(zip, caps);
  const slides: SlideText[] = [];
  let broken = 0;
  for (const [i, { part }] of parts.entries()) {
    try {
      slides.push(reader.read(part, i + 1, width, height, on(root.attrs.rtl)));
    } catch (error) {
      // One slide that cannot be read does not close the others; all of them do.
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
      broken += 1;
      slides.push({ number: i + 1, title: '', pieces: [], notes: [], part, shapes: 0 });
    }
    progress?.((i + 1) / parts.length);
  }
  if (broken === parts.length) throw new ReadRefusal('damaged');

  const at = new Map(parts.map(({ id }, i) => [id, i + 1]));
  const sections = childrenOf(findNode(childOf(root, 'extLst'), 'sectionLst'), 'section').flatMap((s) => {
    const from = childrenOf(childOf(s, 'sldIdLst'), 'sldId').map((n) => at.get(n.attrs.id ?? '')).find((n) => n !== undefined);
    const title = (s.attrs.name ?? '').replace(/\s+/g, ' ').trim();
    return from && title ? [{ title, from }] : [];
  });
  const core = [...relationsOf(zip, '', caps).values()].find((r) => r.type === 'core-properties' && !r.outside)?.target ?? partFrom('', 'docProps/core.xml');
  let about: XmlNode | undefined;
  try {
    about = zip.has(core) ? xmlTree(zip.text(core), { caps }) : undefined;
  } catch {
    // Only its title and author: the slides are there without them.
  }
  const named = cleanTitle(textOf(childOf(about, 'title')));
  const title = (named && !NO_NAME.test(named) ? named : undefined) ?? (slides.find((s) => !s.hidden && s.title)?.title || undefined);
  const author = cleanAuthor(textOf(childOf(about, 'creator')));
  const language = cleanLanguage(textOf(childOf(about, 'language'))) ?? reader.mainLanguage;
  return {
    ...(title ? { title } : {}),
    ...(author && !/^(?:python-pptx|pptxgenjs|steve canny)$/i.test(author) ? { author } : {}),
    ...(language ? { language } : {}),
    width,
    height,
    slides,
    // One name for all of them says nothing.
    sections: sections.length > 1 || (sections.length === 1 && !/^(?:default section|standardabschnitt|untitled section)$/i.test(sections[0].title)) ? sections : []
  };
};
export const readPptx = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, progress?: (done: number) => void): Deck => readDeck(openZip(bytes, caps), caps, progress);

// ── As words ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export const lineSays = (l: SlideLine): string => `${'  '.repeat(l.level)}${l.mark ? `${l.mark === '\u2022' ? '-' : l.mark} ` : ''}${(l.crossed ?? l.text).replace(/\n/g, ' ')}`;
const cell = (text: string): string => text.replace(/(?<!\s)\s*\n\s*/g, ' / ');
/** Whether the cell that reaches down to this place says something. */
const reached = ({ rows, joined }: Extract<SlidePiece, { as: 'table' }>, row: number, column: number): boolean => {
  let r = row;
  while (r > 0 && joined?.[`${r}:${column}`] === 'above') r -= 1;
  return Boolean(rows[r]?.[column]?.trim());
};
/** In the place of the points of a chart that are left out. */
export const morePoints = (n: number): string => `${plural(n, 'more point')}, not shown`;
export const pieceSays = (piece: SlidePiece): string => {
  switch (piece.as) {
    case 'words':
      return piece.lines.map(lineSays).join('\n');
    case 'table':
      return piece.rows
        .map((row, r) => {
          const cells = row.map((words, c) => (piece.joined?.[`${r}:${c}`] === 'above' && reached(piece, r, c) ? '(as above)' : cell(words)));
          let last = cells.length;
          while (last > 1 && !cells[last - 1] && piece.joined?.[`${r}:${last - 1}`] === 'before') last -= 1;
          return cells.slice(0, last).join(' | ');
        })
        .join('\n');
    case 'picture':
      return piece.alt ? `Picture: ${piece.alt}` : '';
    case 'chart': {
      const rows = piece.labels.length
        ? piece.labels.map((label, i) => `${label || i + 1}: ${piece.series.map((s) => (valueSays(s, i) ? `${s.name && piece.series.length > 1 ? `${s.name} ` : ''}${valueSays(s, i)}` : '')).filter(Boolean).join(', ')}`)
        : piece.series.map((s) => `${s.name}: ${s.values.flatMap((_, i) => [...(piece.more && i === s.values.length - 1 ? [morePoints(piece.more)] : []), ...(valueSays(s, i) ? [valueSays(s, i)] : [])]).join(', ')}`);
      if (piece.more && piece.labels.length) rows.splice(-1, 0, morePoints(piece.more));
      const of = piece.series.length === 1 && piece.series[0].name && piece.series[0].name !== piece.title ? ` (${piece.series[0].name})` : '';
      return `Chart${piece.title ? `: ${piece.title}` : ''}${of}${rows.length ? `\n${rows.join('\n')}` : ''}`;
    }
    default:
      return piece.alt ? `${piece.as === 'film' ? 'Film' : 'Sound'}: ${piece.alt}` : '';
  }
};
/** All the words of a slide, its notes last. Empty for a slide that has none. */
export const slideSays = (slide: SlideText): string => {
  const words = slide.pieces.map(pieceSays).filter(Boolean).join('\n\n');
  const notes = slide.notes.map(lineSays).join('\n');
  return [words, notes ? `Speaker notes:\n${notes}` : ''].filter(Boolean).join('\n\n');
};
export const slideLabel = (slide: Pick<SlideText, 'number' | 'hidden'>): string => `Slide ${slide.number}${slide.hidden ? ' (hidden)' : ''}`;

export const deckOutline = (deck: Deck): ReadText['outline'] => {
  const starts = new Map(deck.sections.map((s) => [s.from, s.title]));
  const depth = deck.sections.length ? 1 : 0;
  return deck.slides.flatMap((s) => {
    const section = starts.get(s.number);
    const own = { title: s.title || `Slide ${s.number}`, at: `s:${s.number}`, depth };
    return section ? [{ title: section, at: own.at, depth: 0 }, own] : [own];
  });
};

export const deckText = (deck: Deck, caps: ReadCaps = READ_CAPS): ReadText => {
  const sections: ReadSection[] = [];
  let left = caps.textCharacters;
  let wordless = 0;
  for (const slide of deck.slides) {
    const text = slideSays(slide);
    if (!text) {
      if (slide.pieces.length) wordless += 1;
      continue;
    }
    if (left <= 0) break;
    sections.push({ index: slide.number - 1, label: slideLabel(slide), at: `s:${slide.number}`, text: text.slice(0, left) });
    left -= text.length;
  }
  const titled = deck.slides.some((s) => s.title);
  return {
    sections,
    total: deck.slides.length,
    outline: titled || deck.sections.length ? deckOutline(deck) : [],
    ...(deck.title ? { title: deck.title } : {}),
    ...(deck.author ? { author: deck.author } : {}),
    ...(deck.language ? { language: deck.language } : {}),
    pageCount: deck.slides.length,
    wordless
  };
};
export const pptxText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): ReadText => deckText(readPptx(bytes, caps), caps);
