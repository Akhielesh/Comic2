// The words of a PDF for the assistant, for the library and for the reader's contents list. One section a page, in reading
// order: columns one after the other, a table as rows with bars, words that a line's end cut in two made whole. Page numbers
// are left out, and running heads and feet are given once, on the first page they stand on (pdfLayout.ts furnitureOf).
//
//   pdfToText(blob, { signal, range, progress, password })   a file's words (packages/platform-read/src/contract.ts)
//   extractPdfText(blob, doc, range, signal)                 the same for services/library/text.ts
//   readPage(open, 12), pageName, outlineOf                  the parts the reader uses itself (components/reader/adapters/pdf*)
//
// Works in a worker, on the page (it lets go of the page between two breaths) and in Node. `signal` stops it at the next
// page and ends its worker.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { READ_CAPS, READ_CAPS_SMALL } from '../../packages/platform-read/src/caps';
import { ReadRefusal, type ReadSection, type ReadText, type RefusalCode } from '../../packages/platform-read/src/contract';
import type { TextExtractor } from '../library/text';
import { commentsIn, writtenIn, type RawNote } from './pdfFields';
import { withJoined } from './pdfJoined';
import { openPdf, type OpenPdf, type OpenPdfOptions, type PdfSource } from './pdfEngine';
import { edgesOf, furnitureOf, hasWords, layoutPage, plainWords, type PageEdges, type PageWords, type RawPage } from './pdfLayout';
import { placeToAt } from './place';
import { ReaderError } from './types';

/** How far on either side a running head is looked for. */
const NEAR = 8;
/** Pages asked of the worker before the first of them is back. */
const AHEAD = 6;
/** Pages without words that are looked at to tell a scan from an empty page. */
const LOOKED_AT = 8;
const MOST_ENTRIES = 3000;
/** Pages without words that are given by number. */
const MOST_WORDLESS = 200;

interface ReadPage {
  page: PDFPageProxy;
  words: PageWords;
  /** What people wrote beside the text (pdfFields.ts). */
  comments: string[];
  /** Everything on it was filled in or typed on: the page itself is a picture, or blank. */
  onlyFilled: boolean;
}
/** One page's words, laid out, with what was filled in or typed onto it. */
export const readPage = async (pdf: PDFDocumentProxy, number: number): Promise<ReadPage> => {
  const page = await pdf.getPage(number);
  // The letters stay as the file has them: each must be found again at the place it was drawn.
  const [content, notes] = await Promise.all([
    (page.getTextContent({ disableNormalization: true, includeMarkedContent: false }) as unknown as Promise<RawPage>).then((words) => withJoined(page, words)),
    (page.getAnnotations({ intent: 'display' }) as Promise<RawNote[]>).catch((): RawNote[] => [])
  ]);
  const filled = writtenIn(notes);
  const words = layoutPage(filled.length ? { ...content, items: [...content.items, ...filled] } : content, page.getViewport({ scale: 1 }));
  return { page, words, comments: commentsIn(notes), onlyFilled: filled.length > 0 && !content.items.some((i) => 'str' in i && i.str.trim()) };
};

/** "Page 14", and what is printed on it when that is something else: "Page 14 (p. xii)". */
export const pageName = (number: number, labels: readonly string[] | null | undefined): string => {
  const printed = labels?.[number - 1]?.trim();
  return printed && printed !== String(number) && printed.length <= 12 ? `Page ${number} (p. ${printed})` : `Page ${number}`;
};

/** Labels that only count from 1 say nothing new. */
export const labelsOf = async (pdf: PDFDocumentProxy): Promise<string[] | null> => {
  const labels = await pdf.getPageLabels().catch(() => null);
  return labels && labels.some((l, i) => l && l !== String(i + 1)) ? labels : null;
};

/* ------------------------------------------------------------------------------------------------ contents */

export interface PdfOutlineItem {
  title: string;
  depth: number;
  page: number;
  /** How far down the page, 0 to 1. */
  down?: number;
}

type Destination = string | unknown[] | null;
/** The page a link inside the file goes to, and how far down it. Null when it goes nowhere. */
export const placeOf = async (pdf: PDFDocumentProxy, to: Destination): Promise<{ page: number; down?: number } | null> => {
  try {
    const dest = typeof to === 'string' ? await pdf.getDestination(to) : to;
    if (!Array.isArray(dest) || !dest.length) return null;
    const [target, how, ...rest] = dest as [unknown, { name?: string } | undefined, ...unknown[]];
    const index = typeof target === 'number' ? target : target && typeof target === 'object' ? await pdf.getPageIndex(target as { num: number; gen: number }) : NaN;
    if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) return null;
    const top = how?.name === 'XYZ' ? rest[1] : how?.name === 'FitH' || how?.name === 'FitBH' ? rest[0] : how?.name === 'FitR' ? rest[3] : null;
    if (typeof top !== 'number') return { page: index + 1 };
    const view = (await pdf.getPage(index + 1)).getViewport({ scale: 1 });
    const left = how?.name === 'XYZ' && typeof rest[0] === 'number' ? rest[0] : how?.name === 'FitR' && typeof rest[0] === 'number' ? rest[0] : 0;
    const down = view.convertToViewportPoint(left, top)[1] / view.height;
    return down > 0.005 && down < 1 ? { page: index + 1, down } : { page: index + 1 };
  } catch {
    return null;
  }
};

const tidyTitle = (title: string): string =>
  title
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b\ufeff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The file's own contents list. Empty when it has none, or one that leads nowhere. */
export const outlineOf = async (pdf: PDFDocumentProxy, signal?: AbortSignal): Promise<PdfOutlineItem[]> => {
  type Node = { title: string; dest: Destination; items?: Node[] };
  const tree = (await pdf.getOutline().catch(() => null)) as Node[] | null;
  if (!tree?.length) return [];
  const flat: { title: string; depth: number; dest: Destination }[] = [];
  const walk = (nodes: Node[], depth: number): void => {
    for (const node of nodes) {
      if (flat.length >= MOST_ENTRIES) return;
      const title = tidyTitle(String(node.title ?? ''));
      if (title) flat.push({ title: title.slice(0, 300), depth, dest: node.dest });
      if (node.items?.length && depth < 11) walk(node.items, title ? depth + 1 : depth);
    }
  };
  walk(tree, 0);
  const out: (PdfOutlineItem | null)[] = [];
  for (let i = 0; i < flat.length; i += 64) {
    signal?.throwIfAborted();
    out.push(...(await Promise.all(flat.slice(i, i + 64).map(async ({ title, depth, dest }) => {
      const place = dest ? await placeOf(pdf, dest) : null;
      return place && { title, depth, ...place };
    }))));
  }
  return out.filter((e): e is PdfOutlineItem => e !== null);
};

interface Candidate {
  page: number;
  title: string;
  size: number;
  font: string;
  down: number;
}
/** Headings for a file without a contents list: short lines set larger than the text, or numbered ones in their own font. */
export class Headings {
  private body = new Map<string, number>();
  private found: Candidate[] = [];
  private pages = 0;

  add(page: number, words: PageWords, furniture: ReadonlySet<number>): void {
    this.pages += 1;
    for (const block of words.blocks) {
      if (block.as !== 'text') continue;
      const lines = words.lines.slice(block.first, block.last + 1);
      if (lines.every((_, i) => furniture.has(block.first + i))) continue;
      const key = (size: number, font: string): string => `${Math.round(size * 2) / 2}|${font}`;
      for (const line of lines) this.body.set(key(line.size, line.font), (this.body.get(key(line.size, line.font)) ?? 0) + line.end - line.start);
      // A heading that runs into its text (one block) still counts when its first line stands out.
      const first = lines[0];
      const same = lines.findIndex((l) => key(l.size, l.font) !== key(first.size, first.font));
      const own = same === -1 ? lines : lines.slice(0, same);
      if (own.length > 3) continue;
      const title = tidyTitle(words.text.slice(own[0].start, own[own.length - 1].end));
      if (title.length < 2 || title.length > 140 || !/\p{L}/u.test(title) || this.found.length >= MOST_ENTRIES) continue;
      this.found.push({ page, title, size: Math.round(first.size * 2) / 2, font: first.font, down: Math.min(0.99, Math.max(0, first.box.y / words.height)) });
    }
  }

  list(): PdfOutlineItem[] {
    const most = [...this.body].sort((a, b) => b[1] - a[1])[0];
    if (!most) return [];
    const [size, font] = [Number(most[0].split('|')[0]), most[0].split('|')[1]];
    const letters = [...this.body.values()].reduce((a, b) => a + b, 0);
    const styles = new Map<string, Candidate[]>();
    for (const c of this.found) {
      const larger = c.size >= size * 1.15;
      const numbered = c.font !== font && c.size >= size * 0.98 && /^(?:\d+(?:\.\d+)*\.?|[A-Z]\.|§\s*\d+|chapter|part|appendix)\s/i.test(c.title) && !/[.,;:]$/.test(c.title);
      if (!larger && !numbered) continue;
      const style = `${c.size}|${larger ? '' : c.font}`;
      styles.set(style, [...(styles.get(style) ?? []), c]);
    }
    const levels = [...styles.entries()]
      .map(([style, items]) => ({ items, size: Number(style.split('|')[0]), share: (this.body.get(`${style.split('|')[0]}|${items[0].font}`) ?? 0) / letters }))
      // A style used line after line is text, not a heading.
      .filter(({ items, share }) => share < 0.12 && items.length <= Math.max(12, this.pages * 4))
      .sort((a, b) => b.size - a.size);
    // The title page's one large line is no level of its own.
    const depths: Candidate[][] = [];
    let alone: Candidate[] = [];
    for (const { items } of levels) {
      if (depths.length >= 3) break;
      if (items.length <= 2 && depths.length === 0 && levels.length > 1) alone = [...alone, ...items];
      else depths.push(items);
    }
    if (!depths.length && alone.length) depths.push([]);
    const order = [...alone.map((c) => ({ ...c, depth: 0 })), ...depths.flatMap((items, depth) => items.map((c) => ({ ...c, depth })))].sort((a, b) => a.page - b.page || a.down - b.down);
    if (order.length < 2) return [];
    return order.map(({ title, depth, page, down }) => ({ title, depth, page, ...(down > 0.01 ? { down } : {}) }));
  }
}

/* ------------------------------------------------------------------------------------------------ about the file */

const NO_TITLE = /^(?:untitled.*|document\d*|title|microsoft (?:word|powerpoint|excel).*|slide \d+|presentation\d*|.*\.(?:docx?|indd|qxd|pdf|tex|dvi|ps|xlsx?|pptx?|cdr|ai|pub|odt|rtf|html?))$/i;
/** Title, author and language as the file states them, without what a program wrote there by itself. */
export const aboutPdf = async (pdf: PDFDocumentProxy): Promise<{ title?: string; author?: string; language?: string }> => {
  const meta = await pdf.getMetadata().catch(() => null);
  const info = (meta?.info ?? {}) as Record<string, unknown>;
  const xmp = (key: string): string => {
    const value: unknown = meta?.metadata?.get(key);
    return Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '';
  };
  const clean = (value: unknown): string => (typeof value === 'string' ? tidyTitle(value).slice(0, 300) : '');
  const word = clean(info.Title) || clean(xmp('dc:title'));
  const title = NO_TITLE.test(word) || !/\p{L}/u.test(word) ? '' : word;
  const author = clean(info.Author) || clean(xmp('dc:creator'));
  const language = clean(info.Language);
  return {
    ...(title ? { title } : {}),
    ...(author && /\p{L}/u.test(author) && !/^(?:unknown|user|admin(?:istrator)?|owner|\(?anonymous\)?|\(?unspecified\)?)$/i.test(author) ? { author } : {}),
    ...(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language) ? { language } : {})
  };
};

/* ------------------------------------------------------------------------------------------------ the whole file */

/** Lets the page breathe when the words are taken on its own thread. */
const breath = (): Promise<void> => {
  const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } };
  return scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0));
};

/** Does a page without words hold a picture? Decided by what it draws. */
const drawsSomething = async (open: OpenPdf, number: number): Promise<boolean> => {
  try {
    const page = await open.pdf.getPage(number);
    const list = await page.getOperatorList({ intent: 'print' });
    const { OPS } = open.pdfjs;
    const pictures = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.constructPath, OPS.showText]);
    const drawn = list.fnArray.some((fn: number) => pictures.has(fn));
    page.cleanup();
    return drawn;
  } catch {
    return false;
  }
};

export interface PdfTextOptions extends Pick<OpenPdfOptions, 'signal' | 'password' | 'small' | 'asset'> {
  /** Pages by their index, from 0, both included. */
  range?: { from?: number; to?: number };
  /** 0 to 1. */
  progress?(done: number): void;
}

/** The words of an open file. `pdfToText` opens and closes it for you. */
export const wordsOfPdf = async (open: OpenPdf, how: Omit<PdfTextOptions, 'password' | 'asset'> = {}): Promise<ReadText> => {
  const { pdf } = open;
  const { signal } = how;
  const count = pdf.numPages;
  const first = Math.max(1, Math.floor(how.range?.from ?? 0) + 1);
  const last = Math.min(count, Math.floor(how.range?.to ?? count - 1) + 1);
  const most = (how.small ? READ_CAPS_SMALL : READ_CAPS).textCharacters;
  const [labels, about, listed] = await Promise.all([labelsOf(pdf), aboutPdf(pdf), outlineOf(pdf, signal)]);
  signal?.throwIfAborted();

  const sections: ReadSection[] = [];
  const wordless: number[] = [];
  const edges = new Map<number, PageEdges>();
  const held = new Map<number, ReadPage>();
  const headings = listed.length ? null : new Headings();
  let language = about.language;
  let characters = 0;
  const broken: number[] = [];
  let full = false;

  const settle = (number: number): void => {
    const read = held.get(number);
    held.delete(number);
    if (!read || number < first || number > last) return;
    const { words, comments, onlyFilled } = read;
    const own = edges.get(number);
    const near = Array.from({ length: 2 * NEAR + 1 }, (_, i) => edges.get(number - NEAR + i)).filter((e): e is PageEdges => Boolean(e));
    const text = [hasWords(words) ? plainWords(words, own && furnitureOf(own, near, count, { said: about.title })) : '', ...comments].filter(Boolean).join('\n\n');
    // A scan that somebody filled in or wrote comments on is still a scan.
    if (onlyFilled || !hasWords(words)) wordless.push(number);
    if (!text) return;
    headings?.add(number, words, own ? furnitureOf(own, near, count, { every: true }) : new Set());
    if (full) return;
    characters += text.length;
    if (characters > most) full = true;
    sections.push({ index: number - 1, label: pageName(number, labels), at: placeToAt({ in: 'page', page: number }), text });
  };

  // A few neighbours are read too, so that a single page still knows its running head from its text.
  const from = Math.max(1, first - (first > 1 ? 3 : 0));
  const to = Math.min(count, last + (last < count ? 3 : 0));
  const asked = new Map<number, Promise<ReadPage | null>>();
  let settled = from;
  let breathed = performance.now();
  for (let number = from; number <= to && !full; number += 1) {
    for (let next = number; next <= Math.min(to, number + AHEAD); next += 1) if (!asked.has(next)) asked.set(next, readPage(pdf, next).catch(() => null));
    const read = await asked.get(number)!;
    asked.delete(number);
    signal?.throwIfAborted();
    if (!open.open) throw new ReaderError('failed');
    if (read) {
      language ??= read.words.lang;
      edges.set(number, edgesOf(number, read.words));
      held.set(number, read);
      read.page.cleanup();
    } else broken.push(number);
    for (; settled <= number - NEAR; settled += 1) settle(settled);
    edges.delete(number - 2 * NEAR - 1);
    how.progress?.((number - from + 1) / (to - from + 1));
    if (performance.now() - breathed > 12) {
      await breath();
      signal?.throwIfAborted();
      breathed = performance.now();
    }
  }
  for (; settled <= to; settled += 1) settle(settled);
  if (broken.length && broken.length === to - from + 1) throw new ReaderError('damaged');

  // Blank pages are common in books and are no scans. A few of the pages without words are looked at, the rest is judged by them.
  let pictures = 0;
  if (wordless.length) {
    const every = Math.max(1, wordless.length / LOOKED_AT);
    const chosen = Array.from({ length: Math.min(LOOKED_AT, wordless.length) }, (_, i) => wordless[Math.floor(i * every)]);
    let drawn = 0;
    for (const number of chosen) {
      signal?.throwIfAborted();
      if (await drawsSomething(open, number)) drawn += 1;
    }
    pictures = Math.round((drawn / chosen.length) * wordless.length);
  }
  // A page that could not be read is told with them: its words are not here, and only a look at it could help.
  const unread = broken.filter((n) => n >= first && n <= last);
  const pagesWithout = [...(pictures ? wordless : []), ...unread].sort((a, b) => a - b);
  const outline = (listed.length ? listed : (headings?.list() ?? [])).map(({ title, depth, page, down }) => ({ title, depth, at: placeToAt({ in: 'page', page, ...(down ? { down } : {}) }) }));
  return { sections, total: count, outline, ...about, ...(language ? { language } : {}), pageCount: count, wordless: pictures + unread.length, wordlessPages: pagesWithout.slice(0, MOST_WORDLESS) };
};

const REFUSALS: Partial<Record<ReaderError['trouble'], RefusalCode>> = { password: 'password', 'wrong-password': 'password', damaged: 'damaged', 'too-large': 'too-large', empty: 'empty' };

/** The words of a PDF. Throws a ReadRefusal for a file that cannot be read, a ReaderError when something else fails. */
export const pdfToText = async (source: PdfSource, how: PdfTextOptions = {}): Promise<ReadText> => {
  let open: OpenPdf | null = null;
  try {
    // How far it is counts pages read; that the file has been opened is no part of it.
    open = await openPdf(source, { ...how, progress: undefined });
    return await wordsOfPdf(open, how);
  } catch (error) {
    how.signal?.throwIfAborted();
    if (error instanceof ReaderError) {
      const code = REFUSALS[error.trouble];
      throw code ? new ReadRefusal(code, error.say) : error;
    }
    throw error;
  } finally {
    await open?.close();
  }
};

/** For services/library/text.ts: `registerTextExtractor(['pdf'], ...)`. */
export const extractPdfText: TextExtractor = (file, _doc, range, signal, progress) => pdfToText(file, { ...(range ? { range } : {}), ...(signal ? { signal } : {}), ...(progress ? { progress } : {}) });
