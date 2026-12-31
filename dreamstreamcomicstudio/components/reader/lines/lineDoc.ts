// A file of plain words or of code, ready to be drawn: its letters, where its lines start, and how they are laid out. All
// places are letters of the text as the library counts them too (line ends as one letter, services/library/extractors/
// words.ts), so a passage an answer names is found here.
//
// Two layouts. `lines`: as the file has them. `flowing`: a text whose lines were broken by hand at a fixed width, as books
// from the web are, has its paragraphs put together again, so they fill the page they are read on.
import type { FindHit, OutlineItem, ReaderPassage, ReaderPlace } from '../../../services/reader/types';
import { fold, places, squeeze, unfold } from '../flow/flowWords';

/** One row of the page. A row that starts a line knows its number; the rest of a very long line does not. */
export interface Row {
  from: number;
  to: number;
  /** From 1; 0 when it goes on with the line above. */
  line: number;
}
export interface Rows {
  count: number;
  from: Uint32Array;
  to: Uint32Array;
  line: Uint32Array;
  /** 1 where line ends inside the row are only spaces. */
  joined: Uint8Array;
  /** The longest row, in letters as wide as one. */
  widest: number;
}
export type Layout = 'lines' | 'flowing';

/** A line longer than this goes on in the next row: one row of a million letters would stop the page. */
const PIECE = 2_000;
/** Past this many lines a browser cannot scroll to the end any more. */
export const MOST_LINES = 500_000;
const AROUND = 48;
/** What is given at once to read aloud or to ask about. */
const STRETCH = 9_000;
const TAB = 4;

/** Letters that take the room of two in a typeface where all are as wide. */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\ud83c-\ud83e][\udc00-\udfff]/g;
const columns = (text: string): number => {
  let n = text.length;
  if (text.includes('\t')) n += (text.split('\t').length - 1) * (TAB - 1);
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\u024f]/.test(text)) n += text.match(WIDE)?.length ?? 0;
  return n;
};

const NUMBER = '(?:[ivxlcdm]+|\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ]\\w+)?|the \\w+)';
const CHAPTER = new RegExp(`^(?:chapter|part|book|act|scene|section|volume|letter|appendix|chapitre|livre|partie|kapitel|teil|buch|cap[ií]tulo|libro|parte|capitolo|hoofdstuk|deel|rozdział|část|kapitola|глава|часть|книга|том)\\.?\\s+${NUMBER}(?![\\p{L}\\p{N}])`, 'iu');
const NUMBER_ONLY = new RegExp(`^\\S+\\s+${NUMBER}[.:]?$`, 'iu');
/** "Chapter 3" and "Chapter 3: The house", but not "Chapter 3 was the hardest to write". */
const isChapter = (words: string): boolean => {
  const said = CHAPTER.exec(words);
  return Boolean(said && !/^\s+\p{Ll}/u.test(words.slice(said[0].length)));
};
const CHAPTER_ALONE = /^(?:preface|prologue|epilogue|introduction|foreword|afterword|conclusion|contents|appendix|notes|glossary|bibliography|index|dedication|acknowledge?ments|préface|prologue|épilogue|vorwort|nachwort|einleitung|inhalt|prólogo|epílogo|prefazione|предисловие|эпилог|пролог|введение)\.?$/iu;
const CHAPTER_EAST = /^第?\s*[0-9０-９一二三四五六七八九十百千零〇两]{1,8}\s*[章回節节卷部篇話话]/u;
const RULE = /^\s*(?:[=\-*_~#.\u2014\u2013\u2500\u2550]\s*){3,}$/;
const ITEM = /^\s*(?:[-*\u2022\u25cf\u25e6\u2013\u2014+]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;

export interface LineSource {
  text: string;
  as: 'text' | 'code';
  /** Read with a guessed alphabet: the person may know better. */
  guessed?: boolean;
  encoding?: string;
  /** The end was left out: how much of it, in letters. */
  left?: number;
}

export class LineDoc {
  readonly text: string;
  readonly as: 'text' | 'code';
  readonly encoding: string;
  readonly guessed: boolean;
  /** Letters that are not shown because there are too many. */
  readonly left: number;
  /** Where each line starts. */
  readonly starts: Uint32Array;
  readonly outline: readonly (OutlineItem & { at: number; to: number })[];
  /** Its lines were broken by hand at about this many letters; 0 when they were not. */
  readonly broken: number;
  /** It is drawn with letters as much as written with them: columns, tables of figures, a log. */
  readonly even: boolean;
  /** Set when the colours of a file of code are known: from, to, part (services/reader/codeColours.ts). */
  colours: Uint32Array | null = null;
  private readonly laid = new Map<Layout, Rows>();
  private readonly found = new Map<string, readonly [number, number] | null>();
  private folded: { keepCase: boolean; parts: Map<number, ReturnType<typeof fold>> } | null = null;

  constructor(source: LineSource, most: number = Number.POSITIVE_INFINITY) {
    let text = source.text.replace(/^\ufeff/, '');
    if (text.includes('\r')) text = text.replace(/\r\n?/g, '\n');
    let left = source.left ?? 0;
    if (text.length > most) {
      const cut = text.lastIndexOf('\n', most);
      left += text.length - (cut > most / 2 ? cut : most);
      text = text.slice(0, cut > most / 2 ? cut : most);
    }
    const starts: number[] = [0];
    for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
      if (starts.length === MOST_LINES) {
        left += text.length - at;
        text = text.slice(0, at);
        break;
      }
      starts.push(at + 1);
    }
    // The end of the last line is not a line of its own.
    if (starts.length > 1 && starts[starts.length - 1] === text.length) starts.pop();
    this.text = text;
    this.left = left;
    this.as = source.as;
    this.encoding = source.encoding ?? 'utf-8';
    this.guessed = Boolean(source.guessed);
    this.starts = Uint32Array.from(starts);
    const shape = this.as === 'text' ? this.shape() : { broken: 0, even: true };
    this.broken = shape.broken;
    this.even = shape.even;
    this.outline = this.as === 'text' ? this.headings() : [];
  }

  get lines(): number {
    return this.starts.length;
  }
  lineFrom(line: number): number {
    return this.starts[Math.min(this.lines, Math.max(1, line)) - 1];
  }
  lineTo(line: number): number {
    const next = this.starts[Math.min(this.lines, Math.max(1, line))];
    return next === undefined ? this.text.length - (this.text.endsWith('\n') ? 1 : 0) : next - 1;
  }
  /** The line a letter is in, from 1. */
  lineAt(letter: number): number {
    let [low, high] = [0, this.lines - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= letter) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  }
  private lineText(line: number): string {
    return this.text.slice(this.lineFrom(line), this.lineTo(line));
  }

  // ── What kind of text it is ───────────────────────────────────────────────────────────────────────────────────────

  private shape(): { broken: number; even: boolean } {
    const most = Math.min(this.lines, 3_000);
    const lengths: number[] = [];
    let blank = 0;
    let apart = 0;
    let signs = 0;
    let letters = 0;
    for (let line = 1; line <= most; line += 1) {
      const text = this.lineText(line);
      const words = text.trim();
      if (!words) {
        blank += 1;
        continue;
      }
      lengths.push(text.trimEnd().length);
      // Two spaces after a full stop are a habit, not a column.
      if (/[^\s.!?:]\s{3,}\S|\t\S.*\t|[\u2500-\u257f]|[|+][-=]{3,}/.test(words)) apart += 1;
      const sample = words.slice(0, 200);
      letters += sample.length;
      signs += sample.replace(/[\p{L}\p{M}\s.,;:!?'"\u2018-\u201f\u2013\u2014-]/gu, '').length;
    }
    if (!lengths.length) return { broken: 0, even: false };
    const sorted = [...lengths].sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length * 0.95)];
    const even = apart > lengths.length * 0.12 || (signs > letters * 0.22 && lengths.length > 4);
    if (even || lengths.length < 4 || typical < 40 || typical > 100 || sorted[sorted.length - 1] > typical * 1.6 + 8) return { broken: 0, even };
    // Broken by hand: where a line is followed by another, the next word would not have fitted on it.
    let full = 0;
    let followed = 0;
    // A line for each entry (a log, a diary, minutes) ends where its sentence does; a broken one rarely.
    let ended = 0;
    for (let line = 1; line < most; line += 1) {
      const [a, b] = [this.lineText(line).trimEnd(), this.lineText(line + 1).trim()];
      if (!a.trim() || !b) continue;
      followed += 1;
      if (/[.!?…]["'”’)\]]*$/.test(a) && /^["'“‘(]?[\p{Lu}\d]/u.test(b)) ended += 1;
      if (a.length + 1 + b.split(/\s/, 1)[0].length > typical - 6) full += 1;
    }
    return { broken: followed >= 3 && full > followed * 0.6 && ended <= followed * 0.6 && blank > 0 ? typical : 0, even };
  }

  private headings(): (OutlineItem & { at: number; to: number })[] {
    if (this.even) return [];
    const out: (OutlineItem & { at: number; to: number })[] = [];
    const loud: typeof out = [];
    const last = Math.min(this.lines, 400_000);
    let alone = true;
    for (let line = 1; line <= last && out.length < 2_000; line += 1) {
      const from = this.lineFrom(line);
      const to = this.lineTo(line);
      const empty = to === from || (to - from < 40 && !this.text.slice(from, to).trim());
      if (empty || !alone || to - from > 160) {
        alone = empty;
        continue;
      }
      alone = false;
      const words = this.text.slice(from, to).trim();
      const next = line < this.lines ? this.lineText(line + 1).trim() : '';
      const after = line + 1 < this.lines ? this.lineText(line + 2).trim() : '';
      const chapter = words.length <= 90 && (isChapter(words) || CHAPTER_ALONE.test(words) || CHAPTER_EAST.test(words)) && !/[,;]$/.test(words);
      const under = Boolean(next) && RULE.test(next) && Math.abs(next.length - words.length) <= Math.max(4, words.length * 0.4) && words.length <= 90;
      if (chapter && (!next || (!after && next.length <= 70))) {
        // Its name may stand on the line below its number.
        const title = !next ? words : NUMBER_ONLY.test(words) ? `${words.replace(/[.:]$/, '')}. ${next}` : `${words} ${next}`;
        out.push({ title: title.replace(/\s+/g, ' '), depth: 0, place: { in: 'words', offset: from }, at: from, to: next ? this.lineTo(line + 1) : to });
      } else if (under) out.push({ title: words, depth: /^=/.test(next) ? 0 : 1, place: { in: 'words', offset: from }, at: from, to });
      else if (!next && words.length >= 4 && words.length <= 60 && words === words.toUpperCase() && words !== words.toLowerCase() && /\p{L}{3}/u.test(words) && !RULE.test(words)) loud.push({ title: words, depth: 0, place: { in: 'words', offset: from }, at: from, to });
    }
    const chosen = out.length ? out : loud.length >= 2 && loud.length <= 400 ? loud : [];
    const top = Math.min(...chosen.map((h) => h.depth));
    return chosen.map((h) => ({ ...h, depth: h.depth - top }));
  }
  /** The heading a letter stands under. */
  headingAt(letter: number): string {
    let title = '';
    for (const h of this.outline) {
      if (h.at > letter) break;
      title = h.title;
    }
    return title;
  }

  // ── Rows ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  rows(layout: Layout): Rows {
    const known = this.laid.get(layout);
    if (known) return known;
    const from: number[] = [];
    const to: number[] = [];
    const line: number[] = [];
    const joined: number[] = [];
    let widest = 0;
    const put = (a: number, b: number, n: number, one: boolean): void => {
      let start = a;
      while (b - start > PIECE) {
        // At a space, and never in the middle of a letter made of two.
        const space = start + this.text.slice(start, start + PIECE + 1).lastIndexOf(' ');
        let stop = space > start + PIECE * 0.8 ? space + 1 : start + PIECE;
        if (/[\udc00-\udfff]/.test(this.text[stop] ?? '')) stop -= 1;
        from.push(start);
        to.push(stop);
        line.push(start === a ? n : 0);
        joined.push(one ? 1 : 0);
        widest = Math.max(widest, columns(this.text.slice(start, stop)));
        start = stop;
      }
      from.push(start);
      to.push(b);
      line.push(start === a ? n : 0);
      joined.push(one ? 1 : 0);
      if (b - start > widest / 2) widest = Math.max(widest, columns(this.text.slice(start, b)));
    };
    const heads = new Set(this.outline.map((h) => h.at));
    for (let n = 1; n <= this.lines; n += 1) {
      const start = this.lineFrom(n);
      let end = this.lineTo(n);
      const first = n;
      if (layout === 'flowing' && this.broken && !heads.has(start)) {
        let text = this.text.slice(start, end);
        const inset = text.length - text.trimStart().length;
        while (n < this.lines && text.trim() && !RULE.test(text)) {
          const next = this.lineText(n + 1);
          const word = next.trim().split(/\s/, 1)[0];
          // Verse, addresses and lists keep their lines: there the next word would have fitted.
          if (!word || ITEM.test(next) || text.trimEnd().length + 1 + word.length <= this.broken - 6) break;
          const nextInset = next.length - next.trimStart().length;
          if (n > first && nextInset > inset && Math.abs(nextInset - (this.lineText(n).length - this.lineText(n).trimStart().length)) > 1) break;
          if (heads.has(this.lineFrom(n + 1))) break;
          n += 1;
          text = next;
        }
        end = this.lineTo(n);
      }
      put(start, end, first, n > first);
    }
    const rows: Rows = { count: from.length, from: Uint32Array.from(from), to: Uint32Array.from(to), line: Uint32Array.from(line), joined: Uint8Array.from(joined), widest };
    this.laid.set(layout, rows);
    return rows;
  }
  /** The row a letter stands in. */
  rowAt(rows: Rows, letter: number): number {
    let [low, high] = [0, rows.count - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (rows.from[middle] <= letter) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  // ── Places ────────────────────────────────────────────────────────────────────────────────────────────────────────

  letterOf(place: ReaderPlace): number | null {
    if (place.in === 'line') return this.lineFrom(place.line);
    if (place.in === 'words') return Math.min(place.offset, Math.max(0, this.text.length - 1));
    return null;
  }
  placeOf(letter: number): ReaderPlace {
    return this.as === 'code' ? { in: 'line', line: this.lineAt(letter) } : { in: 'words', offset: letter };
  }
  label(letter: number): string {
    if (this.as === 'code') return `Line ${this.lineAt(letter).toLocaleString()}`;
    return this.headingAt(letter) || `${Math.floor(this.percent(letter))}%`;
  }
  percent(letter: number): number {
    return this.text.length ? Math.min(100, (letter / this.text.length) * 100) : 100;
  }

  passage(from: number, to: number): ReaderPassage | null {
    let [a, b] = [Math.max(0, Math.min(from, to)), Math.min(this.text.length, Math.max(from, to))];
    while (b > a && /\s/.test(this.text[b - 1])) b -= 1;
    while (a < b && this.text[a] === '\n') a += 1;
    if (a >= b) return null;
    const raw = this.text.slice(a, b);
    const [first, last] = [this.lineAt(a), this.lineAt(b)];
    const before = this.text.slice(Math.max(0, a - AROUND), a);
    const after = this.text.slice(b, b + AROUND);
    const label = this.as !== 'code' ? this.headingAt(a) : first === last ? `Line ${first}` : `Lines ${first} to ${last}`;
    // A line says less than a letter does: the same word may stand in it twice.
    const nth = this.as === 'code' ? this.text.slice(this.letterOf(this.placeOf(a)) ?? a, a).split(raw).length : 1;
    return { text: raw, from: this.placeOf(a), to: this.placeOf(b), ...(nth > 1 ? { nth } : {}), ...(before ? { before } : {}), ...(after ? { after } : {}), label };
  }
  /** Marked words for the clipboard: a paragraph that was put together is one line there too. */
  copied(from: number, to: number, layout: Layout): string {
    if (layout !== 'flowing' || !this.broken) return this.text.slice(from, to);
    const rows = this.rows(layout);
    const out: string[] = [];
    for (let i = this.rowAt(rows, from); i < rows.count && rows.from[i] < to; i += 1) {
      const piece = this.text.slice(Math.max(from, rows.from[i]), Math.min(to, rows.to[i]));
      out.push(rows.joined[i] ? piece.replace(/\n[ \t]+/g, '\n').replace(/(?<![ \t])[ \t]*\n/g, ' ') : piece);
    }
    return out.join('\n');
  }

  /** Where the words of a highlight, of an answer or of a hit stand. Null when the file no longer has them. */
  locate(passage: Pick<ReaderPassage, 'text' | 'from' | 'before' | 'nth'>): readonly [from: number, to: number] | null {
    const key = `${JSON.stringify(passage.from)}|${passage.nth ?? ''}|${passage.before ?? ''}|${passage.text}`;
    const known = this.found.get(key);
    if (known !== undefined) return known;
    const at = this.search(passage);
    if (this.found.size > 5_000) this.found.clear();
    this.found.set(key, at);
    return at;
  }
  private search({ text, from, before = '', nth = 1 }: Pick<ReaderPassage, 'text' | 'from' | 'before' | 'nth'>): readonly [number, number] | null {
    let start = this.letterOf(from) ?? 0;
    if (!text.trim()) return null;
    for (let k = 1; k < nth; k += 1) {
      const next = this.text.indexOf(text, start) + text.length;
      if (next < text.length || this.lineAt(next) !== this.lineAt(start)) break;
      start = next;
    }
    if (from.in === 'words' && this.text.startsWith(text, start)) return [start, start + text.length];
    // The very letters first, with what stood before them; then the same words however they are spaced now.
    const lead = before.slice(-24);
    for (let reach = 2_000; ; reach *= 12) {
      const [low, high] = [Math.max(0, start - reach), Math.min(this.text.length, start + reach + text.length)];
      const whole = low === 0 && high === this.text.length;
      const part = this.text.slice(low, high);
      const hit = this.nearest(part, text, lead, start - low);
      if (hit !== null && (hit.sure || !lead || whole)) return [low + hit.at, low + hit.at + text.length];
      if (part.length < 400_000 || whole) {
        const loose = squeeze(part);
        const needle = squeeze(text).text;
        const near = this.nearest(loose.text, needle, squeeze(lead).text, Math.max(0, (loose.at as readonly number[]).findIndex((n) => n >= start - low)));
        if (near && (near.sure || !lead || whole)) {
          const map = loose.at as readonly number[];
          return [low + map[near.at], low + map[near.at + needle.length - 1] + 1];
        }
      }
      if (whole) return null;
    }
  }
  private nearest(text: string, needle: string, lead: string, near: number): { at: number; sure: boolean } | null {
    let best: { at: number; far: number; sure: boolean } | null = null;
    for (const at of places(text, needle)) {
      const sure = Boolean(lead) && text.endsWith(lead, at);
      const far = Math.abs(at - near) + (sure ? 0 : 1e9);
      if (!best || far < best.far) best = { at, far, sure };
      else if (best.sure && at > near + best.far) break;
    }
    return best;
  }

  // ── Words ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  wordsFrom(place: ReaderPlace): { text: string; next: ReaderPlace | null } {
    const from = this.letterOf(place) ?? 0;
    if (from + STRETCH >= this.text.length) return { text: this.plain(from, this.text.length), next: null };
    const chapter = this.outline.find((h) => h.at > from + STRETCH / 3 && h.at <= from + STRETCH);
    const empty = this.text.lastIndexOf('\n\n', from + STRETCH);
    const line = this.text.lastIndexOf('\n', from + STRETCH);
    const to = chapter?.at ?? (empty > from + STRETCH / 3 ? empty + 2 : line > from ? line + 1 : from + STRETCH);
    return { text: this.plain(from, to), next: this.placeOf(to) };
  }
  private plain(from: number, to: number): string {
    return (this.as === 'code' ? this.text.slice(from, to) : this.copied(from, to, 'flowing')).trimEnd();
  }

  async *find(words: string, { signal, matchCase = false }: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
    const needle = fold(words.trim(), matchCase).text.replace(/ {2,}/g, ' ');
    if (!needle) return;
    if (this.folded?.keepCase !== matchCase) this.folded = { keepCase: matchCase, parts: new Map() };
    const { parts } = this.folded;
    let breath = performance.now();
    const step = 60_000;
    for (let from = 0; from < this.text.length; ) {
      let to = Math.min(this.text.length, from + step);
      if (to < this.text.length) {
        const line = this.text.lastIndexOf('\n', to);
        to = line > from ? line + 1 : to;
      }
      // A little over the end, so words that go on over it are found once.
      const part = this.text.slice(from, Math.min(this.text.length, to + 400));
      let folded = parts.get(from);
      if (!folded) {
        folded = fold(part, matchCase);
        // Kept for the next letter that is typed, where the file is not too large to be kept twice.
        if (this.text.length < 4_000_000) parts.set(from, folded);
      }
      for (const at of places(folded.text, needle)) {
        const [a, b] = unfold(folded, at, at + needle.length, part.length);
        if (from + a >= to) break;
        yield this.hit(from + a, from + b);
      }
      from = to;
      if (performance.now() - breath > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        breath = performance.now();
      }
    }
  }
  private hit(from: number, to: number): FindHit {
    // The words around it on its own line are the ones to be seen; what is on the lines before it is not.
    const before = this.text.slice(Math.max(0, from - AROUND), from);
    const match = this.text.slice(from, to);
    const place = this.placeOf(from);
    this.found.set(`${JSON.stringify(place)}|${before}|${match}`, [from, to]);
    return { id: String(from), place, before, match, after: this.text.slice(to, to + AROUND), label: this.label(from) };
  }
}
