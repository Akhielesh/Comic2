// The room the pages stand in: which of them are there, how large, which are drawn and how sharply, and where the person
// is. It works on the elements directly, so that a scroll or a pinch costs no React render. The pages' sizes are known
// before they are drawn, and whatever changes (the window, the zoom, a size that was not as expected) the words that were
// being read stay where they are.
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { hasWords, type PageWords } from '../../../services/reader/pdfLayout';
import type { ReaderMark, ReaderPlace, ReaderPosition, ReaderZoom } from '../../../services/reader/types';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import type { PageLink, PageNote, PageSize, PdfBook } from './pdfBook';
import { glyphsOf, wordsAlong } from './pdfGlyphs';
import { photosIn } from './pdfNight';
import { empty, PdfPage, type DrawnMark } from './pdfPage';
import { Ruler } from './pdfRuler';

/** One hundred percent is the size on paper: 72 points to the inch, 96 pixels to the inch. */
export const FULL = 96 / 72;
export const LEAST_ZOOM = 0.1;
export const MOST_ZOOM = 8;
/** A line of print wider than this is hard to follow, so "fit width" stops there on a very wide screen. */
const MOST_FIT = 1.7;
const NARROW = 560;

export type PagesAcross = 'auto' | 'one' | 'two';

export interface StageCalls {
  move(position: ReaderPosition): void;
  zoom(zoom: ReaderZoom): void;
  link(page: number, link: PageLink): void;
  note(note: { note: PageNote; at: HTMLElement }): void;
  /** The pages on the screen changed, or something over them. */
  changed(): void;
  failed(): void;
}

interface Row {
  pages: number[];
  top: number;
  height: number;
}
/** A point of a page that must stay under a point of the window. */
interface Anchor {
  page: number;
  /** Parts of the page as it stands, turned or not. */
  fx: number;
  fy: number;
  /** From the top left corner of the view. */
  x: number;
  y: number;
}
interface Drawing {
  page: number;
  what: 'base' | 'detail';
  task: RenderTask | null;
  dropped: boolean;
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

export class PdfStage {
  readonly ruler = new Ruler();
  readonly pages = new Map<number, PdfPage>();
  private sheet: HTMLDivElement;
  private sizes: PageSize[];
  private measured: Uint8Array;
  private left: Float64Array;
  private top: Float64Array;
  private wide: Float64Array;
  private high: Float64Array;
  private rowOf: Int32Array;
  private rows: Row[] = [];
  private view = { width: 0, height: 0, pad: 0, foot: 0 };
  private zoom: ReaderZoom;
  /** Pixels to a point, before a page that would not fit is made smaller. */
  private scale = 1;
  private across: PagesAcross = 'auto';
  private turned = 0;
  private night = false;
  private marks: readonly ReaderMark[] = [];
  private found = new Map<string, { page: number; from: number; to: number }[]>();
  private markTurn = 0;
  private drawing: Drawing | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private frame = 0;
  private lastTop = 0;
  private lastLeft = 0;
  private lastAt = 0;
  private movedAt = 0;
  private zoomedAt = 0;
  private speed = 0;
  private direction = 1;
  /** Where somebody asked to be; held through every change until they scroll themselves. */
  private aim: { place: Extract<ReaderPlace, { in: 'page' }>; show: boolean } | null = null;
  private self = false;
  private told = '';
  private toldAt = 0;
  private tell: ReturnType<typeof setTimeout> | undefined;
  private watch: ResizeObserver;
  private over = false;
  private kept = new Set<number>();
  /** Somebody's fingers are on the page: drawing waits. */
  holding = false;

  constructor(
    readonly host: HTMLElement,
    readonly book: PdfBook,
    private calls: StageCalls,
    first: { zoom: ReaderZoom; night: boolean; start?: ReaderPlace }
  ) {
    const n = book.count;
    this.sizes = new Array<PageSize>(n).fill(book.facts.size);
    this.measured = new Uint8Array(n);
    this.left = new Float64Array(n);
    this.top = new Float64Array(n);
    this.wide = new Float64Array(n);
    this.high = new Float64Array(n);
    this.rowOf = new Int32Array(n);
    this.zoom = first.zoom;
    this.night = first.night;
    this.sheet = document.createElement('div');
    this.sheet.className = 'relative mx-0 min-w-full';
    host.replaceChildren(this.sheet);
    if (first.start?.in === 'page') this.aim = { place: { ...first.start, page: clamp(first.start.page, 1, n) }, show: false };
    book.busy = () => this.drawing !== null || this.holding || performance.now() - this.movedAt < 200;
    host.addEventListener('scroll', this.onScroll, { passive: true });
    this.watch = new ResizeObserver(() => this.resized());
  }
  /** Once everybody who is told about it is there. */
  begin(): void {
    this.resized();
    this.watch.observe(this.host);
    void this.measure();
  }

  end(): void {
    this.over = true;
    clearTimeout(this.timer);
    clearTimeout(this.tell);
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    this.host.removeEventListener('scroll', this.onScroll);
    this.book.busy = () => false;
    if (this.drawing) {
      this.drawing.dropped = true;
      this.drawing.task?.cancel();
    }
    for (const page of this.pages.values()) page.end();
    this.pages.clear();
    this.host.replaceChildren();
  }

  /* ---------------------------------------------------------------------------------------------- sizes */

  /** The pages' real sizes, nearest first. Most files have one size, so this is seldom seen. */
  private async measure(): Promise<void> {
    const { count } = this.book;
    const start = this.aim?.place.page ?? 1;
    const order: number[] = [];
    for (let by = 0; by < count; by += 1) {
      if (start + by <= count) order.push(start + by);
      if (by && start - by >= 1) order.push(start - by);
    }
    for (let i = 0; i < order.length && !this.over; ) {
      const batch = order.slice(i, i + (i === 0 ? 6 : 48));
      i += batch.length;
      let other = false;
      await Promise.all(
        batch.map(async (number) => {
          try {
            if (this.learn(number, (await this.book.page(number)).getViewport({ scale: 1 }))) other = true;
          } catch {
            this.measured[number - 1] = 2;
          }
        })
      );
      if (this.over) return;
      if (other) this.relayout();
      while (i > 6 && this.book.busy() && !this.over) await new Promise((r) => setTimeout(r, 60));
    }
  }
  /** Notes the real size of a page. True when it is not the one the page stands in. */
  private learn(number: number, { width, height }: PageSize): boolean {
    const was = this.sizes[number - 1];
    this.measured[number - 1] = 1;
    if (!(width > 0 && height > 0) || (Math.abs(was.width - width) < 0.5 && Math.abs(was.height - height) < 0.5)) return false;
    this.sizes[number - 1] = { width: clamp(width, 1, 20_000), height: clamp(height, 1, 20_000) };
    return true;
  }
  size(number: number): PageSize {
    return this.sizes[number - 1];
  }
  private standing(number: number): PageSize {
    const s = this.sizes[number - 1];
    return this.turned % 2 ? { width: s.height, height: s.width } : s;
  }

  /* ---------------------------------------------------------------------------------------------- layout */

  private get room(): { gap: number; side: number; width: number; height: number } {
    const narrow = this.view.width < NARROW;
    const [gap, side] = narrow ? [8, 0] : [16, 24];
    return { gap, side, width: Math.max(40, this.view.width - 2 * side), height: Math.max(40, this.view.height - this.view.pad - this.view.foot - (narrow ? 0 : 2 * gap)) };
  }
  /** Two pages side by side when asked for, and by itself where whole pages leave room for the second one. */
  private get two(): boolean {
    if (this.across !== 'auto' || this.book.count < 2) return this.across === 'two' && this.book.count > 1;
    if (this.zoom !== 'page') return false;
    const { gap, width, height } = this.room;
    const s = this.usual();
    return (2 * s.width * height) / s.height + gap <= width && s.height >= s.width;
  }
  /** The size most pages have. */
  private usual(): PageSize {
    const seen = new Map<string, { size: PageSize; n: number }>();
    let best: PageSize = this.standing(1);
    let most = 0;
    for (let i = 1; i <= Math.min(this.book.count, 400); i += 1) {
      const size = this.standing(i);
      const key = `${Math.round(size.width / 4)}x${Math.round(size.height / 4)}`;
      const entry = seen.get(key) ?? { size, n: 0 };
      entry.n += 1;
      seen.set(key, entry);
      if (entry.n > most) [most, best] = [entry.n, entry.size];
    }
    return best;
  }

  private layout(): void {
    const { count, facts } = this.book;
    const { gap, side, width, height } = this.room;
    const two = this.two;
    const usual = this.usual();
    const wideOne = two ? 2 * usual.width : usual.width;
    const inner = width - (two ? gap / 2 : 0);
    this.scale =
      this.zoom === 'width' ? Math.min(inner / wideOne, MOST_FIT * FULL) : this.zoom === 'page' ? Math.min(inner / wideOne, height / usual.height) : clamp(this.zoom, LEAST_ZOOM, MOST_ZOOM) * FULL;
    // Edges on whole pixels of the screen: the drawing is then shown as it was drawn.
    const dots = window.devicePixelRatio || 1;
    const snap = (n: number): number => Math.round(n * dots) / dots;
    this.rows = [];
    let y = side ? gap : 0;
    let widest = 0;
    for (let i = 1; i <= count; ) {
      const pages = two && !(facts.cover && i === 1) && i < count ? [i, i + 1] : [i];
      i += pages.length;
      const all = pages.map((p) => this.standing(p));
      const across = all.reduce((sum, s) => sum + s.width, 0);
      const room = two && pages.length === 1 ? inner / 2 : inner;
      const tall = Math.max(...all.map((s) => s.height));
      const fits = this.zoom === 'width' ? room / across : this.zoom === 'page' ? Math.min(room / across, height / tall) : Infinity;
      const scale = Math.min(this.scale, fits);
      const row: Row = { pages, top: y, height: snap(tall * scale) };
      pages.forEach((p, k) => {
        this.wide[p - 1] = snap(all[k].width * scale);
        this.high[p - 1] = snap(all[k].height * scale);
        this.top[p - 1] = snap(y + (row.height - this.high[p - 1]) / 2);
        this.rowOf[p - 1] = this.rows.length;
      });
      const full = pages.reduce((sum, p) => sum + this.wide[p - 1], 0) + (pages.length - 1) * (gap / 2);
      widest = Math.max(widest, two && pages.length === 1 ? 2 * full + gap / 2 : full);
      this.rows.push(row);
      y += row.height + gap;
    }
    const sheetWide = Math.max(this.view.width, widest + 2 * side);
    for (const { pages } of this.rows) {
      const shown = facts.leftwards ? [...pages].reverse() : pages;
      const full = pages.reduce((sum, p) => sum + this.wide[p - 1], 0) + (pages.length - 1) * (gap / 2);
      let x = (sheetWide - full) / 2;
      // A cover stands where the second page of a pair does; the last page alone where the first one does.
      if (two && pages.length === 1) x = (pages[0] === 1) !== facts.leftwards ? sheetWide / 2 + gap / 4 : sheetWide / 2 - gap / 4 - full;
      for (const p of shown) {
        this.left[p - 1] = snap(x);
        x += this.wide[p - 1] + gap / 2;
      }
    }
    this.sheet.style.width = `${sheetWide}px`;
    this.sheet.style.height = `${y - gap + (side ? gap : 0)}px`;
    this.host.dataset.scale = String(Math.round((this.scaleOf(this.current()) / FULL) * 1000) / 1000);
    for (const [number, page] of this.pages) this.placePage(number, page);
  }
  private placePage(number: number, page: PdfPage): void {
    const i = number - 1;
    page.place(this.left[i], this.top[i], this.wide[i], this.high[i], this.turned, this.sizes[i]);
  }
  private scaleOf(number: number): number {
    return this.wide[number - 1] / this.standing(number).width || this.scale;
  }

  private anchorAt(x: number, y: number): Anchor {
    const at = this.host.scrollTop - this.view.pad + y;
    const row = this.rows[this.rowAt(at)];
    const sideways = this.host.scrollLeft + x;
    const page = row.pages.reduce((best, p) => (away(sideways, this.left[p - 1], this.wide[p - 1]) < away(sideways, this.left[best - 1], this.wide[best - 1]) ? p : best), row.pages[0]);
    const i = page - 1;
    return { page, fx: (sideways - this.left[i]) / this.wide[i], fy: (at - this.top[i]) / this.high[i], x, y };
  }
  private hold({ page, fx, fy, x, y }: Anchor): void {
    const i = page - 1;
    this.scrollTo(this.left[i] + fx * this.wide[i] - x, this.view.pad + this.top[i] + fy * this.high[i] - y);
  }
  private scrollTo(left: number, top: number): void {
    this.self = true;
    this.host.scrollLeft = left;
    this.host.scrollTop = top;
    this.lastTop = this.host.scrollTop;
    this.lastLeft = this.host.scrollLeft;
  }
  /** The row at a height of the sheet, or the one before it. */
  private rowAt(y: number): number {
    let [low, high] = [0, this.rows.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.rows[middle].top <= y) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  private relayout(anchor?: Anchor): void {
    if (this.over || !this.view.width) return;
    const keep = anchor ?? (this.rows.length && !this.aim ? this.anchorAt(this.view.width / 2, this.view.pad + 1) : null);
    this.layout();
    if (this.aim) this.toAim(false);
    else if (keep) this.hold(keep);
    this.look();
  }
  private resized(): void {
    if (this.over) return;
    const style = getComputedStyle(this.host);
    const next = { width: this.host.clientWidth, height: this.host.clientHeight, pad: parseFloat(style.paddingTop) || 0, foot: parseFloat(style.paddingBottom) || 0 };
    const was = this.view;
    if (!next.width || (next.width === was.width && next.height === was.height && next.pad === was.pad && next.foot === was.foot)) return;
    const keep = this.rows.length && !this.aim ? this.anchorAt(was.width / 2, was.pad + 1) : undefined;
    this.view = next;
    if (keep) [keep.x, keep.y] = [next.width / 2, next.pad + 1];
    this.zoomedAt = performance.now();
    this.relayout(keep);
  }

  /* ---------------------------------------------------------------------------------------------- where the person is */

  /** The page that takes up most of the view; one that was asked for wins among equals. */
  private current(): number {
    const from = this.host.scrollTop;
    const to = from + this.view.height - this.view.pad;
    let best = this.aim?.place.page ?? 1;
    let most = -1;
    for (let r = this.rowAt(from); r < this.rows.length && this.rows[r].top < to; r += 1) {
      for (const p of this.rows[r].pages) {
        const seen = Math.min(to, this.top[p - 1] + this.high[p - 1]) - Math.max(from, this.top[p - 1]);
        if (seen > most + 1 || (p === this.aim?.place.page && seen >= most - 1)) [most, best] = [seen, p];
      }
    }
    return best;
  }
  position(): ReaderPosition {
    const page = this.current();
    const i = page - 1;
    const above = this.host.scrollTop - this.top[i];
    // A few pixels of the page before are still its start; a page that is turned is only kept as itself.
    const down = this.turned || above <= 24 ? 0 : Math.round(clamp(above / this.high[i], 0, 0.99) * 1000) / 1000;
    const most = this.host.scrollHeight - this.host.clientHeight;
    return {
      place: down ? { in: 'page', page, down } : { in: 'page', page },
      percent: most > 1 ? Math.round(clamp((this.host.scrollTop / most) * 100, 0, 100) * 10) / 10 : 100,
      label: `${this.book.name(page)} of ${this.book.count.toLocaleString()}`,
      step: i
    };
  }
  private say(): void {
    const send = (): void => {
      if (this.over || !this.view.width) return;
      this.toldAt = performance.now();
      const now = this.position();
      const key = JSON.stringify(now);
      if (key === this.told) return;
      this.told = key;
      this.calls.move(now);
    };
    clearTimeout(this.tell);
    const since = performance.now() - this.toldAt;
    if (since > 180) send();
    else this.tell = setTimeout(send, 180 - since);
  }

  private onScroll = (): void => {
    const now = performance.now();
    const { scrollTop, scrollLeft } = this.host;
    const by = scrollTop - this.lastTop;
    if (this.self && by === 0 && scrollLeft === this.lastLeft) {
      this.self = false;
      return;
    }
    this.self = false;
    this.aim = null;
    if (by) this.direction = Math.sign(by);
    this.speed = now - this.lastAt < 200 ? Math.abs(by) / Math.max(1, now - this.lastAt) : 0;
    this.lastTop = scrollTop;
    this.lastLeft = scrollLeft;
    this.lastAt = this.movedAt = now;
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.look();
    });
  };

  /** Goes to a place. `show` puts it well inside the view and moves nothing when it is there already. */
  goTo(place: ReaderPlace, { smooth = false, show = false }: { smooth?: boolean; show?: boolean } = {}): void {
    if (place.in !== 'page') return;
    this.aim = { place: { ...place, page: clamp(Math.round(place.page), 1, this.book.count) }, show };
    this.toAim(smooth && !prefersReducedMotion());
    this.look();
    this.say();
  }
  private toAim(smooth: boolean): void {
    const { aim } = this;
    if (!aim || !this.rows.length) return;
    const { page, down = 0 } = aim.place;
    const i = page - 1;
    const { side, gap } = this.room;
    const height = this.view.height - this.view.pad;
    // Down the upright page is sideways on a page that is turned.
    const part = this.turned === 0 ? down : this.turned === 2 ? 1 - down : 0;
    const y = this.top[i] + part * this.high[i];
    const now = this.host.scrollTop;
    let to = down ? y - (side ? 12 : 6) : this.top[i] - (side ? gap : 0);
    if (aim.show && part) {
      if (y > now + 0.12 * height && y < now + 0.8 * height) to = now;
      else to = y - 0.3 * height;
    }
    const wide = this.wide[i] > this.view.width;
    const { scrollLeft } = this.host;
    const seen = scrollLeft < this.left[i] + this.wide[i] - 40 && scrollLeft + this.view.width > this.left[i] + 40;
    const across = !wide ? Math.max(0, this.left[i] + this.wide[i] / 2 - this.view.width / 2) : seen ? scrollLeft : this.left[i];
    if (smooth && Math.abs(to - now) < 3 * height) {
      this.self = false;
      const { aim: kept } = this;
      this.host.scrollTo({ left: across, top: to, behavior: 'smooth' });
      // The scroll that follows is ours, not the person's.
      const until = performance.now() + 900;
      const back = (): void => {
        if (this.over || performance.now() > until || Math.abs(this.host.scrollTop - to) < 2) return;
        this.aim ??= kept;
        requestAnimationFrame(back);
      };
      requestAnimationFrame(back);
      return;
    }
    this.scrollTo(across, to);
  }
  /** Brings a box of a page into the view sideways, for a hit on a page that is wider than it. */
  reveal(rect: DOMRect): void {
    const area = this.host.getBoundingClientRect();
    if (this.host.scrollWidth <= this.view.width + 1) return;
    if (rect.left < area.left + 16) this.scrollTo(this.host.scrollLeft + rect.left - area.left - 48, this.host.scrollTop);
    else if (rect.right > area.right - 16) this.scrollTo(this.host.scrollLeft + Math.min(rect.right - area.right + 48, rect.left - area.left - 48), this.host.scrollTop);
  }

  /* ---------------------------------------------------------------------------------------------- zoom, turning, two pages */

  get zoomNow(): ReaderZoom {
    return this.zoom;
  }
  /** What the page in view is drawn at, 1 for its size on paper. */
  get shownAt(): number {
    return this.scaleOf(this.current()) / FULL;
  }
  /** What "fit width" comes to now, for a page of the usual size. */
  get fitWidth(): number {
    return Math.min(this.room.width / this.usual().width, MOST_FIT * FULL) / FULL;
  }
  setZoom(zoom: ReaderZoom): void {
    if (zoom === this.zoom) return;
    // Buttons grow the page about the middle of what is read; "fit" keeps the line at the top.
    const middle = typeof zoom === 'number' ? this.anchorAt(this.view.width / 2, this.view.pad + (this.view.height - this.view.pad) * 0.3) : undefined;
    this.zoom = zoom;
    this.zoomedAt = performance.now();
    if (middle) this.aim = null;
    this.relayout(middle);
    this.say();
  }
  /** Follows two fingers or a wheel: what is under the point stays under it. Told to the rest once it is over. */
  zoomAt(scale: number, x: number, y: number, held?: Anchor): void {
    const anchor = held ? { ...held, x, y } : this.anchorAt(x, y);
    const next = clamp(scale, LEAST_ZOOM, MOST_ZOOM);
    this.zoom = next;
    this.zoomedAt = performance.now();
    this.aim = null;
    this.relayout(anchor);
  }
  pointUnder(x: number, y: number): Anchor {
    return this.anchorAt(x, y);
  }
  /** After a gesture: near enough to "fit width" becomes that, so the page keeps fitting when the window changes. */
  zoomSettled(): void {
    if (typeof this.zoom === 'number') {
      if (!this.two && Math.abs(this.zoom / this.fitWidth - 1) < 0.04) {
        const keep = this.anchorAt(this.view.width / 2, this.view.pad + 1);
        this.zoom = 'width';
        this.relayout(keep);
      } else this.zoom = Math.round(this.zoom * 1000) / 1000;
    }
    this.calls.zoom(this.zoom);
    this.say();
  }

  setAcross(across: PagesAcross): void {
    if (across === this.across) return;
    this.reform(() => (this.across = across));
  }
  get acrossNow(): 'one' | 'two' {
    return this.two ? 'two' : 'one';
  }
  turn(by: 1 | -1): void {
    this.reform(() => (this.turned = (this.turned + by + 4) % 4));
  }
  private reform(change: () => void): void {
    const { place } = this.position();
    change();
    this.aim = { place: place as Extract<ReaderPlace, { in: 'page' }>, show: false };
    this.zoomedAt = performance.now() - 200;
    this.relayout();
    this.say();
  }

  setNight(night: boolean): void {
    if (night === this.night) return;
    this.night = night;
    for (const page of this.pages.values()) {
      page.setNight(night);
      if (night) void this.photos(page);
    }
  }
  private async photos(page: PdfPage): Promise<void> {
    if (!this.night || !page.base) return;
    const { base } = page;
    try {
      const source = await this.book.page(page.number);
      const found = photosIn(source, base, page.detail, (base.turn - (this.turnOf.get(source) ?? base.turn) + 4) % 4);
      if (this.night && page.base === base) page.showPhotos(found);
    } catch {
      // Without them the page is only darker.
    }
  }

  /* ---------------------------------------------------------------------------------------------- marks */

  setMarks(marks: readonly ReaderMark[]): void {
    this.marks = marks;
    const turn = (this.markTurn += 1);
    const known = new Map<string, { page: number; from: number; to: number }[]>();
    const missing: { mark: ReaderMark; key: string }[] = [];
    for (const mark of marks) {
      const key = markKey(mark);
      const at = this.found.get(key);
      if (at) known.set(key, at);
      else missing.push({ mark, key });
    }
    this.found = known;
    this.paintMarks();
    if (!missing.length) return;
    // Those near the person first; the rest of a long file's marks when there is nothing else to do.
    const here = this.current();
    const far = ({ mark }: { mark: ReaderMark }): number => (mark.passage.from.in === 'page' ? Math.abs(mark.passage.from.page - here) : 1e9);
    missing.sort((a, b) => far(a) - far(b));
    void (async () => {
      let painted = performance.now();
      for (const [i, item] of missing.entries()) {
        while (i > 60 && this.book.busy() && this.markTurn === turn && !this.over) await new Promise((r) => setTimeout(r, 80));
        if (this.markTurn !== turn || this.over) return;
        const at = await this.book.whereIs(item.mark.passage).catch(() => []);
        if (this.markTurn !== turn || this.over) return;
        known.set(item.key, at.map(({ page, span }) => ({ page, ...span })));
        if (performance.now() - painted > 50) {
          this.paintMarks();
          painted = performance.now();
        }
      }
      this.paintMarks();
    })();
  }
  /** Is this place one that a mark or a hit begins at? Then it is shown, not scrolled to the top. */
  isMarked(place: ReaderPlace): boolean {
    if (place.in !== 'page' || !place.down) return false;
    return this.marks.some(({ passage: { from } }) => from.in === 'page' && from.page === place.page && Math.abs((from.down ?? 0) - place.down!) < 0.002);
  }
  private paintMarks(only?: PdfPage): void {
    const byPage = new Map<number, DrawnMark[]>();
    for (const mark of this.marks)
      for (const at of this.found.get(markKey(mark)) ?? []) {
        const page = this.pages.get(at.page);
        if (!page?.words || (only && page !== only)) continue;
        const list = byPage.get(at.page) ?? [];
        list.push({ mark, strips: this.ruler.strips(page.words, at) });
        byPage.set(at.page, list);
      }
    for (const [number, page] of this.pages) {
      if (only && page !== only) continue;
      const list = byPage.get(number) ?? [];
      const key = JSON.stringify(list.map(({ mark }) => [mark.id, mark.as, mark.hue, mark.noted, markKey(mark)]));
      if (this.painted.get(page) === key) continue;
      this.painted.set(page, key);
      page.setMarks(list);
    }
    const now = this.marks.find((m) => m.as === 'current-hit');
    if (now && !only && markKey(now) !== this.shownHit) {
      const at = this.found.get(markKey(now))?.[0];
      const page = at && this.pages.get(at.page);
      if (page?.words && at) {
        this.shownHit = markKey(now);
        const strip = this.ruler.strips(page.words, at)[0];
        if (strip) this.reveal(page.rectOf(strip));
      }
    } else if (!now) this.shownHit = '';
  }
  private shownHit = '';
  private painted = new WeakMap<PdfPage, string>();

  /* ---------------------------------------------------------------------------------------------- which pages are there */

  /** Pages that hold an end of what is marked stay, however far away the person scrolls. */
  keep(pages: Iterable<number>): void {
    this.kept = new Set(pages);
    this.look();
  }

  private look(): void {
    if (this.over || !this.view.width) return;
    const { scrollTop } = this.host;
    const height = this.view.height - this.view.pad;
    const [from, to] = [scrollTop - (this.direction < 0 ? 1.5 : 0.75) * height, scrollTop + height + (this.direction > 0 ? 1.5 : 0.75) * height];
    const wanted = new Set<number>(this.kept);
    for (let r = this.rowAt(Math.max(0, from)); r < this.rows.length && this.rows[r].top < to && wanted.size < 60; r += 1) for (const p of this.rows[r].pages) wanted.add(p);
    let changed = false;
    for (const [number, page] of this.pages) {
      if (wanted.has(number)) continue;
      page.end();
      this.pages.delete(number);
      this.tidy(number);
      changed = true;
    }
    for (const number of [...wanted].sort((a, b) => a - b)) {
      if (this.pages.has(number)) continue;
      const page = new PdfPage(number, `${this.book.name(number)} of ${this.book.count.toLocaleString()}`, { link: this.calls.link, note: (_n, note, at) => this.calls.note({ note, at }) });
      page.setNight(this.night);
      this.placePage(number, page);
      this.pages.set(number, page);
      let next: HTMLElement | null = null;
      for (let n = number + 1, k = 0; n <= this.book.count && k < this.pages.size + 60 && !next; n += 1, k += 1) next = this.pages.get(n)?.el ?? null;
      this.sheet.insertBefore(page.el, next ?? this.after(number));
      if (this.measured[number - 1] === 2) page.say(DAMAGED);
      changed = true;
    }
    if (changed) {
      this.book.hold(this.pages.keys());
      this.calls.changed();
    }
    this.say();
    this.pump();
  }
  /** The next page that is there, wherever it is: kept pages can be far away. */
  private after(number: number): HTMLElement | null {
    let best = Infinity;
    for (const n of this.pages.keys()) if (n > number && n < best) best = n;
    return this.pages.get(best)?.el ?? null;
  }
  private tidy(number: number): void {
    void this.book
      .page(number)
      .then((p) => !this.over && !this.pages.has(number) && p.cleanup())
      .catch(() => undefined);
  }

  private seen(number: number, margin = 0): number {
    const { scrollTop } = this.host;
    const height = this.view.height - this.view.pad;
    return Math.min(scrollTop + height + margin, this.top[number - 1] + this.high[number - 1]) - Math.max(scrollTop - margin, this.top[number - 1]);
  }

  /* ---------------------------------------------------------------------------------------------- drawing */

  private get dots(): number {
    return Math.min(3, window.devicePixelRatio || 1);
  }
  /** Pixels to a CSS pixel that the whole page can be drawn with. */
  private sharpness(number: number): number {
    const [w, h] = [this.wide[number - 1], this.high[number - 1]];
    return Math.min(this.dots, Math.sqrt(this.book.caps.canvasPixels / 2 / (w * h)), 8000 / w, 8000 / h);
  }
  private get pixels(): number {
    let sum = 0;
    for (const p of this.pages.values()) sum += area(p.base?.canvas) + area(p.detail?.canvas);
    return sum;
  }

  /** How many screens go by in a second. */
  private get pace(): number {
    return performance.now() - this.movedAt > 90 ? 0 : (this.speed * 1000) / this.view.height;
  }
  private next(): { page: PdfPage; what: 'base' | 'detail' } | null {
    const now = performance.now();
    const settled = !this.holding && now - this.zoomedAt > 160;
    const still = now - this.movedAt > 90;
    const views = this.pace;
    const flying = views > 7;
    if (flying) return null;
    const middle = this.host.scrollTop + (this.view.height - this.view.pad) / 2;
    const near = [...this.pages.values()].filter((p) => !p.failed && this.measured[p.number - 1] !== 2).map((page) => ({ page, seen: this.seen(page.number), far: Math.abs(this.top[page.number - 1] + this.high[page.number - 1] / 2 - middle) }));
    const inView = near.filter((n) => n.seen > 0).sort((a, b) => a.far - b.far);
    for (const { page } of inView) if (!page.base) return { page, what: 'base' };
    if (settled)
      for (const { page } of inView) {
        const want = this.sharpness(page.number);
        const { base } = page;
        if (base && (still || base.scale >= 0.99 * want) && (base.turn !== this.turned || Math.abs((base.canvas.width / this.wide[page.number - 1]) / want - 1) > 0.02)) return { page, what: 'base' };
      }
    if (settled && still)
      for (const { page } of inView) if (this.wantsDetail(page)) return { page, what: 'detail' };
    if (!settled || views > 4) return null;
    // The next pages, while nobody is waiting for anything; on the move only those that are coming.
    const { drawnPages, canvasPixels } = this.book.caps;
    let drawn = 0;
    for (const n of near) if (n.page.base) drawn += 1;
    const ahead = near.filter((n) => n.seen <= 0 && !n.page.base && this.seen(n.page.number, this.view.height * 1.5) > 0 && (still || (this.top[n.page.number - 1] - this.host.scrollTop) * this.direction > 0)).sort((a, b) => a.far - b.far || (b.page.number - a.page.number) * this.direction);
    const size = (p: PdfPage): number => this.wide[p.number - 1] * this.high[p.number - 1] * this.sharpness(p.number) ** 2;
    if (ahead.length && drawn < drawnPages && this.pixels + size(ahead[0].page) < 2 * canvasPixels) return { page: ahead[0].page, what: 'base' };
    return null;
  }

  /** The part of a page in view, in parts of the page as it stands. */
  private partInView(number: number): { x: number; y: number; width: number; height: number } {
    const i = number - 1;
    const { scrollLeft, scrollTop } = this.host;
    const height = this.view.height - this.view.pad;
    const x0 = clamp((scrollLeft - this.left[i]) / this.wide[i], 0, 1);
    const x1 = clamp((scrollLeft + this.view.width - this.left[i]) / this.wide[i], 0, 1);
    const y0 = clamp((scrollTop - this.view.pad - this.top[i]) / this.high[i], 0, 1);
    const y1 = clamp((scrollTop + height - this.top[i]) / this.high[i], 0, 1);
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
  private wantsDetail(page: PdfPage): boolean {
    const i = page.number - 1;
    if (this.sharpness(page.number) > 0.97 * this.dots) {
      page.dropDetail();
      return false;
    }
    const see = this.partInView(page.number);
    if (see.width * this.wide[i] < 8 || see.height * this.high[i] < 8) return false;
    const d = page.detail;
    return !d || d.turn !== this.turned || Math.abs(d.canvas.width / (d.width * this.wide[i]) / this.dots - 1) > 0.02 || d.x > see.x + 1e-4 || d.y > see.y + 1e-4 || d.x + d.width < see.x + see.width - 1e-4 || d.y + d.height < see.y + see.height - 1e-4;
  }

  /** Starts the next drawing, or looks again in a moment. One at a time: two would only wait for each other. */
  private pump(): void {
    clearTimeout(this.timer);
    if (this.over) return;
    if (this.drawing) {
      const page = this.pages.get(this.drawing.page);
      const waiting = [...this.pages.values()].some((p) => !p.base && !p.failed && p.number !== this.drawing?.page && this.seen(p.number) > 0);
      const stale = !page || (this.seen(this.drawing.page) <= 0 && waiting) || (this.drawing.what === 'detail' && waiting);
      if (stale) this.stop();
      return;
    }
    const next = this.next();
    if (next) void this.draw(next.page, next.what);
    else if (performance.now() - Math.max(this.movedAt, this.zoomedAt) < 400) this.timer = setTimeout(() => this.pump(), 60);
  }
  private stop(): void {
    if (!this.drawing) return;
    this.drawing.dropped = true;
    this.drawing.task?.cancel();
    this.drawing = null;
    this.timer = setTimeout(() => this.pump(), 0);
  }

  private async draw(page: PdfPage, what: 'base' | 'detail'): Promise<void> {
    const drawing: Drawing = { page: page.number, what, task: null, dropped: false };
    this.drawing = drawing;
    const i = page.number - 1;
    const canvas = document.createElement('canvas');
    let shown = false;
    try {
      const source = await this.book.page(page.number);
      if (drawing.dropped) return;
      // Never drawn into the wrong shape: a page whose size was not known yet takes its place first.
      if (this.learn(page.number, source.getViewport({ scale: 1 }))) {
        this.relayout();
        if (drawing.dropped) return;
      }
      const [wide, high, turn] = [this.wide[i], this.high[i], this.turned];
      const rotation = (source.rotate + 90 * turn) % 360;
      const { AnnotationMode } = this.book.open.pdfjs;
      if (what === 'base') {
        // A page that flies past is drawn with fewer dots, sooner, and again when it stands still.
        const sharp = this.sharpness(page.number) * (this.pace > 1.5 && this.dots > 1.25 && !page.base ? 0.6 : 1);
        canvas.width = Math.max(1, Math.round(wide * sharp));
        canvas.height = Math.max(1, Math.round(high * sharp));
        const viewport = source.getViewport({ scale: canvas.width / this.standing(page.number).width, rotation });
        // The first drawing is watched as it grows; a sharper one takes its place when it is whole.
        if (!page.base) {
          page.showBase(canvas, sharp);
          shown = true;
        }
        drawing.task = source.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE, recordImages: true });
        drawing.task.onContinue = this.patient(drawing);
        await drawing.task.promise;
        if (drawing.dropped) return;
        this.turnOf.set(source, this.turnOf.get(source) ?? turn);
        if (!shown) page.showBase(canvas, sharp);
        shown = true;
      } else {
        const see = this.partInView(page.number);
        const { dots } = this;
        // Some room around it, so a small scroll does not ask for the next one.
        const most = this.book.caps.canvasPixels / 2;
        const spare = clamp((most / (see.width * wide * see.height * high * dots * dots) - 1) / 2, 0, 0.5);
        const x0 = Math.max(0, see.x - see.width * spare * 0.5);
        const y0 = Math.max(0, see.y - see.height * spare);
        const x1 = Math.min(1, see.x + see.width * (1 + spare * 0.5));
        const y1 = Math.min(1, see.y + see.height * (1 + spare));
        const k = Math.min(dots, Math.sqrt(most / ((x1 - x0) * wide * (y1 - y0) * high)));
        const [px, py] = [Math.floor(x0 * wide * k), Math.floor(y0 * high * k)];
        canvas.width = Math.max(1, Math.ceil(x1 * wide * k) - px);
        canvas.height = Math.max(1, Math.ceil(y1 * high * k) - py);
        const viewport = source.getViewport({ scale: (wide * k) / this.standing(page.number).width, rotation });
        drawing.task = source.render({ canvas, viewport, transform: [1, 0, 0, 1, -px, -py], annotationMode: AnnotationMode.ENABLE });
        drawing.task.onContinue = this.patient(drawing);
        await drawing.task.promise;
        if (drawing.dropped || turn !== this.turned) return;
        page.showDetail(canvas, { scale: k, x: px / (wide * k), y: py / (high * k), width: canvas.width / (wide * k), height: canvas.height / (high * k) });
        shown = true;
      }
      if (this.night) void this.photos(page);
      if (!page.dressed) void this.dress(page);
    } catch {
      if (!drawing.dropped && !this.over && what === 'base') {
        page.failed = true;
        page.dropBase();
        page.say(DAMAGED);
        if (!this.book.open.open) this.calls.failed();
        void this.dress(page);
      }
    } finally {
      if (drawing.dropped && shown && page.base?.canvas === canvas) page.dropBase();
      if (!shown) empty(canvas);
      if (this.drawing === drawing) {
        this.drawing = null;
        this.spare();
        this.pump();
      }
    }
  }
  /** For each page how it stood when its pictures' places were noted. */
  private turnOf = new WeakMap<object, number>();
  /** Between two pieces of a drawing: not while fingers move the page. */
  private patient(drawing: Drawing) {
    return (go: () => void): void => {
      const step = (): void => {
        if (drawing.dropped) return;
        if (this.holding) setTimeout(step, 80);
        else go();
      };
      step();
    };
  }
  /** Lets go of drawings that are far away, the farthest first. */
  private spare(): void {
    const { drawnPages, canvasPixels } = this.book.caps;
    const middle = this.host.scrollTop + this.view.height / 2;
    const away = [...this.pages.values()].filter((p) => p.base && this.seen(p.number) <= 0).sort((a, b) => Math.abs(this.top[b.number - 1] - middle) - Math.abs(this.top[a.number - 1] - middle));
    let drawn = [...this.pages.values()].filter((p) => p.base).length;
    for (const page of away) {
      if (drawn <= drawnPages && this.pixels <= 2 * canvasPixels) return;
      page.dropBase();
      drawn -= 1;
    }
  }

  /** What lies over a drawn page: its letters, links, notes, fields and marks. */
  private async dress(page: PdfPage): Promise<void> {
    page.dressed = true;
    const [words, extras, source] = await Promise.all([this.book.wordsOf(page.number), this.book.extrasOf(page.number), this.book.page(page.number).catch(() => null)]);
    if (this.over || !this.pages.has(page.number) || this.pages.get(page.number) !== page) return;
    if (words) {
      if (source) this.ruler.arrived(fontsOf(source, words));
      page.setWords(words, this.ruler);
    }
    const written = words ? this.book.written(words).map(({ span, url }) => ({ link: { box: { x: 0, y: 0, width: 0, height: 0 }, url }, strips: this.ruler.strips(words, span) })) : [];
    page.setExtras(extras, written);
    this.painted.delete(page);
    this.paintMarks(page);
    this.paintMarks();
    this.calls.changed();
    if (words && source && words.pieces.some((p) => this.ruler.inDoubt(p))) void this.measureLetters(page, source, words);
  }
  /** On a page whose words were only measured with a font like the file's: where they really stand. */
  private async measureLetters(page: PdfPage, source: PDFPageProxy, words: PageWords): Promise<void> {
    const there = (): boolean => !this.over && this.pages.get(page.number) === page;
    while (there() && this.book.busy()) await new Promise((r) => setTimeout(r, 80));
    if (!there()) return;
    const glyphs = await glyphsOf(source, this.book.open.pdfjs.OPS as unknown as Record<string, number>).catch(() => []);
    if (!there() || !glyphs.length) return;
    this.ruler.tell(wordsAlong(words.pieces.filter((p) => this.ruler.inDoubt(p)), glyphs));
    this.painted.delete(page);
    this.paintMarks(page);
    this.calls.changed();
  }

  /* ---------------------------------------------------------------------------------------------- pointing */

  /** The page under a point of the window, or the nearest one, and the point on it. */
  pageAt(clientX: number, clientY: number, onlyInside = false): { page: PdfPage; words: PageWords | null; x: number; y: number; inside: boolean } | null {
    const area = this.host.getBoundingClientRect();
    const [x, y] = [clientX - area.left, clientY - area.top];
    const { page: number, fx, fy } = this.anchorAt(clamp(x, 0, this.view.width), clamp(y, 0, this.view.height));
    const page = this.pages.get(number);
    const inside = fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1;
    if (!page || (onlyInside && !inside)) return null;
    return { page, words: page.words && hasWords(page.words) ? page.words : null, ...page.pointAt(clientX, clientY), inside };
  }
}

const DAMAGED = 'This page is damaged and cannot be shown. The other pages are not affected.';
const away = (x: number, from: number, length: number): number => Math.max(0, from - x, x - from - length);
const area = (canvas?: HTMLCanvasElement): number => (canvas ? canvas.width * canvas.height : 0);
const markKey = ({ passage: { from, text, before, after } }: ReaderMark): string => `${from.in === 'page' ? `${from.page}:${from.down ?? 0}` : ''}|${text}|${before ?? ''}|${after ?? ''}`;

/** The fonts of the file that are ready to be used by the page itself. */
const fontsOf = (source: { commonObjs: { has(name: string): boolean; get(name: string): unknown } }, words: PageWords): string[] => {
  const out: string[] = [];
  for (const name of new Set(words.pieces.map((p) => p.font))) {
    try {
      const font = source.commonObjs.has(name) ? (source.commonObjs.get(name) as { missingFile?: boolean; loadedName?: string } | null) : null;
      if (font && !font.missingFile && font.loadedName === name) out.push(name);
    } catch {
      // It has not come yet.
    }
  }
  return out;
};
