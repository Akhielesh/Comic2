// Word and PowerPoint files in the browser (platform plan §12 W1.7): the one door to packages/platform-render.
//
// The renderers (docx, the vendored PptxGenJS, unified/remark) are big and used only when someone exports, so this
// file never imports them statically. Each has its own `import()` (`loadDocx`, `loadPptx`, `loadMarkdown`), so Vite
// splits them into three lazy chunks and an export downloads only what it uses: a pitch deck never pays for docx or
// remark, a chat document's Word file never pays for PptxGenJS. The entry chunk never contains any of them
// (tests/config/platformChunks.test.ts, W1.8, checks the built entry). Callers (the comic pitch deck, the chat
// document and deck cards) import only this module.
//
// Every failure comes back as an `ExportError` whose message is written for the person exporting, like every other
// export in the app (components/comicstudio/export/errors.ts): a renderer refusal (`RenderError`), a chunk that would
// not load, a file over the caller's size cap, a cancel. `PlatformExportError` keeps the renderer's code and, for a
// deck, the overlapping pairs, so a caller can point at them.
//
// A chat deck goes the same way as finished slides (`DeckScenes`, laid out by platform-core): `exportDeckPptx` writes a
// PowerPoint file, `exportDeckPdf` a PDF, each with its own lazy chunk. The PDF writer is the app's own
// (components/chat/artifacts/deck/deckPdf.ts), on the same @cantoo/pdf-lib the comics print with.
//
// Nothing here fetches: images reach the renderers as `data:` images, and a host asset id goes through the caller's
// own `resolveAsset`. WebP images are re-encoded as PNG on a canvas (`browserTranscoder`), because DOCX and PPTX
// readers do not all take WebP.

import type { DeckSpec } from '../packages/platform-core/src/contract/deck';
import type { RichDoc } from '../packages/platform-core/src/contract/richdoc';
import type { DeckScenes } from '../packages/platform-core/src/models/deck/scene';
import type * as DocxRender from '../packages/platform-render/src/docx';
import type * as MarkdownRender from '../packages/platform-render/src/markdown';
import type * as PptxRender from '../packages/platform-render/src/pptx';
import type * as SceneRender from '../packages/platform-render/src/scenes';
import type { DocxRenderOptions, ImageTranscoder, MarkdownOptions, PptxRenderOptions, RenderErrorCode, SlideOverlap } from '../packages/platform-render/src/index';
import type * as DeckPdf from '../components/chat/artifacts/deck/deckPdf';
import { CANCELLED, ExportError } from '../components/comicstudio/export/errors';
import { sanitizeFilename } from '../components/comicstudio/export/filenames';
import { downloadBlob } from './download';

export type DocxRenderModule = typeof DocxRender;
export type PptxRenderModule = typeof PptxRender;
export type MarkdownRenderModule = typeof MarkdownRender;
export type SceneRenderModule = typeof SceneRender;
export type DeckPdfModule = typeof DeckPdf;
/** The three renderers together (what `loadPlatformRender` answers, and what a test's `load` stands in for). */
export type PlatformRenderModule = DocxRenderModule & PptxRenderModule & MarkdownRenderModule;

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const PDF_MIME = 'application/pdf';

/** An `ExportError` from a platform export, with the renderer's reason when there was one. */
export class PlatformExportError extends ExportError {
  /** The renderer's code (`blocked`, `overlap`, …); absent for a load failure, a cap or a cancel. */
  readonly renderCode?: RenderErrorCode;
  /** For `overlap`: every overlapping pair, so the caller can point at them. */
  readonly overlaps?: SlideOverlap[];

  constructor(message: string, opts: { code?: ConstructorParameters<typeof ExportError>[1]; renderCode?: RenderErrorCode; overlaps?: SlideOverlap[] } = {}) {
    super(message, opts.code);
    this.name = 'ExportError';
    if (opts.renderCode) this.renderCode = opts.renderCode;
    if (opts.overlaps) this.overlaps = opts.overlaps;
  }
}

// ── Loading ────────────────────────────────────────────────────────────────────────────────────────────────────

export type PlatformRenderPart = 'docx' | 'pptx' | 'markdown' | 'scenes' | 'deckPdf';

/** One lazy chunk, loaded once on first use; a failed load is forgotten, so the next call tries again. */
const lazyChunk = <T>(importer: () => Promise<T>): { load: () => Promise<T>; requested: () => boolean } => {
  let loading: Promise<T> | null = null;
  return {
    load: () => {
      if (!loading) {
        loading = importer().catch((err: unknown) => {
          loading = null;
          throw err;
        });
      }
      return loading;
    },
    requested: () => loading !== null,
  };
};

// One literal `import()` per renderer: Vite makes each its own chunk (shared helpers land in a common chunk).
const CHUNKS: Record<PlatformRenderPart, { load: () => Promise<unknown>; requested: () => boolean }> = {
  docx: lazyChunk(() => import('../packages/platform-render/src/docx')),
  pptx: lazyChunk(() => import('../packages/platform-render/src/pptx')),
  markdown: lazyChunk(() => import('../packages/platform-render/src/markdown')),
  scenes: lazyChunk(() => import('../packages/platform-render/src/scenes')),
  deckPdf: lazyChunk(() => import('../components/chat/artifacts/deck/deckPdf')),
};

/** The Word renderer (`docx`), loaded once on first use. */
export const loadDocx = (): Promise<DocxRenderModule> => CHUNKS.docx.load() as Promise<DocxRenderModule>;
/** The PowerPoint renderer (the vendored PptxGenJS), loaded once on first use. */
export const loadPptx = (): Promise<PptxRenderModule> => CHUNKS.pptx.load() as Promise<PptxRenderModule>;
/** Markdown → RichDoc (unified/remark), loaded once on first use. */
export const loadMarkdown = (): Promise<MarkdownRenderModule> => CHUNKS.markdown.load() as Promise<MarkdownRenderModule>;

/** Finished slides → PowerPoint, loaded once on first use. */
export const loadScenes = (): Promise<SceneRenderModule> => CHUNKS.scenes.load() as Promise<SceneRenderModule>;
/** Finished slides → PDF, loaded once on first use. */
export const loadDeckPdf = (): Promise<DeckPdfModule> => CHUNKS.deckPdf.load() as Promise<DeckPdfModule>;

/** All three renderers (each from its own chunk). Exports load only the ones they need. */
export const loadPlatformRender = (): Promise<PlatformRenderModule> =>
  Promise.all([loadDocx(), loadPptx(), loadMarkdown()]).then(([docx, pptx, markdown]) => ({ ...docx, ...pptx, ...markdown }));

/** True once a renderer chunk (`part`, or any) has been requested and not failed (tests and diagnostics). */
export const platformRenderRequested = (part?: PlatformRenderPart): boolean =>
  part ? CHUNKS[part].requested() : (Object.keys(CHUNKS) as PlatformRenderPart[]).some((k) => CHUNKS[k].requested());

// ── Errors ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type PlatformFileKind = 'docx' | 'pptx' | 'pdf';

const WHAT: Record<PlatformFileKind, string> = { docx: 'Word file', pptx: 'PowerPoint file', pdf: 'PDF' };
const MIME: Record<PlatformFileKind, string> = { docx: DOCX_MIME, pptx: PPTX_MIME, pdf: PDF_MIME };

const isRenderErrorLike = (err: unknown): err is { name: 'RenderError'; code: RenderErrorCode; message: string; overlaps?: SlideOverlap[] } =>
  typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'RenderError' && typeof (err as { code?: unknown }).code === 'string';

/** A failed dynamic import (offline, a deploy replaced the chunk) as browsers and bundlers report it. */
const isChunkLoadError = (err: unknown): boolean => {
  const e = err as { name?: unknown; message?: unknown } | null;
  const msg = e && typeof e.message === 'string' ? e.message : '';
  return (
    (e && e.name === 'ChunkLoadError') ||
    /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically imported|Unable to preload CSS/i.test(msg)
  );
};

/** Any failure of a platform export as the `ExportError` the app shows. */
export const toExportError = (err: unknown, kind: PlatformFileKind): ExportError => {
  if (err instanceof ExportError) return err;
  const what = WHAT[kind];
  if (isRenderErrorLike(err)) {
    const base = { renderCode: err.code };
    switch (err.code) {
      case 'overlap':
        return new PlatformExportError(err.message || 'Some things on a slide overlap. Move them apart, then export again.', { ...base, overlaps: err.overlaps });
      case 'blocked':
        return new PlatformExportError(`This ${what} can't include one of its images: only pictures already saved in your library can go into a download.`, base);
      case 'asset-missing':
        return new PlatformExportError(`One of the images in this ${what} couldn't be found. Try again, or remove that image.`, base);
      case 'unsupported':
        return new PlatformExportError(`One of the images is in a format that can't go into a ${what}. Try again in another browser, or replace that image.`, base);
      case 'too-large':
        return new PlatformExportError(`This is too big for a ${what}. ${err.message}`.trim(), { ...base, code: 'too_big' });
      case 'invalid':
      default:
        return new PlatformExportError(`This couldn't be turned into a ${what}. Try again; if it keeps happening, tell us.`, base);
    }
  }
  if (isChunkLoadError(err)) return new PlatformExportError(`Couldn't load the ${what} maker. Check your connection and try again.`);
  return new PlatformExportError(`Something went wrong making the ${what}. Try again.`);
};

// ── Images ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Above this a re-encoded PNG is redone as JPEG (a photo-like page as PNG can be several times its WebP size). */
export const TRANSCODE_PNG_MAX_BYTES = 5000000;

/**
 * WebP → PNG on a canvas, in the browser (JPEG at quality 0.92 when the PNG would pass `TRANSCODE_PNG_MAX_BYTES`).
 * Undefined where the browser has no `createImageBitmap` (the renderers then refuse WebP images with a clear message
 * instead of writing a file some readers cannot open).
 */
export const browserTranscoder = (): ImageTranscoder | undefined => {
  if (typeof createImageBitmap !== 'function' || typeof Blob === 'undefined') return undefined;
  return async ({ bytes, mime }) => {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    try {
      const { width, height } = bitmap;
      let ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
      let encode: (type: 'image/png' | 'image/jpeg') => Promise<Blob | null>;
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(width, height);
        ctx = canvas.getContext('2d');
        encode = (type) => canvas.convertToBlob(type === 'image/jpeg' ? { type, quality: 0.92 } : { type });
      } else {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        ctx = canvas.getContext('2d');
        encode = (type) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, type === 'image/jpeg' ? 0.92 : undefined));
      }
      if (!ctx) throw new Error('no 2d canvas');
      ctx.drawImage(bitmap, 0, 0);
      let mime: 'image/png' | 'image/jpeg' = 'image/png';
      let blob = await encode(mime);
      if (blob && blob.size > TRANSCODE_PNG_MAX_BYTES) {
        // JPEG has no transparency: put white paper under the picture first.
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        mime = 'image/jpeg';
        blob = await encode(mime);
      }
      if (!blob) throw new Error('the image could not be re-encoded');
      return { bytes: new Uint8Array(await blob.arrayBuffer()), mime };
    } finally {
      bitmap.close();
    }
  };
};

// ── Exports ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A made file, ready to download or attach. */
export interface PlatformFile {
  blob: Blob;
  fileName: string;
  mime: string;
  /** Size in bytes. */
  size: number;
}

interface CommonExportOptions {
  /** The download name without extension; default the document's title. Sanitized either way. */
  fileName?: string;
  /** Refuse a file bigger than this many bytes (`ExportError` with code `too_big`). */
  maxBytes?: number;
  signal?: AbortSignal;
  /** The renderers (tests); default the lazy chunks this export needs. */
  load?: () => Promise<PlatformRenderModule>;
}

export type PlatformDocxExportOptions = DocxRenderOptions & CommonExportOptions;
export type PlatformPptxExportOptions = PptxRenderOptions & CommonExportOptions;
export type PlatformMarkdownDocxExportOptions = PlatformDocxExportOptions & { markdown?: MarkdownOptions };

const checkCancelled = (signal: AbortSignal | undefined): void => {
  if (signal && signal.aborted) throw new ExportError(CANCELLED);
};

const fileOf = (bytes: Uint8Array, stem: string, kind: PlatformFileKind, maxBytes: number | undefined): PlatformFile => {
  if (typeof maxBytes === 'number' && bytes.length > maxBytes) {
    const mb = (n: number): string => `${Math.round(n / 100000) / 10} MB`;
    throw new PlatformExportError(`This ${WHAT[kind]} would be ${mb(bytes.length)}, over the ${mb(maxBytes)} limit. Try fewer pages or smaller pictures.`, { code: 'too_big' });
  }
  const mime = MIME[kind];
  return { blob: new Blob([bytes as BlobPart], { type: mime }), fileName: `${sanitizeFilename(stem, { fallback: kind === 'docx' ? 'document' : 'deck' })}.${kind}`, mime, size: bytes.length };
};

const renderOpts = <T extends CommonExportOptions>(opts: T): Omit<T, keyof CommonExportOptions> => {
  const { fileName: _f, maxBytes: _m, signal: _s, load: _l, ...rest } = opts;
  return rest;
};

const run = async <T>(kind: PlatformFileKind, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> => {
  try {
    checkCancelled(signal);
    const out = await work();
    checkCancelled(signal);
    return out;
  } catch (err) {
    throw toExportError(err, kind);
  }
};

/** A RichDoc as a Word file. Never fetches; throws `ExportError` (see `toExportError`). */
export const exportDocx = (doc: RichDoc, opts: PlatformDocxExportOptions = {}): Promise<PlatformFile> =>
  run('docx', opts.signal, async () => {
    const { renderDocx } = opts.load ? await opts.load() : await loadDocx();
    checkCancelled(opts.signal);
    const bytes = await renderDocx(doc, { transcode: browserTranscoder(), ...renderOpts(opts) });
    return fileOf(bytes, opts.fileName || doc.title, 'docx', opts.maxBytes);
  });

/** A DeckSpec as a PowerPoint file; refused while content elements overlap. Throws `ExportError`. */
export const exportPptx = (deck: DeckSpec, opts: PlatformPptxExportOptions = {}): Promise<PlatformFile> =>
  run('pptx', opts.signal, async () => {
    const { renderPptx } = opts.load ? await opts.load() : await loadPptx();
    checkCancelled(opts.signal);
    const bytes = await renderPptx(deck, { transcode: browserTranscoder(), ...renderOpts(opts) });
    return fileOf(bytes, opts.fileName || deck.title, 'pptx', opts.maxBytes);
  });

/** A picture of a deck, fetched by the caller: its bytes and what they are, or null when there is none. */
export interface DeckPicture {
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
}

const dataUriOf = ({ bytes, mime }: DeckPicture): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${mime};base64,${btoa(text)}`;
};

export interface DeckExportOptions {
  /** The download name without extension; default the deck's title. Sanitized either way. */
  fileName?: string;
  /** The pictures of the deck by address. A picture that is not here is left out of the PDF and refused by the PPTX. */
  pictures?: ReadonlyMap<string, DeckPicture>;
  signal?: AbortSignal;
}

/** Finished slides as a PowerPoint file: words, tables and charts that can be edited. Throws `ExportError`. */
export const exportDeckPptx = (deck: DeckScenes, opts: DeckExportOptions & { load?: () => Promise<Pick<SceneRenderModule, 'renderScenes'>> } = {}): Promise<PlatformFile> =>
  run('pptx', opts.signal, async () => {
    const { renderScenes } = await (opts.load ?? loadScenes)();
    checkCancelled(opts.signal);
    const bytes = await renderScenes(deck, {
      transcode: browserTranscoder(),
      resolveAsset: async (url: string) => {
        const p = opts.pictures?.get(url);
        return p ? dataUriOf(p) : null;
      },
    });
    return fileOf(bytes, opts.fileName || deck.title, 'pptx', undefined);
  });

/** Finished slides as a PDF: words that can be searched and copied, charts as lines and shapes. Throws `ExportError`. */
export const exportDeckPdf = (deck: DeckScenes, opts: DeckExportOptions & Omit<DeckPdf.DeckPdfOptions, 'picture' | 'signal'> & { load?: () => Promise<Pick<DeckPdfModule, 'writeDeckPdf'>> }): Promise<PlatformFile> =>
  run('pdf', opts.signal, async () => {
    const { load, fileName, pictures, ...rest } = opts;
    const { writeDeckPdf } = await (load ?? loadDeckPdf)();
    checkCancelled(opts.signal);
    const bytes = await writeDeckPdf(deck, { ...rest, picture: async (url) => pictures?.get(url) ?? null });
    return fileOf(bytes, fileName || deck.title, 'pdf', undefined);
  });

/** Markdown (a chat document) as a Word file: raw HTML and unsafe links dropped on the way. Throws `ExportError`. */
export const exportMarkdownDocx = (markdown: string, opts: PlatformMarkdownDocxExportOptions = {}): Promise<PlatformFile> =>
  run('docx', opts.signal, async () => {
    const { richdocFromMarkdown, renderDocx } = opts.load
      ? await opts.load()
      : await Promise.all([loadMarkdown(), loadDocx()]).then(([md, docx]) => ({ richdocFromMarkdown: md.richdocFromMarkdown, renderDocx: docx.renderDocx }));
    checkCancelled(opts.signal);
    const { markdown: mdOpts, ...rest } = opts;
    const doc = richdocFromMarkdown(markdown, { ...(opts.fileName ? { title: opts.fileName } : {}), ...mdOpts });
    const bytes = await renderDocx(doc, { transcode: browserTranscoder(), ...renderOpts(rest) });
    return fileOf(bytes, opts.fileName || doc.title, 'docx', opts.maxBytes);
  });

/** Saves a made file through the app's one download helper. */
export const downloadPlatformFile = (file: PlatformFile, download: (blob: Blob, fileName: string) => void = downloadBlob): void => {
  download(file.blob, file.fileName);
};
