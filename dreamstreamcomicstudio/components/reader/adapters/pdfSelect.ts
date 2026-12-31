// Marking words on a PDF. The browser's own selection is kept as the truth, so a phone's handles, copying, the keyboard
// and a screen reader work as everywhere; but the mouse is followed by where the words stand on the page (two columns are
// two columns), what is marked is drawn from the words' places, and what is copied is clean text.
import type { PageWords } from '../../../services/reader/pdfLayout';
import type { ReaderPassage } from '../../../services/reader/types';
import type { PdfPage } from './pdfPage';
import type { PdfStage } from './pdfStage';

interface Spot {
  page: number;
  offset: number;
}
interface Marked {
  from: Spot;
  to: Spot;
}
const AROUND = 60;
const EDGE = 36;

const order = (a: Spot, b: Spot): number => a.page - b.page || a.offset - b.offset;
const PART: Record<string, 'word' | 'block'> = { 2: 'word', 3: 'block' };

let splitter: Intl.Segmenter | null | undefined;
/** The word around a place in a page's words. */
const wordAt = (words: PageWords, offset: number): [number, number] => {
  const line = words.lines.find((l) => offset >= l.start && offset <= l.end);
  if (!line) return [offset, offset];
  splitter ??= typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  const text = words.text.slice(line.start, line.end);
  const at = Math.min(text.length - 1, offset - line.start);
  if (splitter)
    for (const s of splitter.segment(text)) {
      const end = s.index + s.segment.length;
      if (at < end) {
        // On the edge of a word the word is meant, not the space after it.
        if (!s.isWordLike && at === s.index && at > 0) return wordAtPlain(text, at, line.start);
        return [line.start + s.index, line.start + end];
      }
    }
  return wordAtPlain(text, at, line.start);
};
const wordAtPlain = (text: string, at: number, start: number): [number, number] => {
  let from = at;
  let to = at;
  while (from > 0 && /[\p{L}\p{N}\p{M}'\u2019]/u.test(text[from - 1])) from -= 1;
  while (to < text.length && /[\p{L}\p{N}\p{M}'\u2019]/u.test(text[to])) to += 1;
  return from === to ? [start + at, start + Math.min(text.length, at + 1)] : [start + from, start + to];
};
const blockAt = (words: PageWords, offset: number): [number, number] => {
  const line = words.lines.find((l) => offset >= l.start && offset <= l.end);
  if (!line) return [offset, offset];
  const block = words.blocks[line.block];
  return block.as === 'text' ? [block.start, block.end] : [line.start, line.end];
};

export class PdfSelect {
  private marked: Marked | null = null;
  /** Where the mouse went down, and how much it takes at a time. */
  private drag: { from: Spot; until: Spot; part: 'letter' | 'word' | 'block'; moved: boolean; x: number; y: number } | null = null;
  private frame = 0;
  private painted = 0;
  /** A drag that ended on a link must not open it. */
  private swallow = false;

  constructor(
    private stage: PdfStage,
    private told: () => void,
    private pressed: { mark(id: string): void; field(box: () => DOMRect | null): void }
  ) {
    const { host } = stage;
    host.addEventListener('mousedown', this.onDown);
    host.addEventListener('click', this.onClick, { capture: true });
    host.addEventListener('mousemove', this.onHover);
    document.addEventListener('selectionchange', this.onChange);
    document.addEventListener('copy', this.onCopy);
    host.addEventListener('keydown', this.onKey);
  }
  end(): void {
    const { host } = this.stage;
    host.removeEventListener('mousedown', this.onDown);
    host.removeEventListener('click', this.onClick, { capture: true });
    host.removeEventListener('mousemove', this.onHover);
    document.removeEventListener('selectionchange', this.onChange);
    document.removeEventListener('copy', this.onCopy);
    host.removeEventListener('keydown', this.onKey);
    this.drop();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.painted);
    if (this.marked) window.getSelection()?.removeAllRanges();
  }

  /* ---------------------------------------------------------------------------------------------- the mouse */

  private spotAt(clientX: number, clientY: number, onlyInside: boolean): (Spot & { words: PageWords }) | null {
    const at = this.stage.pageAt(clientX, clientY, onlyInside);
    if (!at?.words) return null;
    const offset = this.stage.ruler.offsetAt(at.words, at.x, at.y);
    return offset < 0 ? null : { page: at.page.number, offset, words: at.words };
  }
  private partOf(spot: Spot & { words: PageWords }, part: 'letter' | 'word' | 'block'): [Spot, Spot] {
    const [from, to] = part === 'word' ? wordAt(spot.words, spot.offset) : part === 'block' ? blockAt(spot.words, spot.offset) : [spot.offset, spot.offset];
    return [{ page: spot.page, offset: from }, { page: spot.page, offset: to }];
  }

  private onDown = (e: MouseEvent): void => {
    this.swallow = false;
    if (e.button !== 0 || e.ctrlKey) return;
    // A press on the scroll bar is not on the page.
    const { host } = this.stage;
    const area = host.getBoundingClientRect();
    if (e.clientX - area.left >= host.clientWidth || e.clientY - area.top >= host.clientHeight) return;
    // The pointer of a finger or a pen that acts as one comes here too, after the tap: the browser marks words for those.
    if (this.touched()) return;
    const spot = this.spotAt(e.clientX, e.clientY, false);
    e.preventDefault();
    host.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    if (!spot) return this.clear();
    const part = PART[Math.min(3, e.detail)] ?? 'letter';
    let [from, until] = this.partOf(spot, part);
    if (e.shiftKey && this.marked && part === 'letter') [from, until] = order(spot, this.marked.from) < 0 ? [this.marked.to, this.marked.to] : [this.marked.from, this.marked.from];
    this.drag = { from, until, part, moved: false, x: e.clientX, y: e.clientY };
    if (part !== 'letter' || e.shiftKey) this.reach(e.clientX, e.clientY);
    else this.clear();
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    window.addEventListener('blur', this.onUp);
  };
  private pointer = '';
  /** The kind of pointer that was used last. */
  pointerWas(kind: string): void {
    this.pointer = kind;
  }
  private touched(): boolean {
    return this.pointer === 'touch';
  }

  private onMove = (e: MouseEvent): void => {
    const { drag } = this;
    if (!drag) return;
    if (!(e.buttons & 1)) return this.onUp();
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
    drag.moved = true;
    [drag.x, drag.y] = [e.clientX, e.clientY];
    this.reach(e.clientX, e.clientY);
    if (!this.frame) this.frame = requestAnimationFrame(this.creep);
  };
  private onUp = (): void => {
    if (this.drag?.moved) this.swallow = true;
    this.drop();
    if (this.marked) this.told();
  };
  private drop(): void {
    this.drag = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('blur', this.onUp);
  }
  /** Held near an edge, the page goes on by itself, faster the further out. */
  private creep = (): void => {
    this.frame = 0;
    const { drag } = this;
    if (!drag?.moved) return;
    const { host } = this.stage;
    const area = host.getBoundingClientRect();
    const pull = (at: number, low: number, high: number): number => (at < low + EDGE ? at - low - EDGE : at > high - EDGE ? at - high + EDGE : 0);
    const [by, across] = [pull(drag.y, area.top, area.bottom), host.scrollWidth > host.clientWidth + 1 ? pull(drag.x, area.left, area.right) : 0];
    if (by || across) {
      host.scrollTop += Math.sign(by) * Math.min(40, (by / 8) ** 2 / 2 + 1) * (by ? 1 : 0);
      host.scrollLeft += Math.sign(across) * Math.min(24, Math.abs(across) / 4) * (across ? 1 : 0);
      this.reach(drag.x, drag.y);
    }
    this.frame = requestAnimationFrame(this.creep);
  };
  private reach(clientX: number, clientY: number): void {
    const { drag } = this;
    const spot = drag && this.spotAt(clientX, clientY, false);
    if (!drag || !spot) return;
    const [a, b] = this.partOf(spot, drag.part);
    const from = order(a, drag.from) < 0 ? a : drag.from;
    const to = order(b, drag.until) > 0 ? b : drag.until;
    this.put({ from, to }, order(a, drag.from) < 0);
  }

  private onClick = (e: MouseEvent): void => {
    if (this.swallow) {
      this.swallow = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.defaultPrevented || (e.target as Element).closest?.('button') || this.marked) return;
    const at = this.stage.pageAt(e.clientX, e.clientY, true);
    if (!at) return;
    const id = at.page.markAt(at.x, at.y);
    const field = id ? null : at.page.fieldAt(at.x, at.y);
    if (!id && !field) return;
    e.preventDefault();
    if (id) this.pressed.mark(id);
    else if (field) this.pressed.field(field);
  };
  private hovering = false;
  private onHover = (e: MouseEvent): void => {
    if (this.drag || e.buttons || this.touched()) return;
    const at = this.stage.pageAt(e.clientX, e.clientY, true);
    const over = Boolean(at?.page.markAt(at.x, at.y));
    if (over === this.hovering) return;
    this.hovering = over;
    this.stage.host.classList.toggle('[&_*]:!cursor-pointer', over);
  };

  /* ---------------------------------------------------------------------------------------------- the browser's selection */

  private put(marked: Marked, backwards = false): void {
    this.marked = order(marked.from, marked.to) < 0 ? marked : null;
    if (!this.marked) return this.clear();
    const { ruler, pages } = this.stage;
    const [first, last] = [pages.get(marked.from.page), pages.get(marked.to.page)];
    const a = first?.words && ruler.runAt(first.words, marked.from.offset, false);
    const b = last?.words && ruler.runAt(last.words, marked.to.offset, true);
    const [start, end] = [a && first.run(a.piece), b && last.run(b.piece)];
    if (a && b && start && end) {
      const points: [Node, number, Node, number] = backwards ? [end, Math.min(b.gap, end.length), start, a.gap] : [start, a.gap, end, Math.min(b.gap, end.length)];
      this.own = points;
      window.getSelection()?.setBaseAndExtent(...points);
    }
    this.paint();
  }
  /** What was given to the browser last: it says so a moment later, and then nothing changed. */
  private own: [Node, number, Node, number] | null = null;
  clear(): void {
    const had = this.marked !== null;
    this.marked = null;
    const now = window.getSelection();
    if (now?.rangeCount && this.stage.host.contains(now.anchorNode)) now.removeAllRanges();
    this.paint();
    if (had) this.told();
  }

  private onChange = (): void => {
    if (this.drag) return;
    const now = window.getSelection();
    const { host } = this.stage;
    const inside = Boolean(now?.rangeCount && !now.isCollapsed && now.anchorNode && now.focusNode && (host.contains(now.anchorNode) || host.contains(now.focusNode)));
    if (!inside) {
      if (!this.marked) return;
      this.marked = null;
      this.paint();
      return this.told();
    }
    const { own } = this;
    if (own && now!.anchorNode === own[0] && now!.anchorOffset === own[1] && now!.focusNode === own[2] && now!.focusOffset === own[3]) return;
    this.own = null;
    const range = now!.getRangeAt(0);
    const from = this.spotOf(range.startContainer, range.startOffset, false);
    const to = this.spotOf(range.endContainer, range.endOffset, true);
    this.marked = from && to && order(from, to) < 0 ? { from, to } : null;
    this.paint();
    this.told();
  };
  /** A point of the browser's selection as a place in the words. */
  private spotOf(node: Node, at: number, end: boolean): Spot | null {
    const { host, pages, ruler } = this.stage;
    if (!host.contains(node)) {
      // It went out of the page: as far as the words go.
      const numbers = [...pages.keys()].filter((n) => pages.get(n)?.words).sort((a, b) => a - b);
      const page = end ? numbers[numbers.length - 1] : numbers[0];
      return page === undefined ? null : { page, offset: end ? pages.get(page)!.words!.text.length : 0 };
    }
    let run = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-run]') ?? null;
    let gap = node.nodeType === Node.TEXT_NODE ? at : 0;
    if (!run && node instanceof Element) {
      // Between two elements: the letters next to it, on the side that is marked.
      const range = document.createRange();
      range.setStart(node, at);
      range.collapse(true);
      const all = [...host.querySelectorAll<HTMLElement>('[data-run]')];
      const after = all.findIndex((el) => range.comparePoint(el, 0) >= 0);
      run = end ? (all[(after < 0 ? all.length : after) - 1] ?? null) : (all[after] ?? null);
      gap = end ? Infinity : 0;
    } else if (run && node === run) gap = at > 0 ? Infinity : 0;
    const number = Number(run?.closest<HTMLElement>('[data-page]')?.dataset.page);
    const words = pages.get(number)?.words;
    if (!run || !words) return null;
    const piece = Number(run.dataset.run);
    const length = words.pieces[piece].str.length;
    if (gap <= 0 && end) {
      // The browser likes to end at the start of the next run.
      const start = words.pieceStart[piece];
      return { page: number, offset: Math.max(0, start) };
    }
    return { page: number, offset: gap >= length ? this.after(words, piece) : ruler.offsetOf(words, piece, gap) };
  }
  private after(words: PageWords, piece: number): number {
    let out = Math.max(0, words.pieceStart[piece]);
    const line = words.lines.find((l) => out >= l.start && out < l.end);
    for (let i = out; i < (line?.end ?? words.text.length); i += 1) if (words.pieceOf[i] === piece) out = i + 1;
    return out;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'a') return;
    const position = this.stage.position().place;
    const page = position.in === 'page' ? this.stage.pages.get(position.page) : undefined;
    if (!page?.words?.text) return;
    // The page being read, not every page that happens to be there.
    e.preventDefault();
    this.put({ from: { page: page.number, offset: 0 }, to: { page: page.number, offset: page.words.text.length } });
    this.told();
  };
  private onCopy = (e: ClipboardEvent): void => {
    const passage = this.selection();
    if (!passage || !e.clipboardData) return;
    e.clipboardData.setData('text/plain', passage.text);
    e.preventDefault();
  };

  /* ---------------------------------------------------------------------------------------------- drawing */

  /** Again when pages come and go. */
  repaint(): void {
    if (this.marked) this.paint();
  }
  private had = new Set<PdfPage>();
  private paint(): void {
    cancelAnimationFrame(this.painted);
    this.painted = requestAnimationFrame(() => {
      const { stage, marked } = this;
      const now = new Set<PdfPage>();
      for (const [number, page] of stage.pages) {
        if (!marked || !page.words || number < marked.from.page || number > marked.to.page) continue;
        const from = number === marked.from.page ? marked.from.offset : 0;
        const to = number === marked.to.page ? marked.to.offset : page.words.text.length;
        // Running heads and page numbers are left out of a passage that goes over a page's end, so they are not shown as in it.
        page.setPicked(stage.ruler.strips(page.words, { from, to }, marked.from.page === marked.to.page ? undefined : stage.book.furniture(number)));
        now.add(page);
      }
      for (const page of this.had) if (!now.has(page)) page.setPicked([]);
      this.had = now;
      const ends = marked ? [marked.from.page, marked.to.page] : [];
      if (String(ends) !== String(this.ends)) stage.keep((this.ends = ends));
    });
  }
  private ends: number[] = [];

  /* ---------------------------------------------------------------------------------------------- what is marked */

  selection(): ReaderPassage | null {
    const { marked, stage } = this;
    if (!marked) return null;
    const { book } = stage;
    const [first, last] = [stage.pages.get(marked.from.page)?.words ?? book.peek(marked.from.page), stage.pages.get(marked.to.page)?.words ?? book.peek(marked.to.page)];
    if (!first || !last) return null;
    let text = '';
    for (let number = marked.from.page; number <= marked.to.page; number += 1) {
      const words = number === marked.from.page ? first : number === marked.to.page ? last : (stage.pages.get(number)?.words ?? book.peek(number));
      if (!words) continue;
      const from = number === marked.from.page ? marked.from.offset : 0;
      const to = number === marked.to.page ? marked.to.offset : words.text.length;
      const part = marked.from.page === marked.to.page ? words.text.slice(from, to) : between(words, book.furniture(number), from, to);
      text = joined(text, part);
    }
    text = clean(text);
    if (!text) return null;
    const { from, to } = marked;
    const before = clean(first.text.slice(Math.max(0, from.offset - AROUND), from.offset), false);
    const after = clean(last.text.slice(to.offset, to.offset + AROUND), false);
    const nth = from.page === to.page ? book.nthOf(from.page, first, text, skipSpace(first.text, from.offset)) : undefined;
    return {
      text,
      ...(nth ? { nth } : {}),
      from: book.placeAt(from.page, first, skipSpace(first.text, from.offset)),
      ...(to.page !== from.page ? { to: book.placeAt(to.page, last, Math.max(0, to.offset - 1)) } : {}),
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      label: from.page === to.page ? book.name(from.page) : `Pages ${from.page} to ${to.page}`
    };
  }
  /** Around what is marked and in view, else around where it begins. */
  box(): DOMRect | null {
    const { marked, stage } = this;
    if (!marked) return null;
    const area = stage.host.getBoundingClientRect();
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    let some: DOMRect | null = null;
    for (const [number, page] of stage.pages) {
      if (!page.words || number < marked.from.page || number > marked.to.page) continue;
      const from = number === marked.from.page ? marked.from.offset : 0;
      const to = number === marked.to.page ? marked.to.offset : page.words.text.length;
      for (const strip of stage.ruler.strips(page.words, { from, to })) {
        const rect = page.rectOf(strip);
        some ??= rect;
        if (rect.bottom < area.top || rect.top > area.bottom) continue;
        [l, t, r, b] = [Math.min(l, rect.left), Math.min(t, rect.top), Math.max(r, rect.right), Math.max(b, rect.bottom)];
      }
    }
    return l === Infinity ? some : new DOMRect(l, t, r - l, b - t);
  }
}

const skipSpace = (text: string, offset: number): number => {
  let at = offset;
  while (at < text.length - 1 && /\s/.test(text[at])) at += 1;
  return at;
};
const clean = (text: string, trim = true): string => {
  const out = text.replace(/\u00ad/g, '-').replace(/(?<![ \u00a0])[ \u00a0]+\n/g, '\n').replace(/\u00a0/g, ' ');
  return trim ? out.trim() : out;
};
/** A part of a page without its running head and foot, for a passage that goes over a page's end. */
const between = (words: PageWords, furniture: ReadonlySet<number>, from: number, to: number): string => {
  let out = '';
  words.lines.forEach((line, i) => {
    if (line.end <= from || line.start >= to || furniture.has(i)) return;
    if (out) out += line.lead || (words.lines[i - 1]?.end === line.start ? '' : ' ');
    out += words.text.slice(Math.max(from, line.start), Math.min(to, line.end));
  });
  return out;
};
/** A sentence that goes on over the page's end stays one, and so does a word that was cut there. */
const joined = (a: string, b: string): string => {
  if (!a || !b) return a + b;
  if (/\p{L}[-\u00ad]$/u.test(a) && /^\p{Ll}/u.test(b)) return a.slice(0, -1) + b;
  return a + (/[.!?:;\u2026"\u201d)\]\u3002]\s*$/.test(a) || /^\s*[\p{Lu}\d\u2022]/u.test(b) ? '\n\n' : ' ') + b.trimStart();
};
