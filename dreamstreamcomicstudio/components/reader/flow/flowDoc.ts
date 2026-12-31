// An open document or book as the reader draws it: its blocks in one line from first to last, cut into small stretches of
// which only those near the view are on the page. What is not drawn is still here in words, so contents, find, marks and
// places work for all of it. No React and no DOM.
import { eachBlock, ownText, pictureLook, runsText } from '../../../packages/platform-read/src/blocks';
import type { Block, Pages, TextRun } from '../../../packages/platform-read/src/contract';
import type { FindHit, OutlineItem, ReaderPassage, ReaderPlace } from '../../../services/reader/types';
import { compareIds } from '../../../services/reader/place';
import { fold, places, squeeze, unfold, type Folded } from './flowWords';
import type { TableBlock } from './tableShape';

/** One thing in the line from first to last: a block, a part of a very long table, or a note at the end. */
export type Unit = { chapter: number } & (
  | { as: 'block'; block: Block }
  | { as: 'rows'; block: TableBlock; from: number; to: number }
  | { as: 'notes' }
  | { as: 'note'; id: string; sign: string; blocks: readonly Block[]; back?: { block: string; offset: number } }
);

/** A block with words of its own. An offset in a place counts these letters. */
export interface Leaf {
  id: string;
  text: string;
  index: number;
  unit: number;
  chapter: number;
  /** How far into the file it stands, in letters: two for the gap after a block, and a picture counts as some lines. */
  at: number;
}

/** A place, found: its block, which unit that is in, and the letter. */
export interface Spot {
  block: string;
  unit: number;
  offset: number;
}

export interface Chunk {
  index: number;
  chapter: number;
  /** Units, the last one not included. */
  from: number;
  to: number;
  letters: number;
}

/** Where a highlight or a hit stands: a stretch of one block. */
export interface Stretch {
  leaf: Leaf;
  from: number;
  to: number;
}

/** From one heading of the level that counts as a chapter to the next. */
export interface Span {
  title: string;
  /** Letters of the file. */
  from: number;
  to: number;
}

export interface Drawing {
  url: string;
  width?: number;
  height?: number;
  /** It can be seen through: on a dark page it gets paper under it. */
  clear: boolean;
}

const CHUNK_LETTERS = 2600;
const CHUNK_UNITS = 26;
/** Rows of a table drawn as one. */
const ROWS = 40;
const LONG_TABLE = 80;
const AROUND = 60;
const GAP = 2;
/** A picture takes about as long as this many letters: a book of nothing but pictures still has a halfway. */
const PICTURE = 300;

/** 200 a minute for reading on a screen, in letters, so scripts without spaces count too. */
const LETTERS_A_MINUTE = 1150;
const DENSE_A_MINUTE = 420;
const DENSE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** "Part one", "Book II", "Zweiter Teil", "III": what holds chapters, and is not one. */
const PART = /^(?:part|book|volume|vol\.|teil|buch|band|partie|livre|tome|parte|libro|deel|\u0447\u0430\u0441\u0442\u044c|\u043a\u043d\u0438\u0433\u0430)\b|\b(?:teil|buch)$|^[ivx]+\.?$|^\u7b2c.{1,4}[\u90e8\u7de8\u7f16]/iu;

/** Where a long table may be parted: between two rows that no cell reaches across. */
const partsOf = (table: TableBlock): [from: number, to: number][] => {
  const { rows } = table;
  if (rows.length <= LONG_TABLE) return [];
  const parts: [number, number][] = [];
  let from = 0;
  let reach = 0;
  rows.forEach((row, i) => {
    if (i - from >= ROWS && reach <= i) {
      parts.push([from, i]);
      from = i;
    }
    for (const cell of row.cells) if (cell.down) reach = Math.max(reach, i + cell.down);
  });
  parts.push([from, rows.length]);
  return parts;
};

const lettersIn = (block: Block): number => {
  let n = 0;
  eachBlock([block], (b) => (n += ownText(b).length + GAP));
  return n;
};

export class FlowDoc {
  readonly units: Unit[] = [];
  readonly leaves: Leaf[] = [];
  readonly chunks: Chunk[] = [];
  readonly outline: OutlineItem[];
  /** Letters of the whole file. */
  readonly letters: number;
  readonly direction: 'ltr' | 'rtl';
  /** Paragraphs run on with a small step in, as in a novel; else they stand apart. */
  readonly novel: boolean;
  /** Chapters as a reader counts them. Empty when the file has no contents. */
  readonly spans: Span[] = [];
  readonly left: readonly string[];
  /** The places a link or the contents can go to: any block, inside a table too. */
  private readonly unitOf = new Map<string, number>();
  private readonly leafOf = new Map<string, Leaf>();
  private readonly headings: { at: number; title: string }[] = [];
  private readonly atOf = new Map<string, number>();
  private counted = 0;
  private readonly drawings = new Map<string, Drawing | null>();
  private folded: { keepCase: boolean; words: (Folded | undefined)[] } | null = null;
  private readonly minute: number;

  constructor(
    readonly pages: Pages,
    readonly kind: 'doc' | 'book'
  ) {
    this.left = pages.left;
    this.direction = pages.direction ?? 'ltr';
    const signs = this.signsOf();
    const placed = new Set<string>();
    for (const chapter of pages.chapters) eachBlock(chapter.blocks, (b) => placed.add(b.id));
    const listed = new Set<string>();
    pages.chapters.forEach((chapter, index) => {
      const own: string[] = [];
      for (const block of chapter.blocks) {
        this.addBlock(block, index);
        eachBlock([block], (b) => {
          for (const run of runsOf(b)) {
            if (!run.note || listed.has(run.note)) continue;
            listed.add(run.note);
            const note = pages.notes[run.note];
            // A note that stands in the pages of the book is not said twice.
            if (note?.length && !note.some((n) => placed.has(n.id))) own.push(run.note);
          }
        });
      }
      if (!own.length) return;
      this.units.push({ as: 'notes', chapter: index });
      for (const id of own) {
        const { sign, block, offset } = signs.get(id) ?? { sign: '', block: '', offset: 0 };
        this.addUnit({ as: 'note', id, sign, blocks: pages.notes[id], chapter: index, ...(block ? { back: { block, offset } } : {}) }, pages.notes[id]);
      }
    });
    this.letters = this.counted;
    this.cut();
    const seen = this.leaves.slice(0, 4000);
    const dense = seen.reduce((n, l) => n + (DENSE.test(l.text) ? l.text.length : 0), 0) > seen.reduce((n, l) => n + l.text.length, 0) / 2;
    this.minute = dense ? DENSE_A_MINUTE : LETTERS_A_MINUTE;
    this.novel = kind === 'book' && isNovel(pages);

    this.outline = pages.outline.flatMap((node): OutlineItem[] => (this.unitOf.has(node.block) ? [{ title: node.title, depth: node.depth, place: { in: 'block', block: node.block } }] : []));
    for (const item of this.outline) this.headings.push({ at: this.lettersBefore(item.place), title: item.title });
    if (kind === 'book' && this.outline.length > 1) this.countChapters();
    // The contents of a book may name places out of order; the heading one stands under is still the last one before.
    this.headings.sort((a, b) => a.at - b.at);
  }

  // ── Building ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private signsOf(): Map<string, { sign: string; block: string; offset: number }> {
    const signs = new Map<string, { sign: string; block: string; offset: number }>();
    for (const chapter of this.pages.chapters)
      eachBlock(chapter.blocks, (b) => {
        let offset = 0;
        for (const run of runsOf(b)) {
          if (!run.note) offset += run.text.length;
          else if (!signs.has(run.note)) signs.set(run.note, { sign: run.text.trim(), block: b.id, offset });
        }
      });
    return signs;
  }

  private addBlock(block: Block, chapter: number): void {
    const parts = block.as === 'table' ? partsOf(block) : [];
    if (!parts.length) return this.addUnit({ as: 'block', block, chapter }, [block]);
    const table = block as TableBlock;
    parts.forEach(([from, to], i) => {
      const inside: Block[] = table.rows.slice(from, to).flatMap((r) => r.cells.flatMap((c) => c.blocks));
      this.addUnit({ as: 'rows', block: table, from, to, chapter }, inside, i === 0 ? table : undefined);
    });
  }

  private addUnit(unit: Unit, blocks: readonly Block[], head?: Block): void {
    const index = this.units.length;
    this.units.push(unit);
    const add = (b: Block, text: string): void => {
      if (this.unitOf.has(b.id)) return;
      this.unitOf.set(b.id, index);
      this.atOf.set(b.id, this.counted);
      if (text) {
        const leaf: Leaf = { id: b.id, text, index: this.leaves.length, unit: index, chapter: unit.chapter, at: this.counted };
        this.leaves.push(leaf);
        this.leafOf.set(b.id, leaf);
      }
      this.counted += (text ? text.length + GAP : 0) + (b.as === 'picture' ? PICTURE : 0);
    };
    if (head) add(head, ownText(head));
    // A caption under a table or a picture is read after what stands in it; over it, it would be the block's first words.
    eachBlock(blocks, (b) => add(b, ownText(b)));
  }

  private cut(): void {
    let from = 0;
    let letters = 0;
    const close = (to: number): void => {
      if (to > from) this.chunks.push({ index: this.chunks.length, chapter: this.units[from].chapter, from, to, letters });
      from = to;
      letters = 0;
    };
    this.units.forEach((unit, i) => {
      const size = unit.as === 'block' ? lettersIn(unit.block) : unit.as === 'rows' ? CHUNK_LETTERS : unit.as === 'note' ? unit.blocks.reduce((n, b) => n + lettersIn(b), 0) : 10;
      const heading = unit.as === 'block' && unit.block.as === 'heading';
      if (i > from && (this.units[i - 1].chapter !== unit.chapter || letters + size > CHUNK_LETTERS * 1.4 || i - from >= CHUNK_UNITS || (heading && letters > CHUNK_LETTERS / 2))) close(i);
      letters += size;
      if (letters >= CHUNK_LETTERS) close(i + 1);
    });
    close(this.units.length);
  }

  /** The chapters as one counts them: the top of the contents, or one step down where the top is only "Part one". */
  private countChapters(): void {
    const list = this.outline;
    const has = (i: number): boolean => (list[i + 1]?.depth ?? 0) > list[i].depth;
    const [top, below] = [list.filter((o) => o.depth === 0).length, list.filter((o) => o.depth === 1).length];
    const inParts = below >= 4 && top < 12 && below >= 2 * list.filter((o, i) => o.depth === 0 && has(i)).length && list.some((o, i) => o.depth === 0 && has(i) && PART.test(o.title));
    const picked = list.flatMap((o, i) => (o.depth === 0 && !(inParts && has(i)) ? [i] : inParts && o.depth === 1 ? [i] : []));
    if (top < 1 || picked.length < 2) return;
    picked.forEach((i, step) => {
      const from = this.headings[i].at;
      this.outline[i] = { ...list[i], step };
      this.spans.push({ title: list[i].title, from, to: Math.max(from, this.headings[picked[step + 1]]?.at ?? this.letters) });
    });
  }

  // ── Places ────────────────────────────────────────────────────────────────────────────────────────────────────────

  has(block: string): boolean {
    return this.unitOf.has(block);
  }
  leaf(block: string): Leaf | undefined {
    return this.leafOf.get(block);
  }
  spotOf(leaf: Leaf, offset = 0): Spot {
    return { block: leaf.id, unit: leaf.unit, offset };
  }
  chunkOfUnit(unit: number): number {
    let [low, high] = [0, this.chunks.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.chunks[middle].from <= unit) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** The block a place is in, and the letter. A place from before the file was read this way still opens near its words. */
  spot(place: ReaderPlace): Spot | null {
    if (place.in === 'words') {
      let left = place.offset;
      for (const leaf of this.leaves) {
        if (left <= leaf.text.length) return { block: leaf.id, unit: leaf.unit, offset: Math.max(0, left) };
        left -= leaf.text.length + GAP;
      }
      const last = this.leaves[this.leaves.length - 1];
      return last ? { block: last.id, unit: last.unit, offset: 0 } : null;
    }
    if (place.in !== 'block') return null;
    const unit = this.unitOf.get(place.block);
    if (unit !== undefined) return { block: place.block, unit, offset: Math.min(place.offset ?? 0, this.leafOf.get(place.block)?.text.length ?? 0) };
    // Not in this file as it is now: the block that would stand before it.
    let best: Leaf | null = null;
    const noted = /^\D/.test(place.block);
    for (const leaf of this.leaves) if (/^\D/.test(leaf.id) === noted && compareIds(leaf.id, place.block) <= 0 && (!best || compareIds(leaf.id, best.id) >= 0)) best = leaf;
    return best ? { block: best.id, unit: best.unit, offset: 0 } : null;
  }

  /** The very beginning, or the very end. */
  edge(end: boolean): ReaderPlace | null {
    const ids = [...this.atOf.keys()];
    const block = ids[end ? ids.length - 1 : 0];
    const offset = end ? (this.leafOf.get(block)?.text.length ?? 0) : 0;
    return block === undefined ? null : { in: 'block', block, ...(offset ? { offset } : {}) };
  }

  /** The first block with words at or after this letter of the file. */
  private leafFrom(letter: number): Leaf | undefined {
    let [low, high] = [0, this.leaves.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.leaves[middle].at + this.leaves[middle].text.length > letter) high = middle;
      else low = middle + 1;
    }
    return this.leaves[low];
  }

  lettersBefore(place: ReaderPlace): number {
    const spot = this.spot(place);
    return spot ? (this.atOf.get(spot.block) ?? 0) + spot.offset : 0;
  }

  percent(letter: number): number {
    return this.letters ? Math.min(100, Math.max(0, (letter / this.letters) * 100)) : 100;
  }

  /** The heading these letters stand under. */
  private headingAt(letter: number): string {
    const list = this.headings;
    let [low, high] = [-1, list.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (list[middle].at <= letter) low = middle;
      else high = middle - 1;
    }
    return low < 0 ? '' : list[low].title;
  }
  label(place: ReaderPlace): string {
    return this.headingAt(this.lettersBefore(place));
  }

  /** Which chapter, and the letters left to its end. */
  span(letter: number): { index: number; left: number } | null {
    if (!this.spans.length || letter < this.spans[0].from) return null;
    let index = 0;
    this.spans.forEach((s, i) => {
      if (s.from <= letter && s.from >= this.spans[index].from) index = i;
    });
    return { index, left: Math.max(0, this.spans[index].to - letter) };
  }
  minutes(letters: number): number {
    return letters / this.minute;
  }

  // ── Words ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Everything from a place to the end of its chapter, or for a document to the next large heading some pages on. */
  wordsFrom(place: ReaderPlace): { text: string; next: ReaderPlace | null } {
    const spot = this.spot(place);
    const start = spot && (this.leafOf.get(spot.block) ?? this.leafFrom(this.atOf.get(spot.block) ?? 0));
    if (!start) return { text: '', next: null };
    const from = start.at + (start.id === spot.block ? spot.offset : 0);
    const span = this.span(from);
    const end = span && span.left > 0 ? from + span.left : this.kind === 'book' && this.pages.chapters.length > 1 ? this.chapterEnd(start.chapter) : (this.headings.find((h) => h.at > from + 9000)?.at ?? this.letters);
    const words: string[] = [];
    let taken = 0;
    let index = start.index;
    for (; index < this.leaves.length && this.leaves[index].at < end && taken < 200_000; index += 1) {
      const leaf = this.leaves[index];
      const text = leaf === start ? leaf.text.slice(from - leaf.at) : leaf.text;
      words.push((leaf === start && from > leaf.at ? '' : this.markOf(leaf)) + text);
      taken += text.length;
    }
    const next = this.leaves[Math.max(index, start.index + 1)];
    return { text: words.join('\n\n'), next: next ? { in: 'block', block: next.id } : null };
  }
  private chapterEnd(chapter: number): number {
    const next = this.leaves.findIndex((l) => l.chapter > chapter);
    return next === -1 ? this.letters + 1 : this.leaves[next].at;
  }
  /** "3. " before the third step, so that "the third step" can be asked about. */
  private markOf(leaf: Leaf): string {
    const unit = this.units[leaf.unit];
    return unit.as === 'block' && unit.block.id === leaf.id && unit.block.as === 'item' && unit.block.mark && /[\p{L}\p{N}]/u.test(unit.block.mark) ? `${unit.block.mark} ` : '';
  }

  passage(from: { leaf: Leaf; offset: number }, to: { leaf: Leaf; offset: number }): ReaderPassage | null {
    const pieces: string[] = [];
    for (let i = from.leaf.index; i <= to.leaf.index; i += 1) {
      const { text } = this.leaves[i];
      const piece = text.slice(i === from.leaf.index ? from.offset : 0, i === to.leaf.index ? to.offset : text.length);
      if (piece.trim()) pieces.push(piece);
    }
    const text = pieces.join('\n\n');
    if (!text.trim()) return null;
    const place = (at: { leaf: Leaf; offset: number }): ReaderPlace => ({ in: 'block', block: at.leaf.id, ...(at.offset ? { offset: at.offset } : {}) });
    const before = from.leaf.text.slice(Math.max(0, from.offset - AROUND), from.offset);
    const after = to.leaf.text.slice(to.offset, to.offset + AROUND);
    return { text, from: place(from), to: place(to), ...(before ? { before } : {}), ...(after ? { after } : {}), label: this.headingAt(from.leaf.at + from.offset) };
  }

  // ── Find ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private foldedLeaf(index: number, keepCase: boolean): Folded {
    if (this.folded?.keepCase !== keepCase) this.folded = { keepCase, words: [] };
    return (this.folded.words[index] ??= fold(this.leaves[index].text, keepCase));
  }

  async *find(words: string, { signal, matchCase = false }: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
    const needle = fold(words.trim(), matchCase).text.replace(/ {2,}/g, ' ');
    if (!needle) return;
    let breath = performance.now();
    for (const leaf of this.leaves) {
      const folded = this.foldedLeaf(leaf.index, matchCase);
      for (const at of places(folded.text, needle)) {
        const [from, to] = unfold(folded, at, at + needle.length, leaf.text.length);
        yield {
          id: `${leaf.id}:${from}`,
          place: { in: 'block', block: leaf.id, ...(from ? { offset: from } : {}) },
          before: leaf.text.slice(Math.max(0, from - AROUND), from),
          match: leaf.text.slice(from, to),
          after: leaf.text.slice(to, to + AROUND),
          label: this.headingAt(leaf.at + from)
        };
      }
      if (performance.now() - breath > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        breath = performance.now();
      }
    }
  }

  /** The words of a highlight, an answer's quote or a sentence read aloud, where they stand in the file now. */
  locate(passage: Pick<ReaderPassage, 'text' | 'from' | 'before'>): Stretch[] {
    const spot = this.spot(passage.from);
    const start = spot ? (this.leafOf.get(spot.block) ?? this.leafFrom(this.atOf.get(spot.block) ?? 0)) : this.leaves[0];
    if (!start || !passage.text) return [];
    const offset = spot && start.id === spot.block ? spot.offset : 0;
    if (start.text.startsWith(passage.text, offset)) return [{ leaf: start, from: offset, to: offset + passage.text.length }];
    const whole = squeeze(passage.text).text;
    // As it was given to somebody, a list's numbers stood before its words.
    const bare = squeeze(passage.text.replace(/^[ \t]*(?:[-\u2022]|\(?[\p{L}\p{N}]{1,5}[.)])[ \t]+/gmu, '')).text;
    const before = squeeze(passage.before ?? '').text.slice(-30);
    // Near the place first, then further and further, up to all of the file. The same words near by do not count as long as
    // what stood before them is known and stands somewhere else.
    let near: Stretch[] = [];
    for (let reach = 12; ; reach *= 8) {
      const [low, high] = [Math.max(0, start.index - reach), Math.min(this.leaves.length, start.index + reach + Math.ceil(passage.text.length / 20))];
      const { found, sure } = this.search(low, high, [whole, bare], before, start.at + offset);
      if (sure || (found.length && before.length < 8)) return found;
      if (!near.length) near = found;
      if (low === 0 && high === this.leaves.length) return near;
    }
  }
  private search(low: number, high: number, needles: readonly string[], before: string, near: number): { found: Stretch[]; sure: boolean } {
    let line = '';
    const starts: number[] = [];
    const squeezed: Folded[] = [];
    for (let i = low; i < high; i += 1) {
      const s = squeeze(this.leaves[i].text);
      starts.push(line.length);
      squeezed.push(s);
      line += s.text;
    }
    const leafAt = (at: number): number => {
      let [a, b] = [0, starts.length - 1];
      while (a < b) {
        const middle = (a + b + 1) >> 1;
        if (starts[middle] <= at) a = middle;
        else b = middle - 1;
      }
      return a;
    };
    for (const needle of needles) {
      if (!needle) continue;
      let best: { at: number; far: number; sure: boolean } | null = null;
      for (const at of places(line, needle)) {
        const i = leafAt(at);
        const leaf = this.leaves[low + i];
        const letter = leaf.at + ((squeezed[i].at as readonly number[])[at - starts[i]] ?? 0);
        // The words that stood before it count for more than being near: a word comes back many times on a page.
        const sure = line.endsWith(before, at);
        const far = Math.abs(letter - near) + (sure ? 0 : 1e7);
        if (!best || far < best.far) best = { at, far, sure };
      }
      if (!best) continue;
      const end = best.at + needle.length;
      const out: Stretch[] = [];
      for (let i = leafAt(best.at); i < starts.length && starts[i] < end; i += 1) {
        const s = squeezed[i];
        const [a, b] = [Math.max(0, best.at - starts[i]), Math.min(s.text.length, end - starts[i])];
        if (b <= a) continue;
        const map = s.at as readonly number[];
        out.push({ leaf: this.leaves[low + i], from: map[a], to: map[b - 1] + 1 });
      }
      return { found: out, sure: best.sure };
    }
    return { found: [], sure: false };
  }

  // ── Pictures ──────────────────────────────────────────────────────────────────────────────────────────────────────

  /** A picture's address in this browser, made when it is first drawn. */
  drawing(key: string): Drawing | null {
    const known = this.drawings.get(key);
    if (known !== undefined) return known;
    const picture = this.pages.pictures[key];
    let made: Drawing | null = null;
    if (picture) {
      const look = pictureLook(picture.bytes);
      const clear = /svg|gif|webp|avif/.test(picture.mime) || (picture.mime === 'image/png' && (picture.bytes[25] === 4 || picture.bytes[25] === 6 || picture.bytes[25] === 3));
      made = { url: URL.createObjectURL(new Blob([picture.bytes as BlobPart], { type: picture.mime })), clear, ...(look?.width && look.height ? { width: look.width, height: look.height } : {}) };
    }
    this.drawings.set(key, made);
    return made;
  }

  end(): void {
    for (const drawing of this.drawings.values()) if (drawing) URL.revokeObjectURL(drawing.url);
    this.drawings.clear();
    this.folded = null;
  }
}

export const runsOf = (block: Block): readonly TextRun[] => ('runs' in block ? block.runs : 'caption' in block && block.caption ? block.caption : []);

/** Mostly paragraphs that follow each other, of a novel's length: a manual or a textbook reads better with gaps. */
const isNovel = (pages: Pages): boolean => {
  let text = 0;
  let other = 0;
  let letters = 0;
  for (const chapter of pages.chapters)
    for (const block of chapter.blocks) {
      if (block.as === 'text') {
        text += 1;
        letters += runsText(block.runs).length;
      } else if (block.as === 'table' || block.as === 'code' || block.as === 'item' || block.as === 'formula' || block.as === 'picture') other += 1;
    }
  return text > 20 && other < text * 0.08 && letters / text < 700;
};
