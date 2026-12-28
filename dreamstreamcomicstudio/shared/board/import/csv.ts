// Tables as banks, brokers and spreadsheets really export them: any delimiter, quotes, notes above the header,
// totals below it, and no header at all.

export interface Table { header: string[] | null; rows: { line: number; cells: string[] }[]; delimiter: string }

const strip = (text: string) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');

/** Every record of the text, quotes and line breaks inside quotes respected. */
export const splitRecords = (raw: string, delimiter: string): { line: number; cells: string[] }[] => {
  const text = strip(raw);
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== '')) out.push({ line: start, cells });
    cells = [];
    cell = '';
    start = line + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delimiter) {
      cells.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      endRow();
      line++;
    } else cell += ch;
  }
  // A quote that never closes would swallow the rest of the file: read it again as plain text.
  if (quoted) return splitRecords(raw.replace(/"/g, ''), delimiter);
  endRow();
  return out;
};

/** The delimiter that cuts most lines into the same number of cells. */
export const findDelimiter = (text: string): string | null => {
  const sample = strip(text).split('\n').filter((l) => l.trim()).slice(0, 60).join('\n');
  let best: { d: string; score: number } | null = null;
  for (const d of ['\t', ';', ',', '|']) {
    const rows = splitRecords(sample, d);
    const widths = new Map<number, number>();
    for (const r of rows) if (r.cells.length > 1) widths.set(r.cells.length, (widths.get(r.cells.length) ?? 0) + 1);
    const [width, n] = [...widths].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    if (width < 2) continue;
    // Comma decimals make a semicolon file look like a wide comma one, so agreement counts more than width.
    const score = (n / rows.length) * 10 + Math.min(width, 8) * 0.1;
    if (!best || score > best.score + 0.01) best = { d, score };
  }
  return best && best.score >= 5 ? best.d : null;
};

export const readTable = (text: string, isHeader: (cells: string[]) => boolean): Table | null => {
  const delimiter = findDelimiter(text);
  if (!delimiter) return null;
  const all = splitRecords(text, delimiter);
  const at = all.slice(0, 40).findIndex((r) => isHeader(r.cells));
  if (at >= 0) return { header: all[at].cells, rows: all.slice(at + 1), delimiter };
  return { header: null, rows: all, delimiter };
};
