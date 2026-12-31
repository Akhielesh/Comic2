// One slide as an element of the page, in its own size (the stage lays it on the screen larger or smaller). The renderer
// draws it from washed parts; what it leaves behind that is not ours to show is put right here: links become something the
// reader is told about, signs of old picture fonts become characters, boxes with English words about errors become quiet
// ones, charts become pictures. A slide that cannot be drawn is told in its words and pictures instead.
import { genericOf } from '../../../services/reader/slideFonts';
import { fillNumbers, valueSays } from '../../../packages/platform-read/src/chartPlain';
import { isSignFont, signs } from '../../../packages/platform-read/src/symbols';
import { morePoints, type SlidePiece, type SlideText } from '../../../packages/platform-read/src/pptxText';
import { NO_PICTURE, type SlideBook } from './slidesBook';
import { chartPicture } from './slidesCharts';
import './slides.css';

export type Follow = { url: string } | { slide: number };

export interface DrawnSlide {
  readonly number: number;
  readonly el: HTMLElement;
  /** Told in words: it could not be drawn, or has more on it than this device should draw. */
  readonly plain: '' | 'failed' | 'many';
  /** Something on it is missing. */
  readonly partly: boolean;
  /** Its pictures and charts are there, or never will be. */
  readonly ready: Promise<void>;
  end(): void;
}

/** More to draw than this many shapes (`SlideText.shapes`) and a slide holds the page still for seconds. */
const MOST_SHAPES = { large: 2_500, small: 900 };
/** Lines, cells and pictures of a slide told in words: past these it says that there is more. */
const MOST_TOLD = 3_000;
/** A picture that does not come is not waited for all day. */
const READY_MS = 12_000;

const FALLEN = new Set(['Render Error', 'Image not found', 'Missing image reference', 'No image data', 'Video', 'Audio', 'Chart not found', 'Chart render error']);
const isFallen = (el: HTMLElement): boolean => {
  const said = el.textContent ?? '';
  return said.length < 80 && (FALLEN.has(said) || said.startsWith('Unsupported format')) && (el.style.borderStyle === 'dashed' || said === 'Chart render error');
};
const quietBox = (): HTMLElement => {
  const el = document.createElement('div');
  el.dataset.out = '';
  el.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:rgb(127 127 127 / 14%);color:rgb(110 110 110);font:500 14px/1.3 system-ui,sans-serif;text-align:center;padding:8px';
  el.textContent = 'This picture cannot be shown';
  return el;
};
/** In place of a picture that is not there: its own place stays, and says so where there is room for words. */
const putQuiet = (over: HTMLElement): void => {
  const box = quietBox();
  if (over.textContent?.includes('hart')) box.textContent = 'This chart cannot be shown';
  const [w, h] = over.isConnected ? [over.offsetWidth, over.offsetHeight] : [Number.parseFloat(over.style.width), Number.parseFloat(over.style.height)];
  if ((w && w < 150) || (h && h < 40)) box.textContent = '';
  over.style.border = '';
  over.style.backgroundColor = '';
  over.replaceChildren(box);
};

const press = (el: HTMLElement, follow: () => void): void => {
  el.setAttribute('role', 'link');
  el.tabIndex = 0;
  el.addEventListener('click', (e) => {
    // Words marked across a link are not a press on it.
    if (window.getSelection()?.isCollapsed === false) return;
    e.preventDefault();
    follow();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    follow();
  });
};

/** What the renderer drew, made fit for this page. */
export const tidySlide = (root: HTMLElement, onLink: (to: Follow) => void): { fallen: number } => {
  let fallen = 0;
  for (const a of root.querySelectorAll('a')) {
    const url = a.getAttribute('href') ?? '';
    a.removeAttribute('href');
    a.removeAttribute('target');
    if (!url) continue;
    a.dataset.link = '';
    a.title = url;
    press(a, () => onLink({ url }));
  }
  for (const el of root.querySelectorAll<HTMLElement>('div')) {
    if (el.childElementCount === 0 && el.textContent && isFallen(el)) {
      fallen += 1;
      putQuiet(el);
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[style*="font-family"]')) {
    const family = el.style.fontFamily;
    const first = /^\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/.exec(family);
    const name = (first?.[1] ?? first?.[2] ?? first?.[3] ?? '').trim();
    if (isSignFont(name)) {
      for (const node of el.childNodes) if (node.nodeType === 3) (node as Text).data = signs((node as Text).data, name);
      el.style.fontFamily = 'system-ui, sans-serif';
    } else if (!/(?:^|,)\s*(?:sans-serif|serif|monospace|cursive|fantasy|system-ui)\s*(?:,|$)/.test(family)) el.style.fontFamily = `${family}, ${genericOf(name)}`;
  }
  // The sign of a list is a piece of its own at the head of its line: not among the words that are marked and copied.
  for (const sign of root.querySelectorAll<HTMLElement>('div > span:first-child')) {
    const said = sign.textContent ?? '';
    if (sign.childElementCount || !/^\S{1,8}\s$/.test(said) || !sign.nextElementSibling || !(sign.style.whiteSpace === 'pre' || !sign.style.fontFamily)) continue;
    sign.dataset.out = '';
  }
  for (const img of root.querySelectorAll('img')) tidyPicture(img);
  return { fallen };
};
const tidyPicture = (img: HTMLImageElement): void => {
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The table of numbers under a chart is of the page, not of the chart's picture. */
const fillTables = (root: HTMLElement, formats: readonly string[]): void => {
  if (!formats.length) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode as Text;
    if (node.data.length > 12 && node.data.includes('.')) {
      const filled = fillNumbers(node.data, formats);
      if (filled !== node.data) node.data = filled;
    }
  }
};
const settleCharts = (book: SlideBook, root: HTMLElement, formats: readonly string[]): void => {
  const own = [...book.charts].filter((c) => !c.isDisposed() && root.contains(c.getDom()));
  for (const chart of own) {
    const at = chart.getDom();
    try {
      const img = chartPicture(chart, book.small ? 2 : 3, formats);
      tidyPicture(img);
      at.replaceChildren(img);
    } catch {
      putQuiet(at);
    }
    book.charts.delete(chart);
  }
};

/** Pictures come after the slide. One that is not there, or that this browser cannot read, leaves its place empty. */
const watchPictures = (book: SlideBook, root: HTMLElement): (() => void) => {
  const missing = (): string | undefined => book.pictures.get(NO_PICTURE);
  const see = (img: HTMLImageElement): void => {
    tidyPicture(img);
    const gone = (): void => {
      const holder = img.parentElement;
      if (holder) putQuiet(holder);
    };
    if (missing() && img.src === missing()) return gone();
    if (img.complete && img.naturalWidth === 0 && img.src) img.decode().catch(gone);
    img.addEventListener('error', gone, { once: true });
  };
  const watch = new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node instanceof HTMLImageElement) see(node);
        else node.querySelectorAll('img').forEach(see);
        if (node.textContent && isFallen(node)) putQuiet(node);
        const holder = node.parentElement;
        if (holder && holder !== root && isFallen(holder)) putQuiet(holder);
      }
  });
  watch.observe(root, { childList: true, subtree: true });
  root.querySelectorAll('img').forEach(see);
  return () => watch.disconnect();
};

/**
 * Draw a slide into `into`, which must be in the page: the renderer measures there. Nothing else may happen between its
 * drawing and that, or its charts stay empty.
 */
export const drawSlide = async (book: SlideBook, number: number, into: HTMLElement, onLink: (to: Follow) => void, signal: AbortSignal): Promise<DrawnSlide> => {
  const own = book.slide(number);
  if (!book.engine) return plainSlide(book, number, into, 'failed');
  if (own.shapes > (book.small ? MOST_SHAPES.small : MOST_SHAPES.large)) return plainSlide(book, number, into, 'many');
  book.drawing += 1;
  let done = false;
  const finish = (): void => {
    if (!done) book.drawing -= 1;
    done = true;
  };
  try {
    const here = await book.bring(number);
    signal.throwIfAborted();
    const data = here ? book.slideData(number) : undefined;
    if (!data) {
      finish();
      return plainSlide(book, number, into, 'failed');
    }
    let failed = 0;
    const handle = book.engine.renderSlide(book.presentation, data, {
      externalMedia: 'block',
      pdfjs: false,
      mediaUrlCache: book.pictures,
      chartInstances: book.charts,
      onNodeError: () => void (failed += 1),
      onNavigate: ({ slideIndex, url }) => {
        if (window.getSelection()?.isCollapsed === false) return;
        if (slideIndex !== undefined) {
          const to = book.numberAt(slideIndex);
          if (to) onLink({ slide: to });
        } else if (url) onLink({ url });
      }
    });
    const el = handle.element;
    // Everything on it fell over: words are better than an empty slide.
    if (failed && failed >= data.nodes.length) {
      handle.dispose();
      finish();
      return plainSlide(book, number, into, 'failed');
    }
    el.classList.add('slide-drawn');
    into.append(el);
    tidySlide(el, onLink);
    const formats = book.formats(number);
    fillTables(el, formats);
    const stopWatching = watchPictures(book, el);
    const ready = (async () => {
      await Promise.race([handle.ready, pause(READY_MS)]);
      if (!el.isConnected) return;
      settleCharts(book, el, formats);
      const pictures = [...el.querySelectorAll('img')].filter((img) => !img.complete);
      await Promise.race([Promise.all(pictures.map((img) => img.decode().catch(() => undefined))), pause(READY_MS)]);
    })().catch(() => undefined).finally(finish);
    return {
      number,
      el,
      plain: '',
      partly: failed > 0,
      ready,
      end: () => {
        stopWatching();
        handle.dispose();
        el.remove();
        finish();
      }
    };
  } catch (error) {
    finish();
    if (signal.aborted) throw error;
    return plainSlide(book, number, into, 'failed');
  }
};

/* ------------------------------------------------------------------------------------------------ in words */

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
};
const pieceEl = (book: SlideBook, piece: SlidePiece, waits: Promise<unknown>[], room: { left: number }): HTMLElement | null => {
  room.left -= 1;
  if (piece.as === 'words') {
    const holder = make('div', '', 'slide-piece');
    for (const line of piece.lines.slice(0, Math.max(0, room.left))) {
      room.left -= 1;
      const p = make('p');
      p.dir = line.direction ?? 'auto';
      p.style.setProperty('--in', String(line.level));
      if (line.mark) {
        const mark = make('i', line.mark);
        mark.dataset.out = '';
        p.append(mark);
      }
      p.append(line.text);
      holder.append(p);
    }
    return holder;
  }
  if (piece.as === 'table') {
    const table = make('table', '', 'slide-piece');
    piece.rows.forEach((row, i) => {
      if (room.left <= 0) return;
      const tr = make('tr');
      for (const words of row.slice(0, room.left)) {
        room.left -= 1;
        const cell = make(i === 0 && piece.head ? 'th' : 'td', words);
        cell.dir = 'auto';
        tr.append(cell);
      }
      table.append(tr);
    });
    return table;
  }
  if (piece.as === 'picture' && piece.part) {
    const holder = make('div', '', 'slide-piece');
    const img = make('img');
    img.alt = piece.alt ?? '';
    waits.push(
      book.pictureUrl(piece.part).then(async (url) => {
        if (!url) return void holder.replaceChildren(...(piece.alt ? [make('p', piece.alt)] : []));
        img.src = url;
        holder.append(img);
        await img.decode().catch(() => img.remove());
      }, () => undefined)
    );
    return holder;
  }
  if (piece.as === 'chart') {
    const table = make('table', '', 'slide-piece');
    if (piece.title) table.append(make('caption', piece.title));
    const head = make('tr');
    head.append(make('th'), ...piece.series.map((s) => make('th', s.name)));
    table.append(head);
    piece.labels.forEach((label, i) => {
      const tr = make('tr');
      tr.append(make('th', label), ...piece.series.map((s) => make('td', valueSays(s, i))));
      if (piece.more && i === piece.labels.length - 1) {
        const between = make('tr');
        const cell = make('td', morePoints(piece.more));
        cell.colSpan = piece.series.length + 1;
        between.append(cell);
        table.append(between);
      }
      table.append(tr);
    });
    return table;
  }
  return 'alt' in piece && piece.alt ? make('p', piece.alt, 'slide-piece') : null;
};
const titleOf = (piece: SlidePiece): boolean => piece.as === 'words' && piece.role === 'title';

/** The slide in its words, tables and pictures, one under the other. Longer than the slide it goes on past its foot. */
export const plainSlide = (book: SlideBook, number: number, into: HTMLElement, why: 'failed' | 'many'): DrawnSlide => {
  const own: SlideText = book.slide(number);
  const el = make('div', '', 'slide-drawn slide-plain');
  el.style.width = `${book.deck.width}px`;
  el.style.setProperty('--plain-size', `${Math.round(book.deck.width / 48)}px`);
  const waits: Promise<unknown>[] = [];
  const room = { left: MOST_TOLD };
  if (own.title && !own.pieces.some(titleOf)) {
    const said = own.pieces.some((p) => p.as === 'words' && p.lines.some((l) => l.text === own.title));
    if (!said) el.append(make('h3', own.title));
  }
  for (const piece of own.pieces) {
    if (room.left <= 0) break;
    if (titleOf(piece) && piece.as === 'words') {
      const h = make('h3', piece.lines.map((l) => l.text).join('\n'));
      h.dir = 'auto';
      el.append(h);
      continue;
    }
    const drawn = pieceEl(book, piece, waits, room);
    if (drawn) el.append(drawn);
  }
  if (room.left <= 0) {
    const rest = make('p', 'There is more on this slide than can be shown here. Download the file to see all of it.', 'slide-piece');
    rest.dataset.out = '';
    el.append(rest);
  }
  into.append(el);
  const ready = Promise.race([Promise.all(waits), pause(READY_MS)]).then(() => undefined);
  return { number, el, plain: why, partly: false, ready, end: () => el.remove() };
};
