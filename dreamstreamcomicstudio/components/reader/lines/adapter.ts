// The two adapters of this folder share everything but the shape of their lines: `text` flows, `code` keeps them.
import { readerCaps } from '../../../services/reader/device';
import { tellReadAs } from '../../../services/reader/readAs';
import { readerClient } from '../../../services/reader/readerClient';
import { ReaderError, type OpenFile, type ReaderAdapter, type ReaderLoad } from '../../../services/reader/types';
import { LineDoc } from './lineDoc';
import { LinesView, type LineFile } from './LinesView';

/** What the highlighter may take before the code stays in one colour. */
const COLOURS_MS = 12_000;

export const linesAdapter = (kind: 'text' | 'code'): ReaderAdapter<LineFile> => ({
  kind,
  async load(file: OpenFile, io: ReaderLoad): Promise<LineFile> {
    const caps = readerCaps();
    const client = readerClient(file.blob, caps);
    const read = async (encoding?: string, signal?: AbortSignal): Promise<LineDoc> => {
      const words = await client.run('words', encoding ? { encoding } : {}, { signal, progress: io.progress });
      return new LineDoc({ ...words, as: kind }, caps.textCharacters);
    };
    try {
      const doc = await read(undefined, io.signal);
      io.signal.throwIfAborted();
      if (!doc.text.trim()) throw new ReaderError('empty');
      const stop = new AbortController();
      const colours =
        kind === 'code' && file.language
          ? client
              .run('colours', { text: doc.text, language: file.language }, { signal: AbortSignal.any ? AbortSignal.any([stop.signal, AbortSignal.timeout(COLOURS_MS)]) : stop.signal })
              .then((found) => found.stretches)
              // Without them it is still the same code.
              .catch(() => null)
          : undefined;
      // Nothing more will be asked of it: its memory can go. Another alphabet starts it once more.
      if (colours) void colours.then(() => client.end());
      else client.end();
      return {
        doc,
        language: file.label,
        again: async (encoding) => {
          const next = await read(encoding).finally(() => client.end());
          tellReadAs(file, { encoding });
          return next;
        },
        colours,
        end: () => {
          stop.abort();
          client.end();
        }
      };
    } catch (error) {
      client.end();
      throw error;
    }
  },
  View: LinesView,
  dispose: (file) => file.end()
});
