// What the image results card knows without drawing anything: which pictures are safe to show, how big they are, how
// they sit in rows, how an older turn's picture list becomes this card, and the small copy a board keeps.

import type { ChatArtifact, ChatToolImage, ImageResultsArtifact } from '../../../apiTypes';
import { isGeneratedImage } from '../../../services/chatLibrary';

export const IMAGE_RESULTS = 'image_results';
/** More than this in one card is a data mistake, not a result. */
const MAX_PICTURES = 60;

export interface CardPicture {
  /** Safe to put in `src`. */
  src: string;
  thumb?: string;
  title: string;
  /** Who it is from, in words. */
  source?: string;
  /** The page it is on. */
  pageUrl?: string;
  /** Its own size, when known. */
  size?: { width: number; height: number };
  /** The licence its source states, and who made it. Nothing here means nobody said. */
  licence?: { name: string; url?: string; author?: string };
}

const text = (v: unknown, max = 300): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const side = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 100_000 ? v : 0);
const isPage = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//i.test(v);

/**
 * A picture address that may become an `src`: the web, a picture carried inline, a blob or this site. Pictures come
 * from tools and models, so anything else is dropped. Plain http is asked for over https, because a secure page may
 * not load it and most sites serve both.
 */
export const safePictureSrc = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const url = raw.trim();
  if (/^http:\/\//i.test(url)) return `https://${url.slice(7)}`;
  if (/^(https:\/\/|blob:|data:image\/)/i.test(url)) return url;
  return url.startsWith('/') ? (url.startsWith('//') ? `https:${url}` : url) : undefined;
};

/** "https://www.nasa.gov/x" is "nasa.gov" to a person. */
export const hostOfPage = (url: string | undefined): string | undefined => {
  if (!isPage(url)) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
};

// ── A picture's own size, read from the first bytes of an inline picture ─────────────────────────────

const HEAD_CHARS = 64 * 1024;

/** The size written in a PNG, JPEG, WebP or GIF header. Made pictures arrive inline, so their space is known at once. */
export const inlinePictureSize = (url: string): { width: number; height: number } | undefined => {
  const m = /^data:image\/[\w.+-]+;base64,/i.exec(url.slice(0, 64));
  if (!m || typeof atob !== 'function') return undefined;
  let head: string;
  try {
    const chunk = url.slice(m[0].length, m[0].length + HEAD_CHARS);
    head = atob(chunk.slice(0, chunk.length - (chunk.length % 4)));
  } catch {
    return undefined;
  }
  const at = (i: number) => head.charCodeAt(i);
  const be = (i: number) => (at(i) << 8) | at(i + 1);
  const le = (i: number) => at(i) | (at(i + 1) << 8);
  const sized = (width: number, height: number) => (side(width) && side(height) ? { width, height } : undefined);
  if (head.startsWith('\x89PNG')) return sized(be(16) * 65536 + be(18), be(20) * 65536 + be(22));
  if (head.startsWith('GIF8')) return sized(le(6), le(8));
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') {
    const kind = head.slice(12, 16);
    if (kind === 'VP8 ') return sized(le(26) & 0x3fff, le(28) & 0x3fff);
    if (kind === 'VP8L') return sized(1 + (le(21) & 0x3fff), 1 + (((at(24) & 0xf) << 10) | (at(23) << 2) | (at(22) >> 6)));
    if (kind === 'VP8X') return sized(1 + le(24) + at(26) * 65536, 1 + le(27) + at(29) * 65536);
    return undefined;
  }
  if (at(0) !== 0xff || at(1) !== 0xd8) return undefined;
  for (let i = 2; i + 9 < head.length; ) {
    if (at(i) !== 0xff) return undefined;
    const marker = at(i + 1);
    // The frame headers hold the size (C4, C8 and CC are tables, not frames).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return sized(be(i + 7), be(i + 5));
    i += 2 + be(i + 2);
  }
  return undefined;
};

/** The pictures of a card, checked: a malformed one is left out, the same one is listed once. */
export const readPictures = (data: ImageResultsArtifact | null | undefined): CardPicture[] => {
  const list: unknown[] = Array.isArray(data?.images) ? data.images : [];
  const seen = new Set<string>();
  const out: CardPicture[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const img = entry as ImageResultsArtifact['images'][number];
    const src = safePictureSrc(img.url);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    const pageUrl = isPage(img.pageUrl) ? img.pageUrl : isPage(img.source) ? img.source : undefined;
    const width = side(img.width);
    const height = side(img.height);
    const licence = data?.generated ? '' : text(img.license, 60);
    out.push({
      src,
      thumb: safePictureSrc(img.thumbnail),
      title: text(img.title),
      // On a made picture `source` is an internal id, not something to read.
      source: (isPage(img.source) || data?.generated ? undefined : text(img.source, 60)) || hostOfPage(pageUrl),
      pageUrl,
      size: width && height ? { width, height } : inlinePictureSize(src),
      ...(licence ? { licence: { name: licence, url: isPage(img.licenseUrl) ? img.licenseUrl : undefined, author: text(img.author, 120) || undefined } } : {})
    });
    if (out.length === MAX_PICTURES) break;
  }
  return out;
};

/** The line to put next to a picture that is used somewhere: title, author, licence and links. */
export const creditLine = (p: CardPicture): string | undefined => {
  if (!p.licence) return undefined;
  const { name, url, author } = p.licence;
  return [`"${p.title || 'Untitled'}"${author ? ` by ${author}` : ''}${p.source ? `, from ${p.source}` : ''}`, `${name}${url ? ` (${url})` : ''}`, p.pageUrl].filter(Boolean).join('. ');
};

/** "From nasa.gov", "From nasa.gov and esa.int", "From nasa.gov, esa.int and 3 more sites". */
export const fromWords = (pictures: readonly CardPicture[]): string => {
  const names = [...new Set(pictures.map((p) => p.source).filter((s): s is string => Boolean(s)))];
  if (!names.length) return '';
  if (names.length === 1) return `From ${names[0]}`;
  if (names.length === 2) return `From ${names[0]} and ${names[1]}`;
  return `From ${names[0]}, ${names[1]} and ${names.length - 2} more ${names.length === 3 ? 'site' : 'sites'}`;
};

/** "1,200 by 960 px". Only when the source or the picture itself says so. */
export const sizeWords = (size: CardPicture['size']): string => (size ? `${size.width.toLocaleString('en')} by ${size.height.toLocaleString('en')} px` : '');

/** What to ask for to get more of the same. A made picture is not looked for. */
export const moreLikeWords = (p: CardPicture, query?: string): string => `Find more pictures like ${p.title ? `“${p.title}”` : query ? `these of ${query}` : 'this one'}${p.pageUrl ? ` (${p.pageUrl})` : ''}`;

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────────

/** A picture whose size nobody told us. */
export const UNKNOWN_RATIO = 4 / 3;
export const ROW_GAP = 8;
/** A row is never taller than this many times the height asked for, even if it then stops short of the edge. */
const MAX_STRETCH = 1.6;

export interface PictureRow {
  height: number;
  cells: { index: number; width: number }[];
}

/** The ratio a picture is laid out at. A found panorama or a tall strip is trimmed a little; a made one never is. */
export const layoutRatio = (p: Pick<CardPicture, 'size'>, whole = false): number => {
  const r = p.size ? p.size.width / p.size.height : UNKNOWN_RATIO;
  return whole ? Math.min(6, Math.max(0.2, r)) : Math.min(3, Math.max(0.5, r));
};

const rowHeight = (ratios: number[], width: number, gap: number) => (width - gap * (ratios.length - 1)) / ratios.reduce((a, b) => a + b, 0);

/** Whole pixels that add up to exactly the row's width. */
const cellWidths = (ratios: number[], height: number, inner: number, full: boolean): number[] => {
  let edge = 0;
  let placed = 0;
  const sum = ratios.reduce((a, b) => a + b, 0);
  return ratios.map((r) => {
    edge += full ? (r / sum) * inner : r * height;
    const w = Math.round(edge) - placed;
    placed += w;
    return w;
  });
};

/**
 * Rows of equal-height pictures that fill the width. Every way of breaking the list into rows is weighed and the one
 * whose rows sit closest to `targetHeight` wins, so the last row is not left with one stretched picture.
 */
export const justifiedRows = (ratios: readonly number[], width: number, targetHeight: number, gap = ROW_GAP): PictureRow[] => {
  const total = Math.floor(width);
  if (!ratios.length || total <= 0 || targetHeight <= 0) return [];
  const n = ratios.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(0);
  best[0] = 0;
  for (let end = 1; end <= n; end += 1) {
    for (let start = end - 1; start >= 0; start -= 1) {
      const h = rowHeight(ratios.slice(start, end), total, gap);
      const off = h / targetHeight - 1;
      const cost = best[start] + (h > targetHeight * MAX_STRETCH ? 4 + off : off * off * (off < 0 ? 2 : 1));
      if (cost < best[end]) {
        best[end] = cost;
        from[end] = start;
      }
      if (h < targetHeight / 2.5 && end - start > 1) break;
    }
  }
  const rows: PictureRow[] = [];
  for (let end = n; end > 0; end = from[end]) {
    const start = from[end];
    const row = ratios.slice(start, end);
    const natural = rowHeight(row, total, gap);
    const full = natural <= targetHeight * MAX_STRETCH;
    const height = Math.max(1, full ? natural : targetHeight * MAX_STRETCH);
    const widths = cellWidths(row, height, total - gap * (row.length - 1), full);
    rows.unshift({ height: Math.round(height), cells: widths.map((w, i) => ({ index: start + i, width: w })) });
  }
  return rows;
};

/** The one row of the compact card: as many pictures as fit at about `targetHeight`, filling the width. */
export const singleRow = (ratios: readonly number[], width: number, targetHeight: number, gap = ROW_GAP): PictureRow | null => {
  if (!ratios.length || width <= 0) return null;
  let take = 1;
  while (take < ratios.length && rowHeight(ratios.slice(0, take + 1), width, gap) >= targetHeight * 0.85) take += 1;
  return justifiedRows(ratios.slice(0, take), width, Math.max(targetHeight, Math.min(targetHeight * 1.3, rowHeight(ratios.slice(0, take), width, gap))), gap)[0] ?? null;
};

/** The box of a card with one picture: as wide as there is room for, no taller than `maxHeight`, never blown up. */
export const singleBox = (p: Pick<CardPicture, 'size'>, width: number, maxHeight: number, whole = false): { width: number; height: number } => {
  const known = p.size;
  // A found picture of unknown size is often a small one (a flag, an icon): it gets a modest box, not a big empty one.
  const room = Math.max(1, Math.floor(Math.min(width, known ? known.width : whole ? width : 360)));
  const ratio = known ? known.width / known.height : UNKNOWN_RATIO;
  const height = Math.min(room / ratio, maxHeight);
  return { width: Math.round(Math.min(room, height * ratio)), height: Math.round(height) };
};

// ── Older turns ──────────────────────────────────────────────────────────────────────────────────────

/**
 * A turn's `images` list as image results cards, for the chats saved before this card existed and for the tools that
 * still answer with a plain picture (a flag, a recipe photo, a plot, a made picture). Made and found pictures get a
 * card each. A picture one of the turn's own image results already shows is left out, so nothing is drawn twice.
 * Nothing stored changes.
 */
export const imagesToArtifacts = (images: readonly ChatToolImage[] | undefined, shown: readonly ChatArtifact[] | undefined = undefined): ChatArtifact[] => {
  if (!Array.isArray(images) || !images.length) return [];
  const already = new Set<unknown>();
  for (const a of shown ?? []) {
    if (a?.type !== IMAGE_RESULTS) continue;
    const list = (a.data as ImageResultsArtifact | null)?.images;
    if (Array.isArray(list)) for (const img of list) already.add(img?.url);
  }
  const left = images.filter((img) => img && typeof img.url === 'string' && !already.has(img.url));
  const card = (generated: boolean): ChatArtifact[] => {
    const mine = left.filter((img) => isGeneratedImage(img) === generated);
    if (!mine.length) return [];
    const data: ImageResultsArtifact = { ...(generated ? { generated: true } : {}), images: mine };
    return [{ type: IMAGE_RESULTS, data }];
  };
  return [...card(true), ...card(false)];
};

// ── The copy a board keeps ───────────────────────────────────────────────────────────────────────────

/** Boards live in the browser's small store. An inline picture longer than this is kept as a smaller copy. */
export const PIN_INLINE_MAX_CHARS = 160_000;

/** Drawn at most `maxSide` px a side. WebP where the browser can write it; JPEG otherwise. */
const redraw = (img: HTMLImageElement, maxSide: number): string | null => {
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL('image/webp', 0.8);
  if (webp.startsWith('data:image/webp')) return webp;
  // JPEG has no see-through parts, so they become paper white.
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
};

/** A smaller copy of an inline picture that is on the page right now; null when it cannot be made. */
const smallerCopy = (src: string, maxSide: number): string | null => {
  if (typeof document === 'undefined') return null;
  const img = Array.from(document.images).find((i) => i.naturalWidth > 0 && i.src.length === src.length && i.src === src);
  if (!img) return null;
  try {
    // A busy picture needs a smaller copy than a plain one to stay within the budget.
    for (const size of [maxSide, maxSide * 0.75, maxSide * 0.5]) {
      const copy = redraw(img, size);
      if (copy && copy.length <= PIN_INLINE_MAX_CHARS) return copy;
    }
  } catch {
    // The browser would not let the picture be read back.
  }
  return null;
};

/** The card as a board keeps it: the same pictures, with large inline ones as smaller copies. */
export const boardCopy = (data: ImageResultsArtifact, shrink: (src: string, maxSide: number) => string | null = smallerCopy): ImageResultsArtifact => {
  const images = Array.isArray(data?.images) ? data.images : [];
  const maxSide = images.length > 1 ? 560 : 960;
  return {
    ...data,
    title: data.title || (data.query ? `Pictures of ${data.query}` : images.length === 1 ? text(images[0]?.title, 60) || 'Picture' : 'Pictures'),
    images: images.flatMap((img) => {
      if (typeof img?.url !== 'string' || !img.url.startsWith('data:') || img.url.length <= PIN_INLINE_MAX_CHARS) return [img];
      const small = shrink(img.url, maxSide);
      // Better one picture missing from the board than a store so full that no board can be saved again.
      return small && small.length < img.url.length ? [{ ...img, url: small, width: undefined, height: undefined }] : [];
    })
  };
};

/**
 * What WidgetFrame pins. `data` is worked out when it is read, which is when the person presses Pin: shrinking a
 * picture on every render would be waste.
 */
export const imageSnapshot = (data: unknown): { type: string; data: unknown } => {
  let copy: ImageResultsArtifact | undefined;
  return {
    type: IMAGE_RESULTS,
    get data() {
      copy ??= boardCopy(data as ImageResultsArtifact);
      return copy;
    }
  };
};
