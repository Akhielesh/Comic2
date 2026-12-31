// A sheet on paper: a plain table that only the printer sees, with its heading again on every page. It shows what the reader
// shows: the order, the filters and the widths. Words only ever go in as words.
import { columnLetters, KIND } from '../../../packages/platform-read/src/cells';
import { ReaderError } from '../../../services/reader/types';
import type { Layout } from './layout';
import { sizeOf } from './sizes';

/** More rows than this are a book of their own, and a browser gives up on them. */
const MOST_ROWS = 3000;
const PAGE_PX = 980;

let last: (() => void) | null = null;

export const printSheet = async (layout: Layout, name: string): Promise<void> => {
  last?.();
  const { sheet, columns, rows, merges, pinned } = layout;
  const shown = Array.from({ length: sheet.columns }, (_, c) => c).filter((c) => columns.size(c) > 0);
  if (!shown.length) throw new ReaderError('empty');
  const paper = document.createElement('div');
  paper.className = 'sheet-paper';
  paper.setAttribute('aria-hidden', 'true');
  paper.dir = sheet.head.direction === 'rtl' ? 'rtl' : 'ltr';
  const wide = shown.reduce((n, c) => n + layout.widths[c], 0);
  const scale = Math.min(1, Math.max(0.45, PAGE_PX / wide));
  paper.style.fontSize = `${(10 * scale).toFixed(2)}pt`;
  const title = document.createElement('p');
  title.textContent = layout.csv ? name : `${name}, ${sheet.name}`;
  const table = document.createElement('table');
  const cols = document.createElement('colgroup');
  for (const c of shown) {
    const col = document.createElement('col');
    col.style.width = `${(layout.widths[c] / wide) * 100}%`;
    cols.append(col);
  }
  table.append(cols);
  const headRow = layout.headings.find((h) => h.line < 5)?.line ?? (pinned.rows ? pinned.rows - 1 : -1);
  const [top, body] = [document.createElement('thead'), document.createElement('tbody')];
  let count = 0;
  const end = Math.min(rows.count, layout.ordered ? rows.count : sheet.rows);
  let cut = false;
  for (let line = 0; line < end; line += 1) {
    if (!rows.size(line)) continue;
    if (count >= MOST_ROWS) {
      cut = true;
      break;
    }
    count += 1;
    const row = layout.row(line);
    const tr = document.createElement('tr');
    /** The column before which words of an earlier cell still run over this one. */
    let over = -1;
    for (const c of shown) {
      if (c < over) continue;
      const m = merges.at(row, c);
      if (m && (m.row !== row || shown.find((x) => x >= m.column) !== c)) continue;
      const td = document.createElement(line === headRow ? 'th' : 'td');
      const [r, k] = m ? [m.row, m.column] : [row, c];
      const spot = sheet.spot(r, k);
      if (m) {
        td.colSpan = shown.filter((x) => x >= m.column && x < m.column + m.columns).length;
        td.rowSpan = Math.max(1, Math.min(m.rows, end - line));
      }
      if (spot) {
        const kind = spot.part.kinds[spot.i];
        const look = sheet.lookOf(spot);
        td.textContent = sheet.shown(spot);
        const align = look.align ?? (kind === KIND.number || kind === KIND.date ? 'end' : 'start');
        td.style.textAlign = align;
        // Long words run over the empty cells beside them, as they do on the screen.
        if (!m && kind === KIND.text && align === 'start' && !look.wrap) {
          const need = (td.textContent ?? '').length * 7 * (sizeOf(look.size) / 13);
          let [have, cells] = [layout.widths[c], 1];
          for (const x of shown.slice(shown.indexOf(c) + 1)) {
            const beside = sheet.spot(row, x);
            if (have >= need || merges.at(row, x) || (beside && (sheet.shown(beside) || sheet.lookOf(beside).fill !== look.fill))) break;
            have += layout.widths[x];
            cells += 1;
            over = x + 1;
          }
          if (cells > 1) td.colSpan = cells;
        }
        if (look.bold) td.style.fontWeight = '600';
        if (look.italic) td.style.fontStyle = 'italic';
        if (look.fill) td.style.backgroundColor = look.fill;
        if (look.color) td.style.color = look.color;
        if (look.size) td.style.fontSize = `${((sizeOf(look.size) / 13) * 10 * scale).toFixed(2)}pt`;
      }
      tr.append(td);
    }
    (line <= headRow && line < 5 ? top : body).append(tr);
    if (count % 400 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (top.childElementCount) table.append(top);
  table.append(body);
  paper.append(title, table);
  if (cut) {
    const more = document.createElement('p');
    more.textContent = `The first ${MOST_ROWS.toLocaleString('en-US')} rows. The file has ${sheet.rows.toLocaleString('en-US')}, columns A to ${columnLetters(sheet.columns - 1)}.`;
    paper.append(more);
  }
  const was = document.title;
  let done = false;
  const clear = (): void => {
    if (done) return;
    done = true;
    if (last === clear) last = null;
    window.removeEventListener('afterprint', after);
    document.title = was;
    paper.remove();
  };
  const after = (): void => void setTimeout(clear, 500);
  last = clear;
  document.body.append(paper);
  document.title = name.replace(/\.[a-z0-9]{2,5}$/i, '');
  window.addEventListener('afterprint', after);
  window.print();
  // Some browsers never say that they are done.
  setTimeout(clear, 10 * 60_000);
};
