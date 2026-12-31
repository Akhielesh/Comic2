// An open PDF as the reader uses it: its pages, their words, links, notes and form fields, its contents, and find over all
// of it. No drawing here (pdfStage.ts, pdfPage.ts); everything asked for twice is kept, within a limit.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { READ_CAPS, READ_CAPS_SMALL, type ReadCaps } from '../../../packages/platform-read/src/caps';
import type { OpenPdf } from '../../../services/reader/pdfEngine';
import { around, findIn, fold, locate, type Folded, type Span } from '../../../services/reader/pdfFind';
import { edgesOf, furnitureOf, hasWords, plainWords, type Box, type PageEdges, type PageWords } from '../../../services/reader/pdfLayout';
import { Headings, outlineOf, pageName, placeOf, readPage, type PdfOutlineItem } from '../../../services/reader/pdfText';
import type { FindHit, OutlineItem, ReaderPassage, ReaderPlace } from '../../../services/reader/types';

type Target = string | unknown[] | null;
/** Boxes are parts of the upright page, 0 to 1. */
export interface PageLink {
  box: Box;
  url?: string;
  to?: Target;
  named?: string;
}
export interface PageNote {
  box: Box;
  by: string;
  words: string;
  when: string;
  /** The file draws nothing for it, so the reader shows where it is. */
  sign: boolean;
}
export interface PageField {
  box: Box;
  label: string;
  /** What is filled in, when the file has no drawing of it. */
  value?: string;
  size?: number;
}
export interface PageExtras {
  links: PageLink[];
  notes: PageNote[];
  fields: PageField[];
}
export interface PageSize {
  width: number;
  height: number;
}
const NOTHING: PageExtras = { links: [], notes: [], fields: [] };
const FOLLOWED = /^(?:https?:|mailto:)/i;
/** A web address written on the page without a link of its own. */
const WRITTEN = /\bhttps?:\/\/[^\s<>"'\u201c\u201d\u2018\u2019|]+/g;
/** Folded words held at once, in characters: a long novel fits whole. */
const HELD = 6_000_000;

/** What find needs of a page, without the rest: a long book stays at hand. */
interface Digest {
  text: string;
  folded: Folded;
  /** For each line where it ends, and how far down it starts. */
  ends: Int32Array;
  tops: Float32Array;
}
const downIn = (page: Digest, offset: number): number => {
  let [low, high] = [0, page.ends.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (page.ends[middle] > offset) high = middle;
    else low = middle + 1;
  }
  return high < 0 ? 0 : page.tops[low];
};
/** As short as a place is written down (place.ts), so that one that was kept is the same as one that is new. */
const placeIn = (page: number, down: number): Extract<ReaderPlace, { in: 'page' }> => {
  const short = Math.round(down * 1000) / 1000;
  return short ? { in: 'page', page, down: short } : { in: 'page', page };
};

export const breath = (): Promise<void> => {
  const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } };
  return scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0));
};

/** What a PDF says about its own time: "D:20240131..." */
const dayOf = (date: unknown): string => {
  const m = typeof date === 'string' ? /^(?:D:)?(\d{4})(\d{2})(\d{2})/.exec(date) : null;
  if (!m) return '';
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(day.getTime()) ? '' : day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export interface PdfFacts {
  labels: string[] | null;
  /** The first page that opened: what pages not measured yet are taken for. */
  size: PageSize;
  /** The file has its own contents list. */
  listed: boolean;
  /** No page that was looked at has words on it. */
  scan: boolean;
  /** Two pages side by side begin with the cover alone. */
  cover: boolean;
  /** The next page is on the left (Arabic and Hebrew books, Japanese ones set downwards). */
  leftwards: boolean;
}

/** Words of a running head and the first ones under it are not next to each other, though they come one after the other. */
const overEdge = ({ text, ends, tops }: Digest, { from, to }: Span): boolean => {
  if (!text.slice(from, to).includes('\n\n')) return false;
  let line = 0;
  while (line < ends.length - 1 && ends[line] <= from) line += 1;
  for (; line < ends.length - 1 && ends[line] < to; line += 1) if (text.startsWith('\n\n', ends[line]) && (tops[line] < 0.1 || tops[line + 1] > 0.9)) return true;
  return false;
};

export class PdfBook {
  readonly count: number;
  readonly caps: Readonly<ReadCaps>;
  /** While this says yes, work nobody is waiting for stands back. */
  busy: () => boolean = () => false;
  private words = new Map<number, Promise<PageWords | null>>();
  private ready = new Map<number, PageWords>();
  private kept = new Set<number>();
  private folds = new Map<string, Digest>();
  private foldedSize = 0;
  private edges = new Map<number, PageEdges>();
  private extras = new Map<number, Promise<PageExtras>>();
  private contents: Promise<OutlineItem[]> | null = null;
  /** Where a hit of the last searches stands exactly, so its mark needs no second search. */
  private hits = new Map<string, Span>();
  private starts = new Set<string>();
  private over = new AbortController();

  constructor(
    readonly open: OpenPdf,
    readonly facts: PdfFacts,
    readonly small: boolean
  ) {
    this.count = open.pdf.numPages;
    this.caps = small ? READ_CAPS_SMALL : READ_CAPS;
  }

  name(page: number): string {
    return pageName(page, this.facts.labels);
  }
  page(number: number): Promise<PDFPageProxy> {
    return this.open.pdf.getPage(number);
  }

  /* ---------------------------------------------------------------------------------------------- words */

  /** Null for a page whose words cannot be read. */
  wordsOf(number: number): Promise<PageWords | null> {
    const held = this.words.get(number);
    if (held) {
      this.words.delete(number);
      this.words.set(number, held);
      return held;
    }
    const asked = readPage(this.open.pdf, number).then(
      ({ words }) => {
        if (this.words.get(number) === asked) this.ready.set(number, words);
        this.edges.set(number, edgesOf(number, words));
        return words;
      },
      () => null
    );
    this.words.set(number, asked);
    if (this.words.size > 48)
      for (const old of this.words.keys()) {
        if (this.words.size <= 40) break;
        if (this.kept.has(old)) continue;
        this.words.delete(old);
        this.ready.delete(old);
      }
    return asked;
  }
  /** What is at hand now, without waiting. */
  peek(number: number): PageWords | null {
    return this.ready.get(number) ?? null;
  }
  /** Pages whose words must stay at hand: the ones on the screen and the ones that are marked. */
  hold(pages: Iterable<number>): void {
    this.kept = new Set(pages);
  }

  private digestOf(number: number, words: PageWords, matchCase = false): Digest {
    const key = `${number}${matchCase ? '=' : ''}`;
    const held = this.folds.get(key);
    if (held) return held;
    const made: Digest = {
      text: words.text,
      folded: fold(words.text, matchCase),
      ends: Int32Array.from(words.lines, (l) => l.end),
      tops: Float32Array.from(words.lines, (l) => Math.min(0.99, Math.max(0, l.box.y / words.height)))
    };
    this.folds.set(key, made);
    this.foldedSize += made.text.length;
    for (const [old, { text }] of this.folds) {
      if (this.foldedSize <= HELD || old === key) break;
      this.folds.delete(old);
      this.foldedSize -= text.length;
    }
    return made;
  }
  private async digest(number: number, matchCase = false): Promise<Digest | null> {
    const held = this.folds.get(`${number}${matchCase ? '=' : ''}`);
    if (held) return held;
    const words = await this.wordsOf(number);
    return words && this.digestOf(number, words, matchCase);
  }

  /**
   * The running heads, feet and page numbers of a page, as lines of it, from what is known of the pages around it. Without
   * `every`: not those that stand there for the first time, which are read once.
   */
  furniture(number: number, every = true): ReadonlySet<number> {
    const own = this.edges.get(number);
    if (!own) return new Set();
    const near: PageEdges[] = [];
    for (let i = number - 8; i <= number + 8; i += 1) {
      const e = this.edges.get(i);
      if (e) near.push(e);
    }
    return furnitureOf(own, near, this.count, { every });
  }
  async surelyFurniture(number: number): Promise<ReadonlySet<number>> {
    await Promise.all([-2, -1, 1, 2].map((by) => number + by).filter((n) => n >= 1 && n <= this.count && !this.edges.has(n)).map((n) => this.wordsOf(n)));
    return this.furniture(number, false);
  }

  placeAt(number: number, words: PageWords, offset: number): Extract<ReaderPlace, { in: 'page' }> {
    return placeIn(number, downIn(this.digestOf(number, words), offset));
  }
  /** Which of the same words on the page begins there, when they stand there more than once. */
  nthOf(number: number, words: PageWords, text: string, offset: number): number | undefined {
    const spans = findIn(this.digestOf(number, words).folded, text);
    const at = spans.findIndex((s) => s.to > offset);
    return spans.length > 1 && at > 0 ? at + 1 : undefined;
  }
  /** Where on the page a place points, in its words. */
  offsetAt(words: PageWords, down: number): number {
    if (down <= 0) return 0;
    // The first line, in reading order, that is not above the place.
    const line = words.lines.find((l) => !l.aside && (l.box.y + l.box.height * 0.6) / words.height >= down);
    return line ? line.start : words.text.length;
  }

  async wordsAt(place: ReaderPlace): Promise<string> {
    if (place.in !== 'page' || place.page < 1 || place.page > this.count) return '';
    const words = await this.wordsOf(place.page);
    if (!words || !hasWords(words)) return '';
    const furniture = await this.surelyFurniture(place.page);
    return plainWords(words, furniture, this.offsetAt(words, place.down ?? 0));
  }

  /* ---------------------------------------------------------------------------------------------- find */

  async *find(query: string, how: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
    const matchCase = Boolean(how.matchCase);
    if (!fold(query, matchCase).text.trim()) return;
    this.hits.clear();
    this.starts.clear();
    let since = performance.now();
    const AHEAD = 4;
    for (let number = 1; number <= this.count; number += 1) {
      if (how.signal.aborted || !this.open.open) return;
      const wanted = (n: number): string => `${n}${matchCase ? '=' : ''}`;
      if (!this.folds.has(wanted(number))) for (let next = number + 1; next <= Math.min(this.count, number + AHEAD); next += 1) if (!this.folds.has(wanted(next))) void this.wordsOf(next);
      const page = await this.digest(number, matchCase);
      if (how.signal.aborted) return;
      for (const span of page ? findIn(page.folded, query, matchCase) : []) {
        if (how.signal.aborted) return;
        if (overEdge(page!, span)) continue;
        const place = placeIn(number, downIn(page!, span.from));
        const near = around(page!.text, span);
        if (this.hits.size < 5000) {
          this.hits.set(keyOf(number, near.match, near.before, near.after, place.down), span);
          this.starts.add(`${number}:${place.down ?? 0}`);
        }
        yield { id: `${number}:${span.from}`, place, ...near, label: this.name(number) };
      }
      if (performance.now() - since > 10) {
        await breath();
        since = performance.now();
      }
    }
  }

  /** Is this where a hit of the last search begins? */
  isHit(place: ReaderPlace): boolean {
    return place.in === 'page' && this.starts.has(`${place.page}:${place.down ?? 0}`);
  }

  /** The pieces of a passage, a page each. Looks one page to either side when it is not where it was said to be. */
  async whereIs(passage: ReaderPassage): Promise<{ page: number; span: Span }[]> {
    if (passage.from.in !== 'page') return [];
    const { page, down } = passage.from;
    const exact = this.hits.get(keyOf(page, passage.text, passage.before, passage.after, down));
    if (exact) return [{ page, span: exact }];
    const look = async (number: number, sought: Parameters<typeof locate>[1]) => {
      if (number < 1 || number > this.count) return null;
      const there = await this.digest(number);
      return there?.text ? locate(there.folded, sought, (offset) => downIn(there, offset)) : null;
    };
    const sought = { text: passage.text, before: passage.before, after: passage.after };
    const here = await look(page, { ...sought, nth: passage.nth, ...(down === undefined ? {} : { down }) });
    if (here?.whole === 'whole') return [{ page, span: here }];
    if (here?.whole === 'start') {
      const out = [{ page, span: here as Span }];
      const last = passage.to?.in === 'page' ? Math.min(passage.to.page, page + 12) : page + 1;
      for (let number = page + 1; number <= last; number += 1) {
        const rest = await look(number, { text: passage.text, after: passage.after });
        if (rest?.whole === 'end') {
          out.push({ page: number, span: rest });
          break;
        }
        const between = number < last ? await this.digest(number) : null;
        if (between?.text) out.push({ page: number, span: { from: 0, to: between.text.length } });
      }
      return out;
    }
    for (const number of [page + 1, page - 1]) {
      const there = await look(number, sought);
      if (there?.whole === 'whole') return [{ page: number, span: there }];
    }
    return here ? [{ page, span: here }] : [];
  }

  /* ---------------------------------------------------------------------------------------------- contents */

  /** The file's own list, else one made from the headings, which means reading every page: it waits its turn. */
  outline(): Promise<OutlineItem[]> {
    const { signal } = this.over;
    const asItems = (list: PdfOutlineItem[]): OutlineItem[] => list.map(({ title, depth, page, down }) => ({ title, depth, place: { in: 'page', page, ...(down ? { down } : {}) } }));
    this.contents ??= (async () => {
      const own = this.facts.listed ? await outlineOf(this.open.pdf, signal) : [];
      if (own.length || this.facts.scan) return asItems(own);
      const headings = new Headings();
      const waiting: { number: number; words: PageWords }[] = [];
      const take = (): void => {
        const { number, words } = waiting.shift()!;
        if (words.text) headings.add(number, words, this.furniture(number));
      };
      for (let number = 1; number <= Math.min(this.count, 3000); number += 1) {
        while (this.busy() && !signal.aborted) await new Promise((r) => setTimeout(r, 120));
        if (signal.aborted) return [];
        const words = await this.wordsOf(number);
        if (words) {
          waiting.push({ number, words });
          this.digestOf(number, words);
        }
        if (waiting.length > 8) take();
        await breath();
      }
      while (waiting.length) take();
      return asItems(headings.list());
    })().catch(() => []);
    return this.contents;
  }

  /* ---------------------------------------------------------------------------------------------- links, notes, fields */

  extrasOf(number: number): Promise<PageExtras> {
    const held = this.extras.get(number);
    if (held) return held;
    const asked = this.readExtras(number).catch(() => NOTHING);
    this.extras.set(number, asked);
    return asked;
  }

  private async readExtras(number: number): Promise<PageExtras> {
    const page = await this.page(number);
    const view = page.getViewport({ scale: 1 });
    const boxOf = (rect: number[]): Box | null => {
      const [ax, ay] = view.convertToViewportPoint(rect[0], rect[1]);
      const [bx, by] = view.convertToViewportPoint(rect[2], rect[3]);
      const [x, y, right, bottom] = [Math.max(0, Math.min(ax, bx)), Math.max(0, Math.min(ay, by)), Math.min(view.width, Math.max(ax, bx)), Math.min(view.height, Math.max(ay, by))];
      return right - x < 1 || bottom - y < 1 ? null : { x: x / view.width, y: y / view.height, width: (right - x) / view.width, height: (bottom - y) / view.height };
    };
    const out: PageExtras = { links: [], notes: [], fields: [] };
    const popups = new Set<string>();
    for (const a of (await page.getAnnotations({ intent: 'display' })) as Record<string, any>[]) {
      const box = Array.isArray(a.rect) ? boxOf(a.rect) : null;
      if (!box || out.links.length + out.notes.length + out.fields.length > 2000) continue;
      if (a.subtype === 'Link') {
        if (typeof a.url === 'string' && FOLLOWED.test(a.url)) out.links.push({ box, url: a.url });
        else if (a.dest) out.links.push({ box, to: a.dest as Target });
        else if (typeof a.action === 'string') out.links.push({ box, named: a.action });
      } else if (a.subtype === 'Widget') {
        if (a.hidden || a.pushButton) continue;
        const label = String(a.alternativeText || a.fieldName || '').trim();
        const value = Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : typeof a.fieldValue === 'string' ? a.fieldValue : '';
        const typed = a.fieldType === 'Tx' || a.fieldType === 'Ch';
        out.fields.push({ box, label: label.slice(0, 200), ...(typed && value && !a.hasAppearance ? { value: value.slice(0, 2000), size: Number(a.defaultAppearanceData?.fontSize) || 0 } : {}) });
      } else if (a.subtype !== 'Popup') {
        const words = String(a.contentsObj?.str ?? '').trim();
        const by = String(a.titleObj?.str ?? '').trim();
        // Free text is written on the page itself; the note would only say it again.
        if (!words || a.subtype === 'FreeText' || popups.has(words + box.x)) continue;
        popups.add(words + box.x);
        out.notes.push({ box, by: by.slice(0, 120), words: words.slice(0, 20_000), when: dayOf(a.modificationDate ?? a.creationDate), sign: !a.hasAppearance });
      }
    }
    return out;
  }

  /** Addresses that are only written out, as links: where no link of the file lies over them. */
  written(words: PageWords): { span: Span; url: string }[] {
    const out: { span: Span; url: string }[] = [];
    for (const m of words.text.matchAll(WRITTEN)) {
      // What ends the sentence, and a bracket that began before the address, are no part of it.
      let open = 0;
      for (const c of m[0]) open += c === '(' || c === '[' ? 1 : c === ')' || c === ']' ? -1 : 0;
      let end = m[0].length;
      for (; end; end -= 1) {
        const last = m[0][end - 1];
        if ((last === ')' || last === ']') && open < 0) open += 1;
        else if (!'.,;:!?\u2026'.includes(last)) break;
      }
      const url = m[0].slice(0, end);
      if (url.length < 11 || !URL.canParse(url)) continue;
      out.push({ span: { from: m.index, to: m.index + url.length }, url });
    }
    return out;
  }

  async follow(link: PageLink, from: number): Promise<{ url: string } | { place: ReaderPlace } | null> {
    if (link.url) return { url: link.url };
    if (link.to) {
      const place = await placeOf(this.open.pdf, link.to);
      return place && { place: { in: 'page', ...place } };
    }
    const page = link.named === 'NextPage' ? from + 1 : link.named === 'PrevPage' ? from - 1 : link.named === 'FirstPage' ? 1 : link.named === 'LastPage' ? this.count : 0;
    return page >= 1 && page <= this.count ? { place: { in: 'page', page } } : null;
  }

  async close(): Promise<void> {
    this.over.abort();
    this.words.clear();
    this.ready.clear();
    this.folds.clear();
    this.extras.clear();
    this.hits.clear();
    await this.open.close();
  }
}

const keyOf = (page: number, text: string, before = '', after = '', down = 0): string => `${page}|${down}|${text}|${before}|${after}`;
