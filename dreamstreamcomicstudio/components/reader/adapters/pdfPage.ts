// One page of a PDF on the screen, from the bottom up: the drawn page (and, close up, a second sharper drawing of the part
// in view), the pictures of a night page, the marks, what is marked now, the letters to mark and copy, and on top the
// links, notes and form fields. Everything over the drawing is placed on the upright page, in parts of it, and moved and
// turned as one: nothing is worked out again when the page grows.
import type { PageWords } from '../../../services/reader/pdfLayout';
import type { ReaderMark } from '../../../services/reader/types';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HUE_MARK } from '../../chat/studioDesign';
import { iconSvg } from '../../icons/svg';
import type { PageExtras, PageField, PageLink, PageNote, PageSize } from './pdfBook';
import type { Ruler, Strip } from './pdfRuler';

/** The letters are set four times their size and made smaller, so a browser's smallest font size changes nothing. */
const SET = 4;

export interface DrawnMark {
  mark: ReaderMark;
  strips: Strip[];
}

const box = (className: string): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = className;
  return el;
};
const LAYER = 'pointer-events-none absolute inset-0';
const per = (part: number): string => `${Math.round(part * 1e6) / 1e4}%`;

/** The paper's own ink, thinned: white paper stays white in the dark theme, so the theme's tints do not fit on it. */
const TINT = 'bg-[color:color-mix(in_srgb,currentColor_14%,transparent)]';
const TINT_NIGHT = 'bg-[color:color-mix(in_srgb,currentColor_26%,transparent)]';
const HOVER = 'can-hover:hover:bg-[color:color-mix(in_srgb,currentColor_9%,transparent)]';

/** On white paper a mark is laid under the letters by multiplying; on a night page by its light. */
const markClass = ({ as, hue }: DrawnMark['mark'], night: boolean): string => {
  const blend = night ? 'mix-blend-screen' : 'mix-blend-multiply';
  if (as === 'highlight') return cn('rounded-[var(--ds-radius-sm)]', blend, HUE_MARK.dot[Math.min(7, Math.max(1, hue ?? 3)) - 1], night ? 'opacity-55' : 'opacity-35');
  if (as === 'hit') return cn('rounded-[var(--ds-radius-sm)]', blend, HUE_MARK.dot[3], night ? 'opacity-50' : 'opacity-35');
  if (as === 'current-hit') return cn('rounded-[var(--ds-radius-sm)] outline outline-2 outline-offset-1 outline-current', blend, HUE_MARK.dot[3], night ? 'opacity-90' : 'opacity-60');
  return cn('rounded-[var(--ds-radius-sm)] border-b-2 border-current', night ? TINT_NIGHT : TINT);
};

export interface PageCalls {
  link(page: number, link: PageLink): void;
  note(page: number, note: PageNote, at: HTMLElement): void;
}

export class PdfPage {
  readonly el: HTMLDivElement;
  /** What is turned over for the night. */
  private paper: HTMLDivElement;
  private photos: HTMLDivElement;
  /** The upright page over the drawing. */
  private upright: HTMLDivElement;
  private marks: HTMLDivElement;
  private picked: HTMLDivElement;
  private letters: HTMLDivElement;
  private pressed: HTMLDivElement;
  private said: HTMLDivElement | null = null;

  base: { canvas: HTMLCanvasElement; scale: number; turn: number } | null = null;
  detail: { canvas: HTMLCanvasElement; scale: number; turn: number; x: number; y: number; width: number; height: number } | null = null;
  words: PageWords | null = null;
  /** The page has been drawn or could not be; what lies over it is in place. */
  dressed = false;
  failed = false;
  size: PageSize = { width: 1, height: 1 };
  width = 0;
  height = 0;
  turn = 0;
  private runs: Text[] = [];
  private lines: DrawnMark[] = [];
  private night = false;

  constructor(
    readonly number: number,
    label: string,
    private calls: PageCalls
  ) {
    this.el = box('absolute isolate overflow-hidden bg-white text-black shadow-[shadow:var(--ds-shadow-segment)]');
    this.el.dataset.page = String(number);
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', label);
    this.paper = box(cn(LAYER, 'bg-white'));
    this.paper.setAttribute('aria-hidden', 'true');
    this.photos = box(LAYER);
    this.photos.setAttribute('aria-hidden', 'true');
    this.upright = box('absolute left-0 top-0 origin-top-left');
    this.marks = box(LAYER);
    this.picked = box(LAYER);
    this.letters = box('absolute left-0 top-0 origin-top-left select-text whitespace-pre text-start text-transparent selection:!bg-transparent selection:!text-transparent');
    this.letters.dataset.letters = '';
    this.letters.style.cssText += ';letter-spacing:0;word-spacing:0;font-kerning:auto;text-transform:none;-webkit-text-size-adjust:none;text-size-adjust:none;forced-color-adjust:none';
    this.pressed = box(LAYER);
    this.upright.append(this.marks, this.picked, this.letters, this.pressed);
    this.el.append(this.paper, this.photos, this.upright);
  }

  /* ---------------------------------------------------------------------------------------------- place and size */

  place(left: number, top: number, width: number, height: number, turn: number, size: PageSize): void {
    const { style } = this.el;
    style.transform = `translate(${left}px, ${top}px)`;
    if (width === this.width && height === this.height && turn === this.turn && size.width === this.size.width && size.height === this.size.height) return;
    style.width = `${width}px`;
    style.height = `${height}px`;
    [this.width, this.height, this.turn, this.size] = [width, height, turn, size];
    const [w, h] = turn % 2 ? [height, width] : [width, height];
    const up = this.upright.style;
    up.width = `${w}px`;
    up.height = `${h}px`;
    up.transform = turn === 0 ? '' : turn === 1 ? `translate(${width}px, 0) rotate(90deg)` : turn === 2 ? `translate(${width}px, ${height}px) rotate(180deg)` : `translate(0, ${height}px) rotate(270deg)`;
    this.letters.style.width = `${size.width * SET}px`;
    this.letters.style.height = `${size.height * SET}px`;
    this.letters.style.transform = `scale(${w / size.width / SET}, ${h / size.height / SET})`;
  }

  /** From the window to points on the upright page. */
  pointAt(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    const [a, b] = [(clientX - r.left) / (r.width || 1), (clientY - r.top) / (r.height || 1)];
    const [x, y] = this.turn === 0 ? [a, b] : this.turn === 1 ? [b, 1 - a] : this.turn === 2 ? [1 - a, 1 - b] : [1 - b, a];
    return { x: x * this.size.width, y: y * this.size.height };
  }
  /** A bar's box in the window. */
  rectOf(strip: Strip): DOMRect {
    const [cos, sin] = [Math.cos(strip.angle), Math.sin(strip.angle)];
    const corners = [[0, 0], [strip.length, 0], [strip.length, strip.height], [0, strip.height]].map(([l, h]) => [(strip.x + l * cos - h * sin) / this.size.width, (strip.y + l * sin + h * cos) / this.size.height]);
    const r = this.el.getBoundingClientRect();
    const at = corners.map(([x, y]) => (this.turn === 0 ? [x, y] : this.turn === 1 ? [1 - y, x] : this.turn === 2 ? [1 - x, 1 - y] : [y, 1 - x]));
    const xs = at.map(([x]) => r.left + x * r.width);
    const ys = at.map(([, y]) => r.top + y * r.height);
    return new DOMRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }

  /* ---------------------------------------------------------------------------------------------- the drawing */

  showBase(canvas: HTMLCanvasElement, scale: number): void {
    canvas.className = 'absolute inset-0 size-full';
    const old = this.base?.canvas;
    this.base = { canvas, scale, turn: this.turn };
    if (old && old !== canvas) {
      old.replaceWith(canvas);
      empty(old);
    } else if (!canvas.isConnected) this.paper.prepend(canvas);
    this.unsay();
  }
  showDetail(canvas: HTMLCanvasElement, part: { scale: number; x: number; y: number; width: number; height: number }): void {
    this.dropDetail();
    this.detail = { canvas, turn: this.turn, ...part };
    canvas.className = 'absolute';
    canvas.style.cssText = `left:${per(part.x)};top:${per(part.y)};width:${per(part.width)};height:${per(part.height)}`;
    this.paper.append(canvas);
  }
  dropDetail(): void {
    if (!this.detail) return;
    this.detail.canvas.remove();
    empty(this.detail.canvas);
    this.detail = null;
  }
  /** Lets go of the drawing; the letters and marks stay. */
  dropBase(): void {
    this.dropDetail();
    this.photos.replaceChildren();
    if (!this.base) return;
    this.base.canvas.remove();
    empty(this.base.canvas);
    this.base = null;
  }

  say(words: string): void {
    this.said ??= box('absolute inset-0 grid place-items-center p-6 text-center text-[length:var(--ds-text-base)] leading-5 opacity-70');
    this.said.textContent = words;
    this.el.insertBefore(this.said, this.upright);
  }
  unsay(): void {
    this.said?.remove();
    this.said = null;
  }

  /* ---------------------------------------------------------------------------------------------- night */

  setNight(on: boolean): void {
    this.night = on;
    // The paper goes dark and the letters light; colours keep their hue. A little short of black, which is hard on the eye.
    this.paper.style.filter = on ? 'invert(0.89) hue-rotate(180deg)' : '';
    this.el.classList.toggle('text-black', !on);
    this.el.classList.toggle('text-white', on);
    this.el.classList.toggle('bg-white', !on);
    this.el.classList.toggle('bg-transparent', on);
    if (!on) this.photos.replaceChildren();
    this.paintMarks();
  }
  /** Photographs as they are, over the page that was turned over. */
  showPhotos(pictures: HTMLCanvasElement[]): void {
    this.photos.replaceChildren(...pictures);
  }

  /* ---------------------------------------------------------------------------------------------- the letters */

  setWords(words: PageWords, ruler: Ruler): void {
    this.words = words;
    this.runs = [];
    const all = document.createDocumentFragment();
    let rest = 30_000;
    for (const block of words.blocks) {
      const group = document.createElement(block.as === 'text' ? 'p' : 'div');
      group.className = 'm-0';
      if (words.rtl) group.dir = 'rtl';
      for (let i = block.first; i <= block.last && rest > 0; i += 1) {
        const line = words.lines[i];
        const next = words.lines[i + 1];
        line.pieces.forEach((p, k) => {
          rest -= 1;
          const piece = words.pieces[p];
          const { family, width, space } = ruler.fontOf(piece);
          const run = document.createElement('span');
          // What parts two runs is not drawn, but a screen reader needs it.
          const gap = k < line.pieces.length - 1 ? (words.text.slice(words.pieceStart[p], words.pieceStart[line.pieces[k + 1]]).match(/\s$/) ? ' ' : '') : next && next.block === line.block && !next.lead ? '' : ' ';
          const text = document.createTextNode(piece.str + gap);
          this.runs[p] = text;
          run.append(text);
          run.dataset.run = String(p);
          if (piece.rtl) run.dir = 'rtl';
          run.className = 'absolute origin-top-left cursor-text';
          const [cos, sin] = [Math.cos(piece.angle), Math.sin(piece.angle)];
          const stretch = width ? piece.length / (width * piece.size) : 1;
          const x = piece.x + piece.up * piece.size * sin;
          const y = piece.y - piece.up * piece.size * cos;
          const high = (piece.up + piece.down) * piece.size * SET;
          run.style.cssText = `left:${(x * SET).toFixed(2)}px;top:${(y * SET).toFixed(2)}px;font:${(piece.size * SET).toFixed(2)}px/${high.toFixed(2)}px ${family};${space ? `word-spacing:${(space * piece.size * SET).toFixed(2)}px;` : ''}transform:${piece.angle ? `rotate(${piece.angle.toFixed(5)}rad) ` : ''}scaleX(${stretch.toFixed(5)})`;
          group.append(run);
        });
      }
      all.append(group);
    }
    this.letters.replaceChildren(all);
  }
  /** The text of a run, for the browser's selection. */
  run(piece: number): Text | null {
    return this.runs[piece] ?? null;
  }

  /* ---------------------------------------------------------------------------------------------- marks */

  private strip(s: Strip, className: string): HTMLDivElement {
    const el = box(cn('absolute origin-top-left', className));
    el.style.cssText = `left:${per(s.x / this.size.width)};top:${per(s.y / this.size.height)};width:${per(s.length / this.size.width)};height:${per(s.height / this.size.height)}${s.angle ? `;transform:rotate(${s.angle}rad)` : ''}`;
    return el;
  }
  setMarks(marks: DrawnMark[]): void {
    this.lines = marks;
    this.paintMarks();
  }
  private paintMarks(): void {
    const all: HTMLElement[] = [];
    for (const { mark, strips } of this.lines) {
      const look = markClass(mark, this.night);
      strips.forEach((s, i) => {
        const el = this.strip(s, look);
        el.dataset.mark = mark.id;
        all.push(el);
        if (!mark.noted || i !== strips.length - 1) return;
        // A sign at the end of the words says that there is a note or an answer, whatever the colour. Small and high enough
        // that the next word keeps its first letter.
        const dot = Math.min(7, 0.42 * s.height);
        const end = this.words?.rtl ? 0 : s.length;
        const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)];
        const sign = this.strip({ x: s.x + end * cos - dot / 2, y: s.y + end * sin - dot / 2, length: dot, height: dot, angle: 0 }, cn('min-h-1.5 min-w-1.5 rounded-full ring-1', this.night ? 'ring-black' : 'ring-white', HUE_MARK.dot[Math.min(7, Math.max(1, mark.hue ?? 3)) - 1]));
        all.push(sign);
      });
    }
    this.marks.replaceChildren(...all);
  }
  /** The mark under a point of the upright page; the one drawn last when several are. */
  markAt(x: number, y: number): string | null {
    const near = Math.min(6, (4 * this.size.width) / (this.width || 1));
    for (let i = this.lines.length - 1; i >= 0; i -= 1) {
      const { mark, strips } = this.lines[i];
      if (mark.as !== 'highlight') continue;
      for (const s of strips) {
        const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)];
        const along = (x - s.x) * cos + (y - s.y) * sin;
        const across = (y - s.y) * cos - (x - s.x) * sin;
        if (along >= -near && along <= s.length + near && across >= -1 && across <= s.height + 1) return mark.id;
      }
    }
    return null;
  }
  setPicked(strips: Strip[]): void {
    this.picked.replaceChildren(...strips.map((s) => this.strip(s, 'bg-current opacity-20')));
  }

  /* ---------------------------------------------------------------------------------------------- links, notes, fields */

  private fields: PageField[] = [];
  /** The form field under a point of the upright page: where it is in the window. */
  fieldAt(x: number, y: number): (() => DOMRect | null) | null {
    const [fx, fy] = [x / this.size.width, y / this.size.height];
    const field = this.fields.find(({ box: b }) => fx >= b.x && fx <= b.x + b.width && fy >= b.y && fy <= b.y + b.height);
    if (!field) return null;
    const { box: b } = field;
    return () => (this.el.isConnected ? this.rectOf({ x: b.x * this.size.width, y: b.y * this.size.height, length: b.width * this.size.width, height: b.height * this.size.height, angle: 0 }) : null);
  }

  setExtras(extras: PageExtras, written: { link: PageLink; strips: Strip[] }[]): void {
    this.fields = extras.fields;
    const all: HTMLElement[] = [];
    const place = (el: HTMLElement, b: PageLink['box']): void => {
      el.style.cssText = `left:${per(b.x)};top:${per(b.y)};width:${per(b.width)};height:${per(b.height)}`;
    };
    const linked = (link: PageLink, b: PageLink['box'], first: boolean): void => {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.link = '';
      el.className = `pointer-events-auto absolute m-0 cursor-pointer rounded-[var(--ds-radius-sm)] border-0 bg-transparent p-0 ${HOVER} ${FOCUS_RING}`;
      place(el, b);
      const to = link.url ? hostOf(link.url) : '';
      el.setAttribute('aria-label', this.wordsIn(b) || (to ? `Link to ${to}` : 'Link in this file'));
      if (to) el.title = to;
      if (!first) el.tabIndex = -1;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        this.calls.link(this.number, link);
      });
      all.push(el);
    };
    extras.links.forEach((link) => linked(link, link.box, true));
    for (const { link, strips } of written) {
      strips.forEach((s, i) => {
        const b = { x: s.x / this.size.width, y: s.y / this.size.height, width: s.length / this.size.width, height: s.height / this.size.height };
        if (!s.angle && !extras.links.some((l) => meet(l.box, b))) linked(link, b, i === 0);
      });
    }
    for (const field of extras.fields) if (field.value) all.push(this.filled(field, place));
    for (const note of extras.notes) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `pointer-events-auto absolute m-0 grid cursor-pointer place-items-center rounded-[var(--ds-radius-sm)] border-0 bg-transparent p-0 ${HOVER} ${FOCUS_RING}`;
      place(el, note.box);
      el.setAttribute('aria-label', note.by ? `Comment by ${note.by}` : 'Comment');
      if (note.sign) {
        el.style.minWidth = el.style.minHeight = '1.25rem';
        el.insertAdjacentHTML('beforeend', iconSvg('note', { size: 18 }));
      }
      el.addEventListener('click', (e) => {
        e.preventDefault();
        this.calls.note(this.number, note, el);
      });
      all.push(el);
    }
    this.pressed.replaceChildren(...all);
  }
  /** What a form's field says, when the file has no drawing of it. */
  private filled(field: PageField, place: (el: HTMLElement, b: PageField['box']) => void): HTMLElement {
    const el = box('absolute flex items-center overflow-hidden whitespace-pre-wrap font-sans [container-type:size]');
    place(el, field.box);
    const words = document.createElement('span');
    const high = field.box.height * this.size.height;
    const size = field.size || Math.min(12, high * 0.7);
    words.style.cssText = `font-size:${(100 * size) / high}cqh;line-height:1.2;padding:0 1cqh`;
    words.textContent = field.value ?? '';
    if (field.label) el.setAttribute('aria-label', field.label);
    el.append(words);
    return el;
  }
  private wordsIn(b: PageLink['box']): string {
    const { words } = this;
    if (!words) return '';
    const [l, r, t, d] = [b.x * words.width - 1, (b.x + b.width) * words.width + 1, b.y * words.height, (b.y + b.height) * words.height];
    return words.pieces
      .filter((p) => p.x >= l - p.length / 2 && p.x + p.length / 2 <= r && p.y >= t && p.y <= d + p.size / 2)
      .map((p) => p.str.trim())
      .join(' ')
      .slice(0, 120);
  }

  /* ---------------------------------------------------------------------------------------------- */

  end(): void {
    this.dropBase();
    this.el.remove();
    this.runs = [];
    this.words = null;
  }
}

const meet = (a: PageLink['box'], b: PageLink['box']): boolean => Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 0.002;
const hostOf = (url: string): string => {
  try {
    const at = new URL(url);
    return at.protocol === 'mailto:' ? decodeURIComponent(at.pathname) : at.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** A canvas keeps its memory until it is collected; one without size has none. */
export const empty = (canvas: HTMLCanvasElement): void => {
  canvas.width = 0;
  canvas.height = 0;
};
