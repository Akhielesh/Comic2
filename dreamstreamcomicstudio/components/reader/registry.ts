// Which adapter draws which kind of file. Each one is a chunk of its own that loads with the first file of its kind, so
// nothing of a format costs anything before somebody opens one.
import { ReaderError, type ReaderAdapter, type ReaderKind } from '../../services/reader/types';

type Load = () => Promise<{ default: ReaderAdapter<never> }>;

const FOUND = import.meta.glob<{ default: ReaderAdapter<never> }>([
  './adapters/pdf.tsx',
  './adapters/doc.tsx',
  './adapters/book.tsx',
  './adapters/sheet.tsx',
  './adapters/slides.tsx',
  './adapters/markdown.tsx',
  './adapters/text.tsx',
  './adapters/code.tsx',
  './adapters/json.tsx',
  './adapters/image.tsx',
  './adapters/audio.tsx',
  './adapters/video.tsx',
  './adapters/zip.tsx',
  './adapters/other.tsx'
]);

const put = new Map<ReaderKind, Load>();
/** A test, or a page that shows one format on its own, puts an adapter in place. Returns what takes it out again. */
export const putAdapter = (kind: ReaderKind, adapter: ReaderAdapter<never>): (() => void) => {
  put.set(kind, async () => ({ default: adapter }));
  return () => void put.delete(kind);
};

export const loadAdapter = async (kind: ReaderKind): Promise<ReaderAdapter<unknown>> => {
  const load = put.get(kind) ?? FOUND[`./adapters/${kind}.tsx`];
  if (!load) throw new ReaderError('unsupported');
  try {
    return (await load()).default as unknown as ReaderAdapter<unknown>;
  } catch {
    // The chunk did not arrive: the connection went, or the app was updated under an open page.
    throw new ReaderError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'slow', 'The reader for this file did not load. Try again, or load the page again.');
  }
};
