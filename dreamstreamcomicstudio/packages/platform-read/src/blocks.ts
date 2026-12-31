// What the parsers of flowing text share: runs of words, links that may be kept, pictures a browser draws safely, the
// words of a block, and a file as stretches of words for the assistant, for find and for the library.
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal, type Block, type Chapter, type OutlineNode, type Pages, type ReadSection, type ReadText, type TableRow, type TextRun } from './contract.js';
import { shiftedText } from './raised.js';

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const LOOKS = ['bold', 'italic', 'underline', 'strike', 'code', 'shift', 'mark', 'color', 'link', 'to', 'note', 'over'] as const;
export type RunLook = Omit<TextRun, 'text'>;

const sameLook = (a: RunLook, b: RunLook): boolean => LOOKS.every((k) => a[k] === b[k]);

/** Words added one after another; neighbours that look the same become one run. */
export const addRun = (runs: TextRun[], text: string, look: RunLook = {}): void => {
  if (!text) return;
  const last = runs[runs.length - 1];
  if (last && !last.note && !look.note && !last.over && !look.over && sameLook(last, look)) {
    last.text += text;
    return;
  }
  const run: TextRun = { text };
  for (const k of LOOKS) if (look[k] !== undefined) (run as unknown as Record<string, unknown>)[k] = look[k];
  runs.push(run);
};

/** The words of runs. The number of a note is a sign, not a word. */
export const runsText = (runs: readonly TextRun[]): string => {
  let text = '';
  for (const run of runs) if (!run.note) text += wordsOf(run);
  return text;
};
/** Whether there is a word in them. The first one says so: this is asked for every link of a long paragraph. */
export const hasWords = (runs: readonly TextRun[] = []): boolean => runs.some((run) => !run.note && wordsOf(run).trim() !== '');
/** A raised figure is a sign of its own (raised.ts): 10²³ is not 1023. */
const wordsOf = (run: TextRun): string => (run.shift ? shiftedText(run.text, run.shift) : run.text);
/** The same for somebody who does not see how the words look: a note is named where it stands, and what is crossed out
 *  stands between ~~ and ~~. `from`, `to`: as in `ownText`. */
const runsSay = (runs: readonly TextRun[], from = 0, to = Infinity): string => {
  let text = '';
  let at = 0;
  let crossed = false;
  const cross = (on: boolean): void => {
    const end = on ? text.length : text.trimEnd().length;
    if (on !== crossed) text = `${text.slice(0, end)}~~${text.slice(end)}`;
    crossed = on;
  };
  for (const run of runs) {
    if (run.note) {
      if ((at > from || (at === 0 && from === 0)) && at <= to && run.text.trim()) text += `${!text || /\s$/.test(text) ? '' : ' '}[note ${run.text.trim()}]`;
      continue;
    }
    const words = wordsOf(run);
    const taken = words.slice(Math.max(0, from - at), Math.max(0, to - at));
    if (taken.trim()) cross(Boolean(run.strike));
    text += taken;
    at += words.length;
  }
  cross(false);
  return text;
};

/** The words a block itself holds: what an offset in `b:<block>:<offset>` counts. A table's words are in its cells. */
export const ownText = (block: Block): string => {
  switch (block.as) {
    case 'heading':
    case 'text':
    case 'item':
    case 'quote':
      return runsText(block.runs);
    case 'code':
    case 'formula':
      return block.text;
    case 'picture':
    case 'table':
      return block.caption ? runsText(block.caption) : '';
    default:
      return '';
  }
};

/** The block and every block inside it, in reading order. */
export const eachBlock = (blocks: readonly Block[], on: (block: Block) => void): void => {
  for (const block of blocks) {
    on(block);
    if (block.as === 'table') for (const row of block.rows) for (const cell of row.cells) eachBlock(cell.blocks, on);
  }
};

/** Set in a typewriter face from end to end: a line of code, where the spaces in front say something. */
const allCode = (runs: readonly TextRun[]): boolean => runs.some((r) => r.code) && runs.every((r) => r.code || !r.text.trim());

const NO_SIGN = /[\s\u200b\ufeff]/;
/** A line of a contents list without its page number: there are no pages here, so it would be wrong. */
export const withoutPage = (line: string): string => {
  const from = Math.max(0, line.length - 200);
  return line.slice(0, from) + line.slice(from).replace(/\t+\s*[\divxlc-]*\s*$/i, '');
};

/** No spaces at either end; a run that was only space is gone. */
export const trimRuns = (runs: TextRun[]): TextRun[] => {
  const front = allCode(runs) ? /^(?:[\u200b\ufeff]|[^\S\n]*\n)+/ : /^[\s\u200b\ufeff]+/;
  while (runs.length) {
    const first = runs[0];
    first.text = first.text.replace(front, '');
    if (first.text || first.note) break;
    runs.shift();
  }
  while (runs.length) {
    const last = runs[runs.length - 1];
    let end = last.text.length;
    while (end && NO_SIGN.test(last.text[end - 1])) end -= 1;
    last.text = last.text.slice(0, end);
    if (last.text || last.note) break;
    runs.pop();
  }
  return runs;
};

/**
 * Lines of code one after another are one piece of code. A whole document in a typewriter face is only the look of the
 * document. `moved`: which block a line that lost its own went into.
 */
export const joinCode = (blocks: readonly Block[], moved?: Map<string, string>): Block[] => {
  const isLine = (b: Block): b is Extract<Block, { as: 'text' }> => b.as === 'text' && allCode(b.runs) && !b.runs.some((r) => r.link || r.note);
  let code = 0;
  let all = 0;
  for (const b of blocks) {
    const n = ownText(b).length;
    all += n;
    if (isLine(b)) code += n;
  }
  const plain = code * 2 > all;
  const out: Block[] = [];
  let last: Extract<Block, { as: 'code' }> | null = null;
  for (const b of blocks) {
    if (plain && 'runs' in b) {
      for (const run of b.runs) delete run.code;
      out.push(b);
    } else if (!isLine(b)) {
      out.push(b);
      last = null;
    } else if (last) {
      last.text += `\n${ownText(b).replace(/\u00a0/g, ' ')}`;
      moved?.set(b.id, last.id);
    } else out.push((last = { id: b.id, as: 'code', text: ownText(b).replace(/\u00a0/g, ' ') }));
  }
  return out;
};

/** What a picture shows, in the writer's words. A file's name, a path or "Picture 3" says nothing and is left out. */
export const cleanAlt = (raw: string | undefined): string | undefined => {
  const alt = raw?.replace(/(?<!\s)\s*(?:Description automatically generated.*|AI-generated content may be incorrect\.?)$/is, '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!alt || /^(?:[a-z]:\\|\/|https?:)|\.(?:png|jpe?g|gif|emf|wmf|bmp|tiff?|svg|webp)$/i.test(alt)) return undefined;
  return /^(?:shape|picture|image|graphic|graphics|object|frame|img|untitled|grafik|bild|image\d*|imagen|immagine|рисунок|圖片|图片|図)?[\s_-]*\d*$/i.test(alt) ? undefined : alt;
};

/** A caption under its picture. False when nothing above waits for one. */
export const putCaption = (out: readonly Block[], runs: TextRun[]): string | null => {
  const last = out[out.length - 1];
  if (last?.as !== 'picture' || last.caption) return null;
  last.caption = evenly(runs);
  return last.id;
};
/** A look that every word of a line has says nothing about any of them: a caption that is bold from end to end. */
export const evenly = (runs: TextRun[]): TextRun[] => {
  for (const look of ['bold', 'italic', 'color'] as const) if (runs.every((r) => r[look] || r.note || !r.text.trim())) for (const run of runs) delete run[look];
  return runs;
};
/** Captions that stand under their table. One that stood over the next table has been taken by it already. */
export const captionsBelow = (blocks: readonly Block[], captions: ReadonlySet<string>, moved?: Map<string, string>): Block[] => {
  const out: Block[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.as === 'text' && captions.has(b.id) && last?.as === 'table' && !last.caption) {
      out[out.length - 1] = { ...last, caption: evenly(b.runs) };
      moved?.set(b.id, last.id);
    } else out.push(b);
  }
  return out;
};

/** A heading's words as programs make a link's name of them: "The plan" is "the-plan". */
export const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-');

/** An item's sign. A box to tick that was typed as its first letter is the sign, not a word. */
export const tick = (mark: string | undefined, runs: TextRun[]): { mark?: string } => {
  if (mark) return { mark };
  const box = /^\s*([\u2610\u2611\u2612])\s+/.exec(runs[0]?.text ?? '');
  if (!box || runsText(runs).trim().length < 2) return {};
  runs[0].text = runs[0].text.slice(box[0].length);
  if (!runs[0].text) runs.shift();
  return { mark: box[1] };
};

/** What a heading's style says about all of its letters is the look of the document, not something the writer stressed. */
export const plainHeading = (runs: TextRun[]): void => {
  for (const look of ['bold', 'italic', 'underline', 'color'] as const) if (look !== 'italic' || runs.every((r) => r.italic || r.note || !r.text.trim())) for (const run of runs) delete run[look];
};

/** How a short line of its own is set: the size its letters have, whether all of them are bold, and how many there are. */
export interface LineLook {
  size: number;
  bold: boolean;
  letters: number;
}
/** A line that may be a heading made by hand. */
export const mayHead = (text: string): boolean => text.length <= 100 && /\p{L}/u.test(text) && !/[.,;:!?]$/.test(text) && !text.includes('\n');

type Level = 1 | 2 | 3 | 4 | 5 | 6;
/**
 * Many people make headings by hand: a short line in bold or in larger letters. In a file without a single real heading
 * those lines are its headings, as long as there are few of them. In a file that has some, a first line in letters clearly
 * larger than the rest is still its title. `looks` holds the lines that may be one, `sizes` how many letters have a size.
 */
export const headingsByHand = (blocks: Block[], looks: ReadonlyMap<string, LineLook>, sizes: ReadonlyMap<number, number>, known: boolean): { blocks: Block[]; headings: { title: string; level: number; block: string }[]; title?: string } => {
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const levels = new Map<string, Level>();
  let title: string | undefined;
  if (!known) {
    const texts = blocks.filter((b) => b.as === 'text' || b.as === 'item');
    const found = blocks.flatMap((b, i) => {
      const g = looks.get(b.id);
      if (!g?.letters || b.as !== 'text' || !blocks[i + 1]) return [];
      const larger = body > 0 && g.size >= body * 1.15;
      return larger || g.bold ? [{ id: b.id, size: larger ? Math.round(g.size * 2) / 2 : body }] : [];
    });
    if (found.length > 1 && found.length <= Math.max(3, texts.length * 0.3)) {
      const steps = [...new Set(found.map((f) => f.size))].sort((a, b) => b - a);
      for (const f of found) levels.set(f.id, Math.min(6, steps.indexOf(f.size) + 1) as Level);
    }
  }
  if (!levels.size) {
    const first = blocks.find((b) => b.as !== 'page' && b.as !== 'picture' && b.as !== 'rule');
    const g = first?.as === 'text' ? looks.get(first.id) : undefined;
    if (first && g?.letters && body > 0 && g.size >= body * 1.3 && blocks.length > 1) {
      levels.set(first.id, 1);
      title = ownText(first).trim();
    }
  }
  const headings: { title: string; level: number; block: string }[] = [];
  const out = blocks.map((b): Block => {
    const level = levels.get(b.id);
    if (!level || b.as !== 'text') return b;
    const { indent: _indent, ...rest } = b;
    const runs = b.runs.map(({ bold: _bold, color: _color, underline: _underline, ...run }) => run);
    if (title === undefined) headings.push({ title: runsText(runs), level, block: b.id });
    return { ...rest, as: 'heading', level, runs };
  });
  return { blocks: out, headings, ...(title ? { title } : {}) };
};

/** A line typed as an item by hand: a bullet or a number, a tab, the words. Its sign, or null. */
export const typedItem = (text: string): { mark: string; length: number; ordered: boolean } | null => {
  const m = /^\s*(?:([\u2022\u00b7\u25aa\u25cf\u25e6\u2013\u2014*o-])|(\(?(?:\d{1,3}|[a-z]|[ivxl]{1,6})(?:\)|\.\d{0,3})+))\t\s*/i.exec(text);
  return m ? { mark: m[1] ?? m[2], length: m[0].length, ordered: Boolean(m[2]) } : null;
};

const LATIN_WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'\u2019-]*/gu;
/** Written without spaces between words. */
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;
/** Words to read, in the measure of a language with spaces: two letters of Chinese or Japanese take as long as a word. */
export const wordCount = (text: string): number => {
  const unspaced = text.match(UNSPACED)?.length ?? 0;
  const rest = unspaced ? text.replace(UNSPACED, ' ') : text;
  return (rest.match(LATIN_WORD)?.length ?? 0) + Math.round(unspaced / 2);
};

const RTL_LETTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/g;
const LETTERS = /\p{L}/gu;
/** Which way most of the letters run; undefined when there are none. */
export const directionOf = (text: string): 'ltr' | 'rtl' | undefined => {
  const all = text.match(LETTERS)?.length ?? 0;
  if (!all) return undefined;
  return (text.match(RTL_LETTERS)?.length ?? 0) * 2 > all ? 'rtl' : 'ltr';
};

/** A language tag as a browser takes it ("pt-BR"), or undefined for one that says nothing. */
export const cleanLanguage = (raw: string | undefined): string | undefined => {
  const tag = raw?.trim().replace(/_/g, '-');
  return tag && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(tag) && !/^(?:und|zxx|mul)\b/i.test(tag) ? tag : undefined;
};

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

// ── Links ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** https, http or mailto, written out in full; undefined for anything else. The words around it stay either way. */
export const cleanLink = (raw: string | undefined): string | undefined => {
  // eslint-disable-next-line no-control-regex
  let link = raw?.replace(/[\u0000-\u001f\u007f]+/g, '').trim().replace(/ /g, '%20');
  if (!link || link.length > 4000) return undefined;
  if (/^www\.[^/]+\.[a-z]{2,}/i.test(link)) link = `https://${link}`;
  if (!/^(?:https?:\/\/|mailto:)/i.test(link)) return undefined;
  try {
    const { protocol, href } = new URL(link);
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:' ? href : undefined;
  } catch {
    return undefined;
  }
};

// ── Colours ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const NAMED: Record<string, string> = {
  black: '000000', silver: 'c0c0c0', gray: '808080', grey: '808080', white: 'ffffff', maroon: '800000', red: 'ff0000', purple: '800080', fuchsia: 'ff00ff', magenta: 'ff00ff',
  green: '008000', lime: '00ff00', olive: '808000', yellow: 'ffff00', navy: '000080', blue: '0000ff', teal: '008080', aqua: '00ffff', cyan: '00ffff', orange: 'ffa500',
  brown: 'a52a2a', pink: 'ffc0cb', gold: 'ffd700', crimson: 'dc143c', darkred: '8b0000', darkblue: '00008b', darkgreen: '006400', lightgray: 'd3d3d3', lightgrey: 'd3d3d3',
  darkgray: 'a9a9a9', darkgrey: 'a9a9a9', lightblue: 'add8e6', lightgreen: '90ee90', lightyellow: 'ffffe0', dimgray: '696969', whitesmoke: 'f5f5f5', steelblue: '4682b4', tomato: 'ff6347'
};
/** `ff0000`, `#f00`, `rgb(255, 0, 0)` or a name, as #rrggbb. */
export const cleanColor = (raw: string | undefined): string | undefined => {
  const c = raw?.trim().toLowerCase();
  if (!c || c === 'auto' || c === 'transparent' || c === 'inherit' || c === 'none') return undefined;
  const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(c)?.[1] ?? (Object.hasOwn(NAMED, c) ? NAMED[c] : undefined);
  if (hex) return `#${hex.length === 3 ? [...hex].map((d) => d + d).join('') : hex}`;
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(c);
  if (!rgb || (rgb[4] !== undefined && parseFloat(rgb[4]) === 0)) return undefined;
  return `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
};
/** How light it is, 0 to 1. */
const lightness = (color: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** A letter colour worth keeping: not the plain black, white or grey of ordinary words. */
export const inkColor = (raw: string | undefined): string | undefined => {
  const color = cleanColor(raw);
  if (!color) return undefined;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) < 24 || lightness(color) > 0.95 ? undefined : color;
};
/** A colour behind words or a cell worth keeping: not white paper. */
export const paperColor = (raw: string | undefined): string | undefined => {
  const color = cleanColor(raw);
  return color && lightness(color) < 0.985 ? color : undefined;
};

/** Fonts whose letters are all one width: words set in them are code. */
export const isCodeFont = (name: string | undefined): boolean => Boolean(name && /courier|consolas|menlo|monaco|monospace|\bmono\b|lucida console|cascadia|inconsolata|andale|\bcode\b/i.test(name));

// ── Pictures ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PictureLook {
  mime: string;
  width?: number;
  height?: number;
}

const ascii = (b: Uint8Array, from: number, to: number): string => {
  let s = '';
  for (let i = from; i < Math.min(to, b.length); i += 1) s += String.fromCharCode(b[i]);
  return s;
};

/** What a picture is, by its bytes, and its size in pixels. Null for one a browser cannot draw (a Windows metafile, TIFF). */
export const pictureLook = (b: Uint8Array): PictureLook | null => {
  const u16 = (at: number): number => (b[at] << 8) | b[at + 1];
  const u16le = (at: number): number => b[at] | (b[at + 1] << 8);
  const u32 = (at: number): number => u16(at) * 65536 + u16(at + 2);
  const u32le = (at: number): number => u16le(at) + u16le(at + 2) * 65536;
  const sized = (mime: string, width: number, height: number): PictureLook => (width > 0 && height > 0 ? { mime, width, height } : { mime });
  if (b.length < 12) return null;
  if (u32(0) === 0x89504e47) return sized('image/png', u32(16), u32(20));
  if (ascii(b, 0, 4) === 'GIF8') return sized('image/gif', u16le(6), u16le(8));
  if (b[0] === 0xff && b[1] === 0xd8) {
    let turned = false;
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) {
        at += 1;
        continue;
      }
      const kind = b[at + 1];
      if (kind === 0xff || kind === 0x01 || (kind >= 0xd0 && kind <= 0xd8)) {
        at += kind === 0xff ? 1 : 2;
        continue;
      }
      if (kind === 0xda || kind === 0xd9) break;
      if (kind === 0xe1 && ascii(b, at + 4, at + 8) === 'Exif') turned = exifTurned(b, at + 10);
      if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) {
        const [height, width] = [u16(at + 5), u16(at + 7)];
        return turned ? sized('image/jpeg', height, width) : sized('image/jpeg', width, height);
      }
      at += 2 + u16(at + 2);
    }
    return { mime: 'image/jpeg' };
  }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') {
    const form = ascii(b, 12, 16);
    if (form === 'VP8X') return sized('image/webp', 1 + b[24] + (b[25] << 8) + (b[26] << 16), 1 + b[27] + (b[28] << 8) + (b[29] << 16));
    if (form === 'VP8L') return sized('image/webp', 1 + (((b[22] & 0x3f) << 8) | b[21]), 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | (b[22] >> 6)));
    return sized('image/webp', u16le(26) & 0x3fff, u16le(28) & 0x3fff);
  }
  if (ascii(b, 4, 8) === 'ftyp' && /^(?:avif|avis)/.test(ascii(b, 8, 24))) return { mime: 'image/avif' };
  if (ascii(b, 0, 2) === 'BM' && b.length > 26) return sized('image/bmp', u32le(18), Math.abs(u32le(22) | 0));
  return null;
};
/** A photo stored on its side: its width and height change places when it is drawn. */
const exifTurned = (b: Uint8Array, at: number): boolean => {
  const little = ascii(b, at, at + 2) === 'II';
  const n = (from: number, bytes: number): number => {
    let v = 0;
    for (let i = 0; i < bytes; i += 1) v = v * 256 + (b[from + (little ? bytes - 1 - i : i)] ?? 0);
    return v;
  };
  const list = at + n(at + 4, 4);
  const count = Math.min(200, n(list, 2));
  for (let i = 0; i < count; i += 1) if (n(list + 2 + i * 12, 2) === 0x112) return n(list + 10 + i * 12, 2) >= 5;
  return false;
};

/** The pictures of one file, each once, counted and measured against the caps. */
export class PictureShelf {
  readonly pictures: Pages['pictures'] = {};
  private readonly looks = new Map<string, PictureLook | null>();
  private count = 0;

  constructor(private readonly caps: ReadCaps = READ_CAPS) {}

  /** Its look once it is on the shelf; null when it cannot be drawn. `bytes` is asked only the first time. */
  add(key: string, bytes: () => Uint8Array): PictureLook | null {
    const known = this.looks.get(key);
    if (known !== undefined) return known;
    let look: PictureLook | null = null;
    if (this.count < this.caps.pictures) {
      try {
        const got = bytes();
        const found = got.length > this.caps.pictureBytes ? null : pictureLook(got);
        if (found && (found.width ?? 0) * (found.height ?? 0) <= this.caps.picturePixels) {
          look = found;
          // Its own buffer, so it can be handed over from the worker instead of copied.
          this.pictures[key] = { bytes: got.byteLength === got.buffer.byteLength ? got : got.slice(), mime: found.mime };
          this.count += 1;
        }
      } catch (error) {
        // One picture that cannot be taken out does not close the file; a trap does.
        if (error instanceof ReadRefusal && error.code === 'unsafe') throw error;
      }
    }
    this.looks.set(key, look);
    return look;
  }

  /** An already drawn-up picture (a vector rebuilt from its shapes). */
  put(key: string, bytes: Uint8Array, look: PictureLook): PictureLook {
    if (!this.looks.has(key)) {
      this.pictures[key] = { bytes, mime: look.mime };
      this.count += 1;
      this.looks.set(key, look);
    }
    return look;
  }

  has(key: string): boolean {
    return this.looks.has(key);
  }
}

/** Counts blocks and cells as they are made: past the caps the file is too large, whatever is still to come. */
export class Budget {
  private blocks = 0;
  private cells = 0;
  constructor(private readonly caps: ReadCaps = READ_CAPS) {}
  block(): void {
    if ((this.blocks += 1) > this.caps.blocks) throw new ReadRefusal('too-large');
  }
  cell(): void {
    if ((this.cells += 1) > this.caps.tableCells) throw new ReadRefusal('too-large');
  }
  /** One paragraph's words, cut where nobody reads on. */
  words(text: string): string {
    return text.length > this.caps.textRun ? text.slice(0, this.caps.textRun) : text;
  }
}

// ── A list of contents ───────────────────────────────────────────────────────────────────────────────────────────────

/** Headings as contents: the highest level used is the top, and no step down is larger than one. */
export const outlineOf = (headings: readonly { title: string; level: number; block: string }[]): OutlineNode[] => {
  const open: number[] = [];
  return headings.flatMap(({ title, level, block }) => {
    const clean = title.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    while (open.length && open[open.length - 1] >= level) open.pop();
    const node = { title: clean.length > 300 ? `${clean.slice(0, 299)}\u2026` : clean, depth: open.length, block };
    open.push(level);
    return [node];
  });
};

/** What each heading is called: one that stands there more than once with what it stands under, "Summary (Costs)". */
export const namesApart = (outline: readonly { title: string; depth: number }[]): string[] => {
  const key = (title: string): string => title.replace(/\s+/g, ' ').trim().toLowerCase();
  const times = new Map<string, number>();
  for (const { title } of outline) times.set(key(title), (times.get(key(title)) ?? 0) + 1);
  const above: { title: string; depth: number }[] = [];
  return outline.map((node) => {
    while (above.length && above[above.length - 1].depth >= node.depth) above.pop();
    const under = above[above.length - 1]?.title;
    above.push(node);
    return under && (times.get(key(node.title)) ?? 0) > 1 ? `${node.title} (${under.length > 60 ? `${under.slice(0, 59)}\u2026` : under})` : node.title;
  });
};

// ── A file as words ──────────────────────────────────────────────────────────────────────────────────────────────────

/** About a printed page: where a stretch without headings is parted. */
const SECTION = 3200;

const listMark = (block: Extract<Block, { as: 'item' }>): string => `${'  '.repeat(Math.min(8, block.depth))}${block.mark ?? '-'} `;

/**
 * Rows with bars between the cells, every value under its own heading: a cell joined over several columns leaves the
 * others empty, and what a cell from above reaches down to says so.
 */
const rowsSay = (rows: readonly TableRow[]): string[] => {
  /** For each column, how many more rows the cell above covers, and what to say there. */
  const above: { rows: number; says: string }[] = [];
  return rows.map((row) => {
    const out: string[] = [];
    /** Up to the last cell of its own: nothing is said of empty places behind it. */
    let last = 0;
    const covered = (): void => {
      for (let cover = above[out.length]; cover?.rows > 0; cover = above[out.length]) {
        cover.rows -= 1;
        out.push(cover.says);
        if (cover.says) last = out.length;
      }
    };
    for (const cell of row.cells) {
      covered();
      const words = cell.blocks.map(blockSays).filter(Boolean).join(' ').replace(/(?<!\s)\s*\n\s*/g, ' ').trim();
      const down = (cell.down ?? 1) - 1;
      for (let i = 0; i < (cell.across ?? 1); i += 1) {
        above[out.length] = { rows: down, says: words && !i ? '(as above)' : '' };
        out.push(i ? '' : words);
        if (!i) last = out.length;
      }
    }
    covered();
    return out.slice(0, last).join(' | ');
  });
};

/** One block as plain words, a table as rows with bars. */
export const blockSays = (block: Block): string => {
  switch (block.as) {
    case 'heading':
    case 'text':
    case 'quote':
      return runsSay(block.runs);
    case 'item':
      return listMark(block) + runsSay(block.runs);
    case 'picture': {
      const words = [block.alt, runsSay(block.caption ?? [])].filter(Boolean).join(': ');
      return words ? `[Picture: ${words}]` : '';
    }
    case 'table':
      return [runsSay(block.caption ?? []), ...rowsSay(block.rows)].filter(Boolean).join('\n');
    case 'missing':
      return `[${block.what}]`;
    default:
      return ownText(block);
  }
};

/**
 * The words of a document or a book, parted at its headings and then about every page, each part with the place it starts
 * at. `chapters`: every chapter starts a part of its own and gives it its name (a book).
 */
export const pagesText = (pages: Pages, caps: ReadCaps = READ_CAPS): ReadText => {
  const titles = new Map<string, OutlineNode>();
  const names = namesApart(pages.outline);
  pages.outline.forEach((node, i) => {
    if (!titles.has(node.block)) titles.set(node.block, { ...node, title: names[i] });
  });
  const sections: ReadSection[] = [];
  let left = caps.textCharacters;
  let title = '';
  let piece = 0;
  let at = '';
  let parts: string[] = [];
  let size = 0;
  let body = false;
  const notes: string[] = [];
  const close = (): void => {
    const text = [...parts, ...notes].join('\n\n').trim();
    parts = [];
    notes.length = 0;
    size = 0;
    body = false;
    if (!text || left <= 0) return;
    piece += 1;
    const kept = text.length > left ? text.slice(0, left) : text;
    left -= kept.length;
    sections.push({ index: sections.length, label: title ? (piece > 1 ? `${title}, part ${piece}` : title) : `Part ${sections.length + 1}`, at, text: kept });
  };
  const name = (next: string): void => {
    title = next.length > 120 ? `${next.slice(0, 119)}\u2026` : next;
    piece = 0;
  };
  const add = (text: string, place: string): void => {
    if (!text) return;
    if (!parts.length) at = place;
    parts.push(text);
    size += text.length;
  };
  const noted = new Set<string>();
  const collectNotes = (block: Block): void =>
    eachBlock([block], (b) => {
      if (!('runs' in b)) return;
      for (const run of b.runs) {
        const note = run.note && !noted.has(run.note) ? pages.notes[run.note] : undefined;
        if (!note) continue;
        noted.add(run.note as string);
        const words = note.map(blockSays).filter(Boolean).join(' ');
        if (words) notes.push(`Note ${run.text.trim()}: ${words}`);
      }
    });
  for (const chapter of pages.chapters) {
    if (pages.chapters.length > 1) {
      close();
      if (chapter.title) name(chapter.title);
    }
    for (const block of chapter.blocks) {
      const heading = titles.get(block.id);
      if (heading && (heading.depth < 3 || size > SECTION / 2)) {
        if (body) close();
        if (!parts.length) name(heading.title);
      } else if (size > SECTION && block.as !== 'page') close();
      const words = blockSays(block);
      if (words.length > 2 * SECTION && 'runs' in block) {
        // One paragraph longer than two pages: parted inside, at a space.
        const text = ownText(block);
        for (let from = 0; from < text.length; ) {
          let to = Math.min(text.length, from + SECTION);
          const space = to < text.length ? text.lastIndexOf(' ', to) : -1;
          if (space > from) to = space + 1;
          add(runsSay(block.runs, from, to), from ? `b:${block.id}:${from}` : `b:${block.id}`);
          close();
          from = to;
        }
        continue;
      }
      add(words, `b:${block.id}`);
      if (words && block.as !== 'heading') body = true;
      collectNotes(block);
    }
  }
  close();
  return {
    sections,
    total: sections.length,
    outline: pages.outline.map((o) => ({ title: o.title, at: `b:${o.block}`, depth: o.depth })),
    ...(pages.title ? { title: pages.title } : {}),
    ...(pages.author ? { author: pages.author } : {}),
    ...(pages.language ? { language: pages.language } : {}),
    ...(pages.left.length ? { left: pages.left } : {})
  };
};

/** Nothing to read and nothing to look at: the file is empty, and says so. */
export const orEmpty = (pages: Pages): Pages => {
  let something = false;
  const look = (chapters: readonly Chapter[]): void => {
    for (const chapter of chapters) eachBlock(chapter.blocks, (b) => (something ||= b.as === 'picture' || b.as === 'missing' || b.as === 'table' || ownText(b).trim() !== ''));
  };
  look(pages.chapters);
  if (!something) throw new ReadRefusal('empty');
  return pages;
};
