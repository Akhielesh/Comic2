// Cells for the clipboard, in both forms: words with tabs between, for anything, and a table, for sheet apps and documents.
import { copyWords } from '../marks';
import type { Copied } from './selection';

export const copySheet = async (what: Copied): Promise<{ ok: boolean; cells: number; cut: boolean }> => {
  const out = { cells: what.cells, cut: what.cut };
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([what.text], { type: 'text/plain' }), 'text/html': new Blob([what.html], { type: 'text/html' }) })]);
      return { ok: true, ...out };
    } catch {
      // Not every browser takes a table: the words then.
    }
  }
  return { ok: await copyWords(what.text), ...out };
};
