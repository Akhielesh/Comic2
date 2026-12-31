// Spreadsheets and tables: xlsx, ods, csv and tsv (components/reader/sheet).
import { readerCaps } from '../../../services/reader/device';
import { tellReadAs } from '../../../services/reader/readAs';
import { readerClient } from '../../../services/reader/readerClient';
import { ReaderError, type ReaderAdapter } from '../../../services/reader/types';
import { SheetDoc } from '../sheet/sheetBook';
import { SheetView } from '../sheet/SheetView';

const adapter: ReaderAdapter<SheetDoc> = {
  kind: 'sheet',
  async load(file, io) {
    const client = readerClient(file.blob, readerCaps());
    try {
      const doc = await SheetDoc.open(client, file.name, { csv: file.format === 'csv', signal: io.signal, progress: io.progress, told: (how) => tellReadAs(file, how) });
      if (!doc.book.cells.sheets.length) throw new ReaderError('empty');
      return doc;
    } catch (error) {
      client.end();
      throw error;
    }
  },
  View: SheetView,
  dispose: (doc) => doc.end()
};
export default adapter;
