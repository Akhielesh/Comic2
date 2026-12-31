// A slide as a picture: small ones for the list beside the page, and a large one when somebody asks about a slide that has
// no words. The slide is drawn as always and put into a picture as it stands, with its photos made small enough for it.
// Where a browser will not hand such a picture back, or fails at it, the slide's own pictures and words are laid on the
// canvas by hand.
import type { SlidePiece } from '../../../packages/platform-read/src/pptxText';
import type { SlideBook } from './slidesBook';
import { drawSlide, type DrawnSlide } from './slidesDraw';

const NOBODY = (): void => undefined;

/** Slides that are drawn only to be looked at by us: there for the browser, out of sight and out of reach. */
export const backstage = (): HTMLElement => {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.style.cssText = 'position:fixed;left:-20000px;top:0;contain:strict;width:6000px;height:4000px;overflow:hidden;pointer-events:none;visibility:visible';
  document.body.append(el);
  return el;
};

const imageOf = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Photos no larger than they are shown, as words inside the picture: from there nothing else can be reached. */
const inlined = new WeakMap<SlideBook, Map<string, Promise<string>>>();
const inline = (book: SlideBook, url: string, most: number): Promise<string> => {
  let own = inlined.get(book);
  if (!own) inlined.set(book, (own = new Map()));
  const key = `${most > 480 ? 'l' : 's'}${url}`;
  let was = own.get(key);
  if (!was) {
    was = imageOf(url).then((img) => {
      if (!img) return 'data:,';
      const wide = img.naturalWidth || 300;
      const high = img.naturalHeight || 150;
      const by = Math.min(1, most / Math.max(wide, high));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(wide * by));
      canvas.height = Math.max(1, Math.round(high * by));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    }).catch(() => 'data:,');
    own.set(key, was);
    // A long file has thousands; the last ones asked for are the ones asked for again.
    if (own.size > 120) own.delete(own.keys().next().value as string);
  }
  return was;
};

/** The app's own typefaces: a picture knows none of them, and decks made in the chat are set in them. */
const files = new Map<string, Promise<string>>();
const FACES_AT_MOST = 6;
const wordsOf = async (url: string): Promise<string> => {
  const answer = await fetch(url);
  if (!answer.ok) return '';
  const bytes = new Uint8Array(await answer.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8_192) text += String.fromCharCode(...bytes.subarray(i, i + 8_192));
  return btoa(text);
};
const ownFaces = async (xml: string): Promise<string> => {
  const found: Promise<string>[] = [];
  for (const sheet of document.styleSheets) {
    if ((sheet.ownerNode as HTMLElement | null)?.dataset?.slideFonts !== undefined) continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (typeof CSSFontFaceRule === 'undefined' || !(rule instanceof CSSFontFaceRule) || found.length >= FACES_AT_MOST) continue;
      const name = rule.style.getPropertyValue('font-family').replace(/["']/g, '');
      const address = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(rule.style.getPropertyValue('src'))?.[1];
      if (!name || !address || !xml.includes(name)) continue;
      const url = new URL(address, sheet.href ?? document.baseURI);
      if (url.origin !== window.location.origin) continue;
      let file = files.get(url.href);
      if (!file) files.set(url.href, (file = wordsOf(url.href).catch(() => '')));
      const weight = rule.style.getPropertyValue('font-weight') || '400';
      found.push(file.then((words) => (words ? `@font-face{font-family:"${name}";font-weight:${weight};src:url(data:font/woff2;base64,${words}) format("woff2")}` : '')));
    }
  }
  return (await Promise.all(found)).join('');
};

const BASE = '.slide-drawn{color:black;background:white;font:400 16px/normal sans-serif;text-align:start}*{animation:none!important}';
// Signs a picture's own language does not allow at all.
// eslint-disable-next-line no-control-regex
const UNSAID = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;

/** A slide written out with its photos in it; past this it is laid on the canvas by hand. */
const MOST_LETTERS = 60_000_000;

const asPicture = async (book: SlideBook, { el }: DrawnSlide, width: number): Promise<HTMLImageElement | null> => {
  const [w, h] = [book.deck.width, book.deck.height];
  let xml = new XMLSerializer().serializeToString(el).replace(UNSAID, '');
  const uses = new Map<string, number>();
  for (const url of xml.match(/blob:[^"')&\s]+/g) ?? []) uses.set(url, (uses.get(url) ?? 0) + 1);
  let size = xml.length;
  for (const [url, times] of uses) {
    const data = await inline(book, url, width > 480 ? 1_400 : 480);
    // The same photo hundreds of times over would be written out hundreds of times.
    if ((size += data.length * times) > MOST_LETTERS) return null;
    xml = xml.split(url).join(data);
  }
  const rules = (book.fonts.rules + (await ownFaces(xml))).replace(/[<&]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.round((width * h) / w)}" viewBox="0 0 ${w} ${h}"><style>${BASE}${rules}</style><foreignObject width="${w}" height="${h}">${xml}</foreignObject></svg>`;
  return imageOf(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
};

/** Whether a canvas gives such pictures back: Safari does not. Asked once. */
let gives: Promise<boolean> | null = null;
const givesBack = (): Promise<boolean> =>
  (gives ??= imageOf(`data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><foreignObject width="4" height="4"><div xmlns="http://www.w3.org/1999/xhtml" style="width:4px;height:4px;background:black"></div></foreignObject></svg>')}`).then((img) => {
    if (!img) return false;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const pen = canvas.getContext('2d');
    if (!pen) return false;
    pen.drawImage(img, 0, 0);
    try {
      return pen.getImageData(2, 2, 1, 1).data[3] > 0;
    } catch {
      return false;
    }
  }));

/** The slide's pictures and words where they stand, as well as a canvas can. */
const byHand = async (book: SlideBook, number: number, into: HTMLCanvasElement): Promise<void> => {
  const pen = into.getContext('2d');
  if (!pen) return;
  const [w, h] = [into.width, into.height];
  pen.fillStyle = 'white';
  pen.fillRect(0, 0, w, h);
  const slide = book.slide(number);
  const placed = slide.pieces.flatMap((p) => ('box' in p && p.box ? [{ p, x: p.box.x * w, y: p.box.y * h, width: p.box.width * w, height: p.box.height * h }] : []));
  for (const { p, x, y, width, height } of placed) {
    if (p.as !== 'picture' || !p.part) continue;
    const url = await book.pictureUrl(p.part);
    const img = url ? await imageOf(url) : null;
    if (img) pen.drawImage(img, x, y, width, height);
  }
  pen.fillStyle = 'black';
  pen.textBaseline = 'top';
  const write = (piece: SlidePiece, x: number, y: number, width: number, height: number): void => {
    if (piece.as !== 'words') return;
    const size = Math.max(w / 60, Math.min(piece.role === 'title' ? w / 22 : w / 36, height / Math.max(1, piece.lines.length) / 1.3));
    pen.font = `${piece.role === 'title' ? 600 : 400} ${size}px system-ui, sans-serif`;
    let top = y;
    for (const { text } of piece.lines) {
      let line = '';
      for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && pen.measureText(next).width > width) {
          pen.fillText(line, x, top, width);
          top += size * 1.25;
          line = word;
        } else line = next;
      }
      pen.fillText(line, x, top, width);
      top += size * 1.4;
      if (top > y + height) return;
    }
  };
  for (const { p, x, y, width, height } of placed) write(p, x, y, width, height);
};

/** Draw slide `number` into the canvas at the width it has. `exact` is for one whose pixels are read again. */
export const slidePicture = async (book: SlideBook, number: number, drawn: DrawnSlide | null, into: HTMLCanvasElement, signal: AbortSignal, exact: boolean): Promise<void> => {
  const { width } = into;
  const height = Math.max(1, Math.round((width * book.deck.height) / book.deck.width));
  let stage: HTMLElement | null = null;
  let own = drawn;
  try {
    let picture: HTMLImageElement | null = null;
    if (!exact || (await givesBack())) {
      if (!own) {
        stage = backstage();
        own = await drawSlide(book, number, stage, NOBODY, signal);
      }
      await own.ready;
      signal.throwIfAborted();
      picture = await asPicture(book, own, width);
      signal.throwIfAborted();
    }
    into.height = height;
    if (!picture) return await byHand(book, number, into);
    const pen = into.getContext('2d');
    if (!pen) return;
    pen.fillStyle = 'white';
    pen.fillRect(0, 0, width, height);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, 0, 0, width, height);
  } finally {
    if (own !== drawn) own?.end();
    stage?.remove();
  }
};
