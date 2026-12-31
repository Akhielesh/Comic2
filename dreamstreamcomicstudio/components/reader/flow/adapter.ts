// The two adapters of this folder share everything but their name: a document is one chapter, a book has many.
import { isFlowKind, readPages, type FlowKind } from '../../../services/reader/flowFile';
import { readerClient } from '../../../services/reader/readerClient';
import { ReaderError, type OpenFile, type ReaderAdapter, type ReaderLoad } from '../../../services/reader/types';
import { FlowDoc } from './flowDoc';
import { FlowView } from './FlowView';

const formatOf = (file: OpenFile): FlowKind | undefined => [file.format, file.exact].find(isFlowKind);

export const flowAdapter = (kind: 'doc' | 'book'): ReaderAdapter<FlowDoc> => ({
  kind,
  async load(file: OpenFile, io: ReaderLoad): Promise<FlowDoc> {
    const format = formatOf(file);
    if (!format) throw new ReaderError('unsupported');
    const client = readerClient(file.blob);
    try {
      const pages = await readPages(file.blob, format, client, { signal: io.signal, progress: io.progress });
      io.signal.throwIfAborted();
      return new FlowDoc(pages, kind);
    } finally {
      // Everything is here now, so its memory can go.
      client.end();
    }
  },
  View: FlowView,
  dispose: (doc) => doc.end()
});
