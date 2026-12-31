// pdf.js for the PDF reader and for the words of a PDF, loaded with the first PDF and never before. One worker per open
// file, ended when it closes. What it takes from a file is drawing and words, nothing else:
//
//   no script     pdf.js runs a file's scripts only with its sandbox, which is not loaded and not in the build;
//   no XFA        such a form is drawn as its plain pages;
//   no network    the parser's worker may reach nothing (services/reader/pdfAssets.ts PDF_WORKER_CSP). Character maps,
//                 fonts and decoders are fetched here, from our own origin and a fixed list, and handed over.
//
// The legacy build is on purpose: it brings the newer JavaScript an iPhone a version or two behind does not have.
import type * as PdfJs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { READ_CAPS, READ_CAPS_SMALL } from '../../packages/platform-read/src/caps';
import { PDF_ASSETS_BASE, looksLikePdfAsset, pdfAssetAt } from './pdfAssets';
import { ReaderError } from './types';

type PdfModule = typeof PdfJs;
type PdfDocument = PdfJs.PDFDocumentProxy;

/** The bytes, or where they lie. A long file behind an address that answers ranges is read a piece at a time. */
export type PdfSource = Blob | { url: string; size: number };

export interface OpenPdf {
  pdfjs: PdfModule;
  pdf: PdfDocument;
  /** False once it is closed, or once its worker died. */
  readonly open: boolean;
  /** Ends the worker and lets go of every page, picture and font. Safe to call twice. */
  close(): Promise<void>;
}

export interface OpenPdfOptions {
  signal?: AbortSignal;
  password?: string;
  /** 0 to 1. */
  progress?(done: number): void;
  /** A phone: smaller pictures, smaller canvases. */
  small?: boolean;
  /** How long until the file must have answered, in milliseconds. */
  within?: number;
  /** Where the character maps and fonts come from when there is no site to ask (a test). */
  asset?(name: string): Promise<Uint8Array>;
}

let engine: Promise<PdfModule> | null = null;
const workerAddress = (): string => {
  try {
    const url = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href;
    return /^https?:/i.test(url) ? url : '';
  } catch {
    return '';
  }
};
export const loadPdfJs = (): Promise<PdfModule> => {
  engine ??= import('pdfjs-dist/legacy/build/pdf.mjs').then(
    (m) => {
      if (!m.GlobalWorkerOptions.workerSrc) {
        const url = workerAddress();
        if (url) m.GlobalWorkerOptions.workerSrc = url;
      }
      return m;
    },
    (error) => {
      engine = null;
      throw error;
    }
  );
  return engine;
};

const siteAsset = async (name: string): Promise<Uint8Array> => {
  const answer = await fetch(new URL(`${PDF_ASSETS_BASE}${name}`, globalThis.location.href), { credentials: 'omit', referrerPolicy: 'no-referrer' });
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (!answer.ok || !looksLikePdfAsset(name, bytes, true)) throw new Error(`${name} is not there`);
  return bytes;
};
/** pdf.js asks for its data by kind and name; only the pinned list is ever fetched. */
const assetFactory = (read: (name: string) => Promise<Uint8Array>) =>
  class {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      const folder = kind === 'cMapUrl' ? 'cmaps' : kind === 'standardFontDataUrl' ? 'standard_fonts' : kind === 'wasmUrl' ? 'wasm' : '';
      const name = pdfAssetAt(`${PDF_ASSETS_BASE}${folder}/${filename}`);
      if (!name) throw new Error('not one of the reader\'s files');
      return read(name);
    }
  };

const PIECE = 256 * 1024;
/** Below this a file is handed over whole; above it the worker asks for the parts it needs. */
const WHOLE = 4 * 1024 * 1024;

/** Reads ranges of a file or an address for the worker. A failed read is tried twice more; then the file is let go. */
const rangesOf = (pdfjs: PdfModule, source: PdfSource, signal: AbortSignal, failed: (error: unknown) => void): InstanceType<PdfModule['PDFDataRangeTransport']> => {
  const size = source.size;
  const read = async (from: number, to: number): Promise<Uint8Array> => {
    if (source instanceof Blob) return new Uint8Array(await source.slice(from, to).arrayBuffer());
    const answer = await fetch(source.url, { headers: { Range: `bytes=${from}-${to - 1}` }, signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (answer.status !== 206) {
      // The whole file would come instead of a piece: that is no way to read a large one.
      void answer.body?.cancel();
      throw new ReaderError(answer.status === 404 || answer.status === 410 ? 'gone' : answer.status === 401 || answer.status === 403 ? 'refused' : 'failed');
    }
    return new Uint8Array(await answer.arrayBuffer());
  };
  class Ranges extends pdfjs.PDFDataRangeTransport {
    override requestDataRange(from: number, to: number): void {
      const go = async (tries: number): Promise<void> => {
        try {
          const bytes = await read(from, Math.min(to, size));
          if (!signal.aborted) this.onDataRange(from, bytes);
        } catch (error) {
          if (signal.aborted) return;
          if (tries > 0 && !(error instanceof ReaderError && error.trouble !== 'failed')) {
            await new Promise((r) => setTimeout(r, 400 * (3 - tries)));
            return go(tries - 1);
          }
          failed(error instanceof ReaderError ? error : new ReaderError(globalThis.navigator?.onLine === false ? 'offline' : 'failed'));
        }
      };
      void go(source instanceof Blob ? 0 : 2);
    }
  }
  return new Ranges(size, null);
};

/** pdf.js's own words for what went wrong, as ours. */
const troubleOf = (pdfjs: PdfModule, error: unknown): ReaderError => {
  if (error instanceof ReaderError) return error;
  const name = (error as { name?: string } | null)?.name;
  if (name === 'PasswordException') return new ReaderError((error as { code?: number }).code === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'wrong-password' : 'password');
  if (name === 'InvalidPDFException' || name === 'FormatError' || name === 'UnknownErrorException') return new ReaderError('damaged');
  return new ReaderError('failed');
};

/** Opens a PDF. Throws a ReaderError that says why it cannot; an abort throws the signal's reason. */
export const openPdf = async (source: PdfSource, how: OpenPdfOptions = {}): Promise<OpenPdf> => {
  const caps = how.small ? READ_CAPS_SMALL : READ_CAPS;
  const { signal } = how;
  signal?.throwIfAborted();
  if (source.size === 0) throw new ReaderError('empty');
  if (source.size > caps.fileBytes && source instanceof Blob) throw new ReaderError('too-large');
  const pdfjs = await loadPdfJs().catch(() => {
    throw new ReaderError(globalThis.navigator?.onLine === false ? 'offline' : 'failed');
  });
  signal?.throwIfAborted();

  const whole = source instanceof Blob && source.size <= WHOLE ? new Uint8Array(await source.arrayBuffer()) : null;
  signal?.throwIfAborted();
  const own = new AbortController();
  // Our own worker, so that closing the file surely ends it, and so that a file is never parsed on the page's own thread
  // when a worker cannot start. Without workers at all (a test, an old browser inside a worker) pdf.js parses here.
  const address = pdfjs.GlobalWorkerOptions.workerSrc;
  const thread = typeof Worker === 'function' && /^https?:/i.test(address) ? new Worker(address, { type: 'module' }) : null;
  let fail: (error: ReaderError) => void = () => {};
  const broken = new Promise<never>((_, reject) => {
    fail = reject;
  });
  broken.catch(() => {});
  let open = true;
  thread?.addEventListener('error', () => {
    open = false;
    fail(new ReaderError(globalThis.navigator?.onLine === false ? 'offline' : 'failed'));
  });
  const port = thread ? new pdfjs.PDFWorker({ port: thread as unknown as null, verbosity: pdfjs.VerbosityLevel.ERRORS }) : undefined;
  const task = pdfjs.getDocument({
    ...(whole ? { data: whole } : { range: rangesOf(pdfjs, source, own.signal, (e) => fail(e as ReaderError)), rangeChunkSize: PIECE, disableAutoFetch: true, disableStream: true }),
    ...(how.password === undefined ? {} : { password: how.password }),
    ...(port ? { worker: port } : {}),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    enableXfa: false,
    // The same letters on every device, from our own files, instead of whatever this one has under the name.
    useSystemFonts: false,
    useWorkerFetch: false,
    cMapUrl: `${PDF_ASSETS_BASE}cmaps/`,
    standardFontDataUrl: `${PDF_ASSETS_BASE}standard_fonts/`,
    wasmUrl: `${PDF_ASSETS_BASE}wasm/`,
    BinaryDataFactory: assetFactory(how.asset ?? siteAsset),
    maxImageSize: caps.picturePixels,
    canvasMaxAreaInBytes: caps.canvasPixels * 4
  });
  if (how.progress) {
    const say = how.progress;
    task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => say(total ? Math.min(1, loaded / total) : 0);
  }

  const close = async (): Promise<void> => {
    open = false;
    own.abort();
    // Parsed on this thread, it cannot be cut short: let it come to its end first.
    if (!thread) await Promise.race([task.promise.then(() => {}, () => {}), new Promise((r) => setTimeout(r, 1500))]);
    // The worker is stopped whatever pdf.js says about it: a file that hangs its parser must not keep a core busy.
    const ended = task.destroy().catch(() => {});
    await Promise.race([ended, new Promise((r) => setTimeout(r, 1500))]);
    port?.destroy();
    thread?.terminate();
  };

  let clock: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    clock = setTimeout(() => reject(new ReaderError('slow')), how.within ?? (source instanceof Blob ? caps.firstContentMs : caps.firstContentMs * 3));
  });
  const stopped = new Promise<never>((_, reject) => {
    if (signal?.aborted) reject(signal.reason);
    else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  try {
    const pdf = await Promise.race([task.promise, broken, late, stopped]);
    if (pdf.numPages > caps.pages) throw new ReaderError('too-large');
    if (pdf.numPages < 1) throw new ReaderError('empty');
    return {
      pdfjs,
      pdf,
      get open() {
        return open;
      },
      close
    };
  } catch (error) {
    void close();
    if (signal?.aborted) throw signal.reason;
    throw troubleOf(pdfjs, error);
  } finally {
    clearTimeout(clock);
  }
};
