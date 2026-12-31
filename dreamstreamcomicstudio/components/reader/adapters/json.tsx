// Data files: JSON, and JSON Lines with a value on every line (components/reader/json).
import { readerCaps } from '../../../services/reader/device';
import { readerClient } from '../../../services/reader/readerClient';
import type { ReaderAdapter } from '../../../services/reader/types';
import { JsonDoc } from '../json/jsonDoc';
import { JsonView } from '../json/JsonView';

const adapter: ReaderAdapter<JsonDoc> = {
  kind: 'json',
  async load(file, io) {
    const caps = readerCaps();
    const client = readerClient(file.blob, caps);
    try {
      const doc = await JsonDoc.open(client, file.name, { lines: file.exact === 'jsonl' || file.exact === 'ndjson', most: caps.textCharacters }, io);
      io.signal.throwIfAborted();
      return doc;
    } catch (error) {
      client.end();
      throw error;
    }
  },
  View: JsonView,
  dispose: (doc) => doc.end()
};
export default adapter;
