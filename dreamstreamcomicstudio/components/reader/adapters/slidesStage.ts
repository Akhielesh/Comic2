// The slides under each other, each in a box that has its size from the start, so nothing moves when they are drawn. Only
// those near the view are; the others are a box with their title. The sizes are three CSS variables on the element around
// them, so making them larger costs one change, however many there are.
import { cn } from '../../../lib/utils';
import type { ReaderMark, ReaderPassage, ReaderPlace, ReaderPosition, ReaderZoom } from '../../../services/reader/types';
import { FOCUS_RING, HUE_MARK, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL } from '../../chat/studioDesign';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import type { SlideBook } from './slidesBook';
import { drawSlide, type DrawnSlide, type Follow } from './slidesDraw';
import { putFilms } from './slidesFilms';
import { aroundOf, boxesOf, cleanWords, markedIn, nthOf, per, placeAll, wordsIn, type DrawnWords } from './slidesWords';

const el = (className: string, tag: 'div' | 'section' | 'p' | 'button' | 'span' | 'h3' = 'div'): HTMLElement => {
  const out = document.createElement(tag);
  out.className = className;
  return out;
};
/** Whether some of a mark is on this slide. */
const reaches = ({ passage: { from, to } }: ReaderMark, slide: number): boolean => from.in === 'slide' && from.slide <= slide && (to?.in === 'slide' ? to.slide : from.slide) >= slide;
const twoFrames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
const LAYER = 'pointer-events-none absolute inset-0';
/** Lines of notes shown before "Show all". */
const NOTES_CLAMP = 'line-clamp-5';
/** Room under a slide that fits the view, so that its notes are seen to go on there. */
const PEEK = 44;
/** Less than the room between two slides. */
const LEAD = 28;
const MOVE_MS = 120;

export interface Frame {
  readonly number: number;
  readonly section: HTMLElement;
  readonly box: HTMLElement;
  readonly paper: HTMLElement;
  readonly over: HTMLElement;
  readonly plays: HTMLElement;
  readonly blank: HTMLElement;
  readonly said: HTMLElement;
  readonly notes: HTMLElement | null;
  readonly notesOver: HTMLElement | null;
  drawn: DrawnSlide | null;
  drawing: AbortController | null;
  words: DrawnWords | null;
  notesWords: DrawnWords | null;
}
interface StageCalls {
  move(position: ReaderPosition): void;
  zoom(zoom: ReaderZoom): void;
  link(to: Follow): void;
  mark(id: string): void;
  select(): void;
}
/** A spot of a slide under a finger or a pointer. */
export interface Held {
  frame: Frame;
  fx: number;
  fy: number;
}

const markLook = ({ as, hue }: ReaderMark): string => {
  const round = 'rounded-[var(--ds-radius-sm)]';
  if (as === 'highlight') return cn(round, HUE_MARK.dot[Math.min(7, Math.max(1, hue ?? 3)) - 1], 'opacity-35');
  if (as === 'hit') return cn(round, HUE_MARK.dot[3], 'opacity-35');
  if (as === 'current-hit') return cn(round, 'outline outline-2 outline-offset-1 outline-current', HUE_MARK.dot[3], 'opacity-45');
  return cn(round, 'border-b-2 border-current bg-[color:color-mix(in_srgb,currentColor_14%,transparent)]');
};
export class SlideStage {
  readonly frames: Frame[] = [];
  readonly inner: HTMLElement;
  zoomNow: ReaderZoom;
  shownAt = 1;
  /** A finger or a wheel is making it larger just now: nothing new is drawn. */
  holding = false;
  private marks: readonly ReaderMark[] = [];
  private near = new Set<Frame>();
  private seer: IntersectionObserver | null = null;
  private sizer: ResizeObserver | null = null;
  private busy = false;
  private over = false;
  private asked: { number: number; top: number; smooth?: boolean } | null = null;
  private told = 0;
  private telling: ReturnType<typeof setTimeout> | undefined;
  private pumping: ReturnType<typeof setTimeout> | undefined;
  private lastTop = 0;
  private lastMove = 0;
  private fast = false;
  private view = { width: 0, height: 0, pad: 0 };

  constructor(
    readonly host: HTMLElement,
    readonly book: SlideBook,
    private calls: StageCalls,
    start: { zoom: ReaderZoom; place?: ReaderPlace }
  ) {
    this.zoomNow = start.zoom;
    this.inner = el('mx-auto w-max min-w-full px-[var(--slide-side)] pb-6 pt-[var(--slide-side)]');
    this.inner.style.setProperty('--slide-w', `${book.deck.width}px`);
    for (const slide of book.deck.slides) this.frames.push(this.frameOf(slide.number));
    this.inner.append(...this.frames.map((f) => f.section));
    if (book.left.length) {
      const left = el(cn('mx-auto mt-6 max-w-[var(--slide-w)]', WIDGET_CAPTION), 'p');
      left.textContent = `In the file, and not shown here: ${book.left.join(', ')}.`;
      this.inner.append(left);
    }
    host.replaceChildren(this.inner);
    this.lay();
    this.place = start.place?.in === 'slide' ? start.place.slide : 1;
  }
  private place: number;

  begin(): void {
    const { host } = this;
    host.addEventListener('scroll', this.onScroll, { passive: true });
    host.addEventListener('click', this.onClick);
    host.addEventListener('pointermove', this.onHover, { passive: true });
    document.addEventListener('selectionchange', this.onSelection);
    document.addEventListener('copy', this.onCopy);
    if (typeof ResizeObserver !== 'undefined') {
      this.sizer = new ResizeObserver(() => this.resized());
      this.sizer.observe(host);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.seer = new IntersectionObserver(
        (seen) => {
          for (const { target, isIntersecting } of seen) {
            const frame = this.frames[Number((target as HTMLElement).dataset.slide) - 1];
            if (isIntersecting) this.near.add(frame);
            else this.near.delete(frame);
          }
          this.pump();
        },
        { root: host, rootMargin: this.book.small ? '60% 0px' : '110% 0px' }
      );
      for (const f of this.frames) this.seer.observe(f.section);
    } else this.near = new Set(this.frames.slice(0, 3));
    this.goTo(this.place);
    this.tell(true);
  }
  end(): void {
    this.over = true;
    const { host } = this;
    host.removeEventListener('scroll', this.onScroll);
    host.removeEventListener('click', this.onClick);
    host.removeEventListener('pointermove', this.onHover);
    document.removeEventListener('selectionchange', this.onSelection);
    document.removeEventListener('copy', this.onCopy);
    this.sizer?.disconnect();
    this.seer?.disconnect();
    clearTimeout(this.telling);
    clearTimeout(this.pumping);
    for (const f of this.frames) this.empty(f);
    host.replaceChildren();
  }

  /* ---------------------------------------------------------------------------------------------- the boxes */

  private frameOf(number: number): Frame {
    const { book } = this;
    const slide = book.slide(number);
    const section = el('mx-auto mb-8 w-[var(--slide-w)] last-of-type:mb-0', 'section');
    section.dataset.slide = String(number);
    section.setAttribute('aria-label', `Slide ${number} of ${book.count}${slide.title ? `: ${slide.title}` : ''}${slide.hidden ? ', hidden' : ''}`);
    const box = el('relative h-[var(--slide-h)] w-[var(--slide-w)] overflow-hidden bg-[var(--ds-surface-strong)] shadow-[shadow:var(--ds-shadow-soft)] ring-1 ring-[var(--ds-hairline)]');
    const blank = el('absolute inset-0 grid place-items-center p-6 text-center');
    const name = el(cn('m-0 line-clamp-3 max-w-full select-none', WIDGET_LABEL), 'p');
    name.dir = 'auto';
    name.textContent = slide.title || `Slide ${number}`;
    blank.append(name);
    const paper = el('absolute left-0 top-0 origin-top-left [transform:scale(var(--slide-scale))]');
    paper.style.width = `${book.deck.width}px`;
    paper.style.height = `${book.deck.height}px`;
    paper.dir = 'ltr';
    const plays = el(LAYER);
    // The marks stand on paper that is light or dark by itself.
    const over = el(cn(LAYER, 'text-[black]'));
    // For a screen reader: all the words until the slide is drawn, then what its pictures show.
    const said = el('sr-only select-none');
    said.textContent = book.wordsAt({ in: 'slide', slide: number }).replace(/\n\nSpeaker notes:[\s\S]*$|^Speaker notes:[\s\S]*$/, '');
    box.append(blank, paper, over, plays, said);

    const foot = el('flex items-start gap-3 pt-2');
    const count = el(cn('min-w-5 shrink-0 select-none tabular-nums', WIDGET_CAPTION), 'span');
    count.textContent = String(number);
    count.setAttribute('aria-hidden', 'true');
    foot.append(count);
    const beside = el('min-w-0 max-w-[70ch] flex-1');
    foot.append(beside);
    if (slide.hidden) {
      const hidden = el(cn('mb-1 select-none', WIDGET_CAPTION), 'p');
      hidden.textContent = 'Hidden slide. It is left out when the slides are presented.';
      beside.append(hidden);
    }
    let notes: HTMLElement | null = null;
    let notesOver: HTMLElement | null = null;
    if (slide.notes.length) {
      const holder = el('relative');
      notes = el(cn(NOTES_CLAMP, 'text-start', WIDGET_BODY));
      notes.setAttribute('role', 'note');
      notes.setAttribute('aria-label', `Notes for slide ${number}`);
      for (const line of slide.notes) {
        const p = el('m-0 whitespace-pre-wrap [&+p]:mt-1.5', 'p');
        p.dir = line.direction ?? 'auto';
        if (line.level) p.style.paddingInlineStart = `${line.level * 1.25}em`;
        if (line.mark) {
          const mark = el('me-1.5 select-none', 'span');
          mark.dataset.out = '';
          mark.textContent = line.mark;
          p.append(mark);
        }
        p.append(line.text);
        notes.append(p);
      }
      notesOver = el(cn(LAYER, 'overflow-hidden text-[var(--ds-ink)]'));
      holder.append(notes, notesOver);
      beside.append(holder);
    }
    section.append(box, foot);
    const frame: Frame = { number, section, box, paper, over, plays, blank, said, notes, notesOver, drawn: null, drawing: null, words: null, notesWords: null };
    return frame;
  }
  /** Long notes are cut to a few lines; whether these are is known once they are laid out. */
  private more(frame: Frame): void {
    const { notes } = frame;
    if (!notes || notes.dataset.looked || !notes.clientHeight) return;
    if (notes.scrollHeight <= notes.clientHeight + 2) return;
    notes.dataset.looked = '';
    const button = el(cn('-ms-2 mt-1 min-h-8 px-2 text-start hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, WIDGET_LABEL, FOCUS_RING), 'button') as HTMLButtonElement;
    button.type = 'button';
    button.textContent = 'Show all notes';
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const open = notes.classList.toggle(NOTES_CLAMP);
      button.textContent = open ? 'Show all notes' : 'Show fewer notes';
      button.setAttribute('aria-expanded', String(!open));
      this.paint(frame);
    });
    notes.parentElement?.after(button);
  }
  private openNotes(frame: Frame): void {
    if (frame.notes?.classList.contains(NOTES_CLAMP) && frame.notes.dataset.looked !== undefined) (frame.notes.parentElement?.nextElementSibling as HTMLElement | null)?.click();
  }

  /* ---------------------------------------------------------------------------------------------- sizes */

  private measure(): void {
    const { host } = this;
    const style = getComputedStyle(host);
    const pad = Number.parseFloat(style.paddingTop) || 0;
    this.view = { width: host.clientWidth, height: Math.max(80, host.clientHeight - pad - (Number.parseFloat(style.paddingBottom) || 0)), pad };
  }
  private get side(): number {
    return this.view.width < 560 ? 10 : 24;
  }
  get fitWidth(): number {
    return Math.max(0.05, (this.view.width - this.side * 2) / this.book.deck.width);
  }
  private get fitPage(): number {
    return Math.max(0.05, Math.min(this.fitWidth, (this.view.height - this.side * 2 - PEEK) / this.book.deck.height));
  }
  private get wanted(): number {
    return this.zoomNow === 'width' ? this.fitWidth : this.zoomNow === 'page' ? this.fitPage : this.zoomNow;
  }
  private lay(scale = -1): void {
    this.measure();
    this.shownAt = scale > 0 ? scale : this.wanted;
    const { inner, host, book } = this;
    const at = this.shownAt;
    inner.style.setProperty('--slide-side', `${this.side}px`);
    inner.style.setProperty('--slide-scale', String(at));
    inner.style.setProperty('--slide-w', `${Math.round(book.deck.width * at * 100) / 100}px`);
    inner.style.setProperty('--slide-h', `${Math.round(book.deck.height * at * 100) / 100}px`);
    host.dataset.scale = String(Math.round(at * 1000) / 1000);
  }
  private resized(): void {
    if (this.over || this.holding) return;
    const was = this.view;
    this.measure();
    if (was.width === this.view.width && was.height === this.view.height && was.pad === this.view.pad) return;
    const held = this.pointUnder(this.view.width / 2, this.view.pad + this.side + 1);
    const { asked } = this;
    this.lay();
    if (asked) this.goTo(asked.number);
    else if (held) this.keep(held, this.view.width / 2, this.view.pad + this.side + 1);
    this.repaint();
    this.pump();
  }
  setZoom(zoom: ReaderZoom): void {
    if (zoom === this.zoomNow && typeof zoom !== 'number') return;
    if (typeof zoom === 'number' && Math.abs(zoom - this.shownAt) < 1e-4) {
      this.zoomNow = zoom;
      return;
    }
    const x = this.view.width / 2;
    const y = this.view.pad + this.view.height * 0.4;
    const held = this.pointUnder(x, y);
    const { number } = this.current();
    this.zoomNow = zoom;
    this.lay();
    // Whole slides stand as they do when one is gone to; another size keeps the spot that was looked at.
    if (zoom === 'page') this.goTo(number);
    else if (held) this.keep(held, x, y);
    this.repaint();
    this.pump();
    this.tell();
  }
  /** What is at a spot of the view, as a part of the nearest slide. */
  pointUnder(x: number, y: number): Held | null {
    const area = this.host.getBoundingClientRect();
    let best: { frame: Frame; away: number } | null = null;
    for (const frame of this.around(this.host.scrollTop + y)) {
      const box = frame.box.getBoundingClientRect();
      const away = Math.max(0, box.top - area.top - y, y - (box.bottom - area.top));
      if (!best || away < best.away) best = { frame, away };
    }
    if (!best) return null;
    const box = best.frame.box.getBoundingClientRect();
    return { frame: best.frame, fx: (area.left + x - box.left) / box.width, fy: (area.top + y - box.top) / box.height };
  }
  private keep(held: Held, x: number, y: number): void {
    const area = this.host.getBoundingClientRect();
    const box = held.frame.box.getBoundingClientRect();
    this.host.scrollLeft += box.left + held.fx * box.width - area.left - x;
    this.host.scrollTop += box.top + held.fy * box.height - area.top - y;
  }
  zoomAt(scale: number, x: number, y: number, held: Held | null): void {
    this.lay(Math.min(6, Math.max(Math.min(0.1, this.fitPage), scale)));
    if (held) this.keep(held, x, y);
  }
  zoomSettled(): void {
    // Close to a size that fits, that size is meant.
    const fits = (['page', 'width'] as const).find((z) => Math.abs((z === 'page' ? this.fitPage : this.fitWidth) / this.shownAt - 1) < 0.03);
    this.zoomNow = fits ?? Math.round(this.shownAt * 1000) / 1000;
    this.calls.zoom(this.zoomNow);
    this.asked = null;
    this.repaint();
    this.pump();
    this.tell();
  }

  /* ---------------------------------------------------------------------------------------------- places */

  /** Slides about a height of the whole list: the boxes are in order, so the first is found by halving. */
  private around(top: number): Frame[] {
    const { frames } = this;
    let [low, high] = [0, frames.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      const { section } = frames[middle];
      if (section.offsetTop + section.offsetHeight > top) high = middle;
      else low = middle + 1;
    }
    return frames.slice(Math.max(0, low - 1), low + 2);
  }
  /**
   * The slide that is being read. From the first at the top to the last at the foot, so each has its turn even where three
   * fit the view at once; a slide somebody went to stays the one until the page is moved.
   */
  current(): Frame {
    const { host, frames, asked } = this;
    if (asked && Math.abs(host.scrollTop - asked.top) < 6) return frames[asked.number - 1];
    const most = host.scrollHeight - host.clientHeight;
    const share = most > 1 ? Math.min(1, Math.max(0, host.scrollTop / most)) : 0;
    const line = host.scrollTop + this.view.pad + share * this.view.height;
    for (const f of this.around(line)) if (f.section.offsetTop + f.section.offsetHeight > line) return f;
    return frames[frames.length - 1];
  }
  goTo(number: number, how: { smooth?: boolean } = {}): void {
    const frame = this.frames[Math.min(this.frames.length, Math.max(1, number)) - 1];
    if (!frame) return;
    const { host, view } = this;
    const high = frame.box.offsetHeight + (frame.notes || frame.box.nextElementSibling?.childElementCount ? PEEK : 0);
    // A slide that nearly fills the view stands in its middle, but not so low that the end of the one before is seen.
    const lead = high > view.height * 0.6 && high <= view.height ? Math.min(LEAD, (view.height - high) / 2) : this.side;
    const most = host.scrollHeight - host.clientHeight;
    const top = Math.round(Math.min(most, Math.max(0, frame.section.offsetTop - view.pad - lead)));
    const smooth = Boolean(how.smooth) && !prefersReducedMotion() && Math.abs(host.scrollTop - top) < view.height * 3;
    this.asked = { number: frame.number, top, smooth };
    this.pumpFirst = frame;
    if (smooth) host.scrollTo({ top, behavior: 'smooth' });
    else host.scrollTop = top;
    this.pump();
    this.tell(true);
  }
  private pumpFirst: Frame | null = null;

  private onScroll = (): void => {
    const now = performance.now();
    const { scrollTop } = this.host;
    // Past a screen in a tenth of a second nobody reads: drawing waits until it slows down.
    this.fast = Math.abs(scrollTop - this.lastTop) / Math.max(8, now - this.lastMove) > this.view.height / 110;
    this.lastTop = scrollTop;
    this.lastMove = now;
    if (this.asked && Math.abs(scrollTop - this.asked.top) >= 6 && (!this.asked.smooth || now - this.askedAt > 1_200)) this.asked = null;
    this.tell();
    this.pump();
  };
  private askedAt = 0;
  private tell(now = false): void {
    if (now) this.askedAt = performance.now();
    if (this.over) return;
    const since = performance.now() - this.told;
    clearTimeout(this.telling);
    if (!now && since < MOVE_MS) {
      this.telling = setTimeout(() => this.tell(), MOVE_MS - since);
      return;
    }
    this.told = performance.now();
    const { count } = this.book;
    const going = this.asked && performance.now() - this.askedAt < 1_200 ? this.frames[this.asked.number - 1] : this.current();
    const { number } = going;
    this.calls.move({ place: { in: 'slide', slide: number }, percent: count > 1 ? ((number - 1) / (count - 1)) * 100 : 100, label: `Slide ${number} of ${count}`, step: number - 1 });
    // A scroll that ended somewhere else than it was sent is a scroll by hand.
    this.telling = setTimeout(() => {
      if (this.asked && Math.abs(this.host.scrollTop - this.asked.top) >= 6) {
        this.asked = null;
        this.tell();
      }
    }, 1_250);
  }

  /* ---------------------------------------------------------------------------------------------- drawing */

  /** One slide at a time, the one being read first, then its neighbours. */
  private pump(): void {
    if (this.busy || this.over || this.holding) return;
    clearTimeout(this.pumping);
    const here = this.pumpFirst && !this.pumpFirst.drawn ? this.pumpFirst : this.current();
    if (this.fast && here.drawn === null && performance.now() - this.lastMove < 90) {
      this.pumping = setTimeout(() => {
        this.fast = false;
        this.pump();
      }, 100);
      return;
    }
    const wait = [...this.near].filter((f) => !f.drawn).sort((a, b) => Math.abs(a.number - here.number) - Math.abs(b.number - here.number) || b.number - a.number);
    const next = !here.drawn && (this.near.has(here) || here === this.pumpFirst) ? here : wait[0];
    if (!next) {
      this.pumpFirst = null;
      return this.tidy();
    }
    this.busy = true;
    void this.draw(next).finally(() => {
      this.busy = false;
      // The page answers between two slides.
      this.pumping = setTimeout(() => this.pump(), 0);
    });
  }
  private async draw(frame: Frame): Promise<void> {
    const own = new AbortController();
    frame.drawing = own;
    try {
      const drawn = await drawSlide(this.book, frame.number, frame.paper, this.calls.link, own.signal);
      if (this.over || own.signal.aborted) return drawn.end();
      this.put(frame, drawn);
    } catch {
      // It was let go of while it was drawn.
    } finally {
      if (frame.drawing === own) frame.drawing = null;
    }
  }
  private put(frame: Frame, drawn: DrawnSlide): void {
    const { box, blank, said } = frame;
    frame.drawn = drawn;
    frame.words = null;
    blank.hidden = true;
    const slide = this.book.slide(frame.number);
    const shows = slide.pieces.flatMap((p) => ('alt' in p && p.alt ? [`${p.as === 'film' ? 'Film' : p.as === 'sound' ? 'Sound' : 'Picture'}: ${p.alt}`] : p.as === 'chart' ? [`Chart${p.title ? `: ${p.title}` : ''}`] : []));
    said.textContent = drawn.plain ? '' : shows.join('. ');
    box.querySelector('[data-why]')?.remove();
    frame.section.querySelector('[data-why]')?.remove();
    if (drawn.plain) {
      const high = drawn.el.offsetHeight;
      box.style.height = `max(var(--slide-h), calc(${high}px * var(--slide-scale)))`;
      void drawn.ready.then(() => {
        if (frame.drawn === drawn) box.style.height = `max(var(--slide-h), calc(${drawn.el.offsetHeight}px * var(--slide-scale)))`;
      });
      const words = Boolean(slide.pieces.length || slide.title);
      if (!words) {
        blank.hidden = false;
        blank.firstElementChild?.replaceChildren('This slide could not be read');
        drawn.el.style.background = 'none';
      }
      this.why(frame, drawn.plain === 'many' ? 'There is too much on this slide to draw it here. These are its words and pictures.' : words ? 'This slide could not be drawn. These are its words and pictures.' : 'It is damaged in the file.');
    } else {
      box.style.height = '';
      if (drawn.partly) this.why(frame, 'Something on this slide could not be drawn.');
    }
    if (!drawn.plain) putFilms(this.book, frame.number, frame.plays);
    this.paint(frame);
    this.more(frame);
    // The renderer measures its words again two frames later and may set them larger or smaller: the marks follow them.
    void drawn.ready.then(twoFrames).then(() => {
      if (frame.drawn === drawn) this.paint(frame);
    });
  }
  private why(frame: Frame, say: string): void {
    const p = el(cn('mb-1.5 mt-0.5 select-none', WIDGET_CAPTION), 'p');
    p.dataset.why = '';
    p.textContent = say;
    frame.box.nextElementSibling?.lastElementChild?.prepend(p);
  }
  private empty(frame: Frame): void {
    frame.drawing?.abort();
    frame.drawing = null;
    frame.drawn?.end();
    if (frame.drawn) frame.blank.hidden = false;
    frame.drawn = null;
    frame.words = null;
    frame.over.replaceChildren();
    frame.plays.replaceChildren();
  }
  /** Drawn slides far from the view are let go of, with their pictures when those take much room. */
  private tidy(): void {
    const most = this.book.small ? 5 : 12;
    const here = this.current().number;
    const selected = window.getSelection();
    const kept = this.frames.filter((f) => f.drawn && !this.near.has(f) && !(selected && !selected.isCollapsed && selected.containsNode(f.section, true)));
    const drawn = this.frames.reduce((n, f) => n + (f.drawn ? 1 : 0), 0);
    kept.sort((a, b) => Math.abs(b.number - here) - Math.abs(a.number - here));
    // One told in words may be taller than a slide: its box keeps the height it had.
    for (const f of kept.slice(0, Math.max(0, drawn - most))) this.empty(f);
    this.book.sweep();
  }
  /** A slide is being drawn: what can wait should. */
  get working(): boolean {
    return this.busy || this.holding;
  }
  /** The drawn slide itself, for a picture of it. */
  drawnAt(number: number): DrawnSlide | null {
    return this.frames[number - 1]?.drawn ?? null;
  }

  /* ---------------------------------------------------------------------------------------------- marks */

  setMarks(marks: readonly ReaderMark[]): void {
    const before = this.marks;
    this.marks = marks;
    for (const f of this.frames) if (before.some((m) => reaches(m, f.number)) || marks.some((m) => reaches(m, f.number))) this.paint(f);
  }
  private repaint(): void {
    for (const f of this.frames) if (f.drawn || f.notesOver?.childElementCount) this.paint(f);
  }
  private paint(frame: Frame): void {
    const own = this.marks.filter((m) => reaches(m, frame.number));
    frame.over.replaceChildren();
    frame.notesOver?.replaceChildren();
    if (!own.length) return;
    if (frame.notes) frame.notesWords ??= wordsIn(frame.notes);
    if (frame.drawn) frame.words ??= wordsIn(frame.drawn.el);
    const inNotes = own.filter((m) => /, notes$/.test(m.passage.label));
    const rest = own.filter((m) => !inNotes.includes(m));
    const left = frame.notesWords && frame.notesOver ? this.putMarks(inNotes, frame.notesWords, frame.notes as HTMLElement, frame.notesOver) : inNotes;
    // An older highlight does not say that it is in the notes: what the slide has not is looked for there.
    const lost = frame.words && frame.drawn ? this.putMarks([...rest, ...left], frame.words, frame.box, frame.over) : [];
    const last = lost.length && frame.notesWords && frame.notesOver ? this.putMarks(lost, frame.notesWords, frame.notes as HTMLElement, frame.notesOver) : lost;
    for (const mark of last) {
      // Words inside a chart, or about a picture: that is marked as a whole, or else the slide.
      const at = this.book.boxOf(frame.number, mark.passage.text) ?? { x: 0, y: 0, width: 1, height: 1 };
      // A whole slide is framed: a tint over all of it would look like a slide that is switched off.
      const look = mark.as === 'shown' && at.width === 1 && at.height === 1 ? 'outline outline-2 -outline-offset-2 outline-current' : markLook(mark);
      const whole = el(cn('absolute', look, mark.as === 'current-hit' && 'opacity-50', mark.as === 'hit' && 'opacity-25'));
      whole.dataset.mark = mark.id;
      whole.style.cssText = `left:${per(at.x)};top:${per(at.y)};width:${per(at.width)};height:${per(at.height)}`;
      frame.over.append(whole);
    }
    if (inNotes.some((m) => m.as === 'current-hit' || m.as === 'shown')) this.openNotes(frame);
  }
  /** Lays the marks whose words are here; gives back the others. */
  private putMarks(marks: readonly ReaderMark[], words: DrawnWords, on: HTMLElement, over: HTMLElement): ReaderMark[] {
    if (!marks.length) return [];
    const lost: ReaderMark[] = [];
    const area = on.getBoundingClientRect();
    if (!area.width || !area.height) return [];
    // Hits are told apart from each other; a highlight may lie under one.
    for (const group of [marks.filter((m) => m.as === 'hit' || m.as === 'current-hit'), ...marks.filter((m) => m.as !== 'hit' && m.as !== 'current-hit').map((m) => [m])]) {
      if (!group.length) continue;
      const places = placeAll(words, group.map((m) => m.passage));
      group.forEach((mark, i) => {
        const at = places[i];
        if (!at) return void lost.push(mark);
        const boxes = boxesOf(words, at.from, at.to);
        for (const b of boxes) {
          const piece = el(cn('absolute', markLook(mark)));
          piece.dataset.mark = mark.id;
          if (mark.as === 'highlight') piece.dataset.press = '';
          piece.style.cssText = `left:${per((b.left - area.left) / area.width)};top:${per((b.top - area.top) / area.height)};width:${per(b.width / area.width)};height:${per(b.height / area.height)}`;
          over.append(piece);
        }
        const last = boxes[boxes.length - 1];
        if (mark.noted && last) {
          const sign = el(cn('absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-white', HUE_MARK.dot[Math.min(7, Math.max(1, mark.hue ?? 3)) - 1]));
          sign.style.left = per((last.right - area.left) / area.width);
          sign.style.top = per((last.top - area.top) / area.height);
          over.append(sign);
        }
      });
    }
    return lost;
  }
  private markAt(x: number, y: number, target: EventTarget | null): string | null {
    const section = (target as Element | null)?.closest?.('section');
    for (const piece of section?.querySelectorAll<HTMLElement>('[data-press]') ?? []) {
      const b = piece.getBoundingClientRect();
      if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return piece.dataset.mark ?? null;
    }
    return null;
  }
  private onClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || window.getSelection()?.isCollapsed === false) return;
    if ((e.target as Element).closest('button,[role="link"]')) return;
    const id = this.markAt(e.clientX, e.clientY, e.target);
    if (!id) return;
    e.preventDefault();
    this.calls.mark(id);
  };
  private hovering = 0;
  private onHover = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || this.hovering || !this.marks.some((m) => m.as === 'highlight')) return;
    this.hovering = requestAnimationFrame(() => {
      this.hovering = 0;
      this.host.style.cursor = this.markAt(e.clientX, e.clientY, e.target) ? 'pointer' : '';
    });
  };

  /* ---------------------------------------------------------------------------------------------- marked words */

  private range(): Range | null {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    return this.host.contains(range.commonAncestorContainer) || range.intersectsNode(this.host) ? range : null;
  }
  selection(): ReaderPassage | null {
    const range = this.range();
    if (!range) return null;
    const found: { number: number; notes: boolean; text: string; before: string; after: string; nth?: number }[] = [];
    for (const frame of this.frames) {
      if (!frame.drawn && !frame.notes) continue;
      if (!range.intersectsNode(frame.section)) {
        if (found.length) break;
        continue;
      }
      if (frame.drawn) frame.words ??= wordsIn(frame.drawn.el);
      if (frame.notes) frame.notesWords ??= wordsIn(frame.notes);
      for (const [words, notes] of [[frame.words, false], [frame.notesWords, true]] as const) {
        const at = words && markedIn(words, range);
        if (!words || !at) continue;
        const text = cleanWords(words.text.slice(at.from, at.to));
        if (text) found.push({ number: frame.number, notes, text, nth: nthOf(words, at, text), ...aroundOf(words, at) });
      }
    }
    if (!found.length) return null;
    const [first, last] = [found[0], found[found.length - 1]];
    return {
      text: found.map((f) => f.text).join('\n\n'),
      from: { in: 'slide', slide: first.number },
      ...(first === last && first.nth ? { nth: first.nth } : {}),
      ...(last.number !== first.number ? { to: { in: 'slide' as const, slide: last.number } } : {}),
      before: first.before,
      after: last.after,
      label: last.number === first.number ? `Slide ${first.number}${found.every((f) => f.notes) ? ', notes' : ''}` : `Slides ${first.number} to ${last.number}`
    };
  }
  selectionBox(): DOMRect | null {
    const range = this.range();
    const area = this.host.getBoundingClientRect();
    const boxes = range ? [...range.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5 && b.bottom > area.top && b.top < area.bottom && b.height < area.height) : [];
    if (!boxes.length) return null;
    const left = Math.min(...boxes.map((b) => b.left));
    const top = Math.min(...boxes.map((b) => b.top));
    return new DOMRect(left, top, Math.max(...boxes.map((b) => b.right)) - left, Math.max(...boxes.map((b) => b.bottom)) - top);
  }
  private had = false;
  private onSelection = (): void => {
    const has = Boolean(this.range());
    if (!has && !this.had) return;
    this.had = has;
    this.calls.select();
  };
  private onCopy = (e: ClipboardEvent): void => {
    if (!this.range()) return;
    const passage = this.selection();
    if (!passage || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', passage.text);
  };
}
