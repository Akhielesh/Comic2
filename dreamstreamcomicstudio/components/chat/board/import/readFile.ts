// A picked or dropped file turned into text on this device. Exports come in more encodings than one.
export type FileText = { ok: true; text: string } | { ok: false; say: string };
export const MAX_FILE = 12 * 1024 * 1024;

export const decodeText = (bytes: Uint8Array): string => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  // Two-byte text without its mark: every other byte is empty.
  const head = bytes.subarray(0, 400);
  if (head.length > 20 && head.filter((b, i) => i % 2 === 1 && b === 0).length > head.length * 0.4) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Older bank systems still write Windows letters.
    return new TextDecoder('windows-1252').decode(bytes);
  }
};
const bytesOf = (file: File): Promise<ArrayBuffer> => (typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : new Promise((done, fail) => {
  const r = new FileReader();
  r.onload = () => done(r.result as ArrayBuffer);
  r.onerror = () => fail(r.error);
  r.readAsArrayBuffer(file);
}));

export const readFileText = async (file: File): Promise<FileText> => {
  if (file.size > MAX_FILE) return { ok: false, say: 'That file is too big. Export a shorter time and add it in parts.' };
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await bytesOf(file)); } catch { return { ok: false, say: 'That file could not be opened. Pick it again.' }; }
  const start = String.fromCharCode(...bytes.subarray(0, 5));
  if (start.startsWith('%PDF')) return { ok: false, say: 'PDFs keep their text in pieces. Open it, select everything, copy, and paste it here.' };
  if (start.startsWith('PK') || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) return { ok: false, say: 'That is a spreadsheet or a document. Save it as CSV, or copy the cells and paste them here.' };
  if (/^(?:image|video|audio)\//.test(file.type)) return { ok: false, say: 'Only text can be read here: a CSV, a calendar file, or anything you can copy.' };
  const text = decodeText(bytes).replace(/^\ufeff/, '');
  if (!text.trim()) return { ok: false, say: 'That file is empty.' };
  return { ok: true, text };
};
