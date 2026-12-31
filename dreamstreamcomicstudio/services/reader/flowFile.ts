// Word, OpenDocument, rich text, web pages kept as files and EPUB books: the file as blocks (packages/platform-read
// contract `Pages`) for the reader, and as words for the assistant and the library.
//
//   readPages(file, format, client?, io)            the blocks, read in the worker
//   extractFlowText(blob, doc, range, signal)       the words, for services/library/text.ts; places are `b:<block>`
import type { Pages } from '../../packages/platform-read/src/contract';
import type { LibraryFileKind } from '../../shared/library/types';
import type { DocText, TextExtractor } from '../library/text';
import { readerCaps } from './device';
import { readerClient, type JobIo, type ReaderClient } from './readerClient';
import { ReaderError } from './types';

export const FLOW_KINDS = ['docx', 'odt', 'rtf', 'html', 'epub'] as const satisfies readonly LibraryFileKind[];
export type FlowKind = (typeof FLOW_KINDS)[number];
export const isFlowKind = (kind: string | undefined): kind is FlowKind => FLOW_KINDS.includes(kind as FlowKind);

/** Always in the worker, web pages too: how long a page takes is decided by whoever wrote it, and the app must not wait. */
export const readPages = (file: Blob, kind: FlowKind, client: ReaderClient, io: Pick<JobIo<never>, 'signal' | 'progress'> = {}): Promise<Pages> => client.run(kind, {}, io);

export const extractFlowText: TextExtractor = async (file, doc, range, signal): Promise<DocText> => {
  if (!isFlowKind(doc.kind)) throw new ReaderError('unsupported');
  const client = readerClient(file);
  try {
    const [pages, { pagesText }] = await Promise.all([readPages(file, doc.kind, client, { signal }), import('../../packages/platform-read/src/blocks')]);
    const { sections, ...rest } = pagesText(pages, readerCaps());
    return { ...rest, sections: sections.slice(range?.from ?? 0, range?.to === undefined ? undefined : range.to + 1) };
  } finally {
    client.end();
  }
};
