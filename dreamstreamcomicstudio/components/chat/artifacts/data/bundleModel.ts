// A set of files made for someone: what each one is, how much is in it, and how to look at it before keeping it. Pure.
import type { BundleFile, DataTableArtifact, ResourceBundleArtifact } from '../../../../apiTypes';
import type { IconName } from '../../../icons';
import { listWords } from './figures';
import { minutesToRead } from './reportModel';

export type Look = 'words' | 'table' | 'text';
export interface Kept extends BundleFile {
  id: string;
  look: Look;
  icon: IconName;
  mime: string;
  bytes: number;
  /** "3 min to read", "12 rows, 3 columns", "48 lines". */
  much: string;
  table?: DataTableArtifact;
}

const MIME: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', html: 'text/html', htm: 'text/html', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', txt: 'text/plain',
  py: 'text/x-python', js: 'text/javascript', ts: 'text/typescript', sql: 'application/sql', css: 'text/css', xml: 'application/xml', yaml: 'text/yaml', yml: 'text/yaml', svg: 'image/svg+xml', ics: 'text/calendar'
};
const PLAIN = new Set(['txt', 'ics', 'text', 'log']);

const extOf = (name: string): string => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
const plural = (n: number, one: string): string => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

/** Rows and cells of a file whose values stand between commas, semicolons or tabs, with quotes read as they are meant. */
export const readRows = (text: string, name = ''): string[][] => {
  const source = text.replace(/^\uFEFF/, '');
  const head = source.split(/\r?\n/, 1)[0];
  const count = (mark: string): number => head.split(mark).length;
  const mark = extOf(name) === 'tsv' ? '\t' : [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === mark) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
};

const tableOf = (file: BundleFile): DataTableArtifact | null => {
  const [head, ...rows] = readRows(file.content, file.name);
  if (!head || head.length < 2 || !rows.length) return null;
  return { title: '', columns: head.map((label, i) => ({ label: label.trim() || `Column ${i + 1}` })), rows: rows.map((r) => head.map((_, i) => r[i] ?? '')) } as DataTableArtifact;
};

export const sizeWords = (bytes: number): string => (bytes < 1000 ? `${bytes} bytes` : `${(bytes / 1000).toLocaleString(undefined, { maximumFractionDigits: bytes < 10_000 ? 1 : 0 })} KB`);

/** "4 files, 12 KB". */
export const sizeOf = (files: readonly Kept[]): string | null =>
  files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}, ${sizeWords(files.reduce((a, f) => a + f.bytes, 0))}` : null;

export const readBundle = (data: ResourceBundleArtifact): Kept[] =>
  (data.files ?? [])
    .filter((f): f is BundleFile => Boolean(f?.name) && typeof f.content === 'string')
    .map((f, i) => {
      const ext = extOf(f.name);
      const table = ext === 'csv' || ext === 'tsv' ? tableOf(f) : null;
      const look: Look = table ? 'table' : ext === 'md' || ext === 'markdown' ? 'words' : 'text';
      const lines = f.content.replace(/\n$/, '').split('\n').length;
      const written = look === 'words' || PLAIN.has(ext) || !ext;
      return {
        ...f,
        id: `file:${i}`,
        look,
        icon: table ? 'file-sheet' : written ? 'file-text' : 'file-code',
        mime: MIME[ext] ?? 'text/plain',
        bytes: new TextEncoder().encode(f.content).length,
        much: !f.content.trim() ? 'Empty' : table ? `${plural(table.rows.length, 'row')}, ${plural(table.columns.length, 'column')}` : written ? `${minutesToRead(f.content)} min to read` : plural(lines, 'line'),
        ...(table ? { table } : {})
      };
    });

/** "Study guide", from its own label or its file name. */
export const nameOfFile = (f: BundleFile): string => {
  const stem = f.name.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : f.name;
};

export const tellBundle = (files: readonly Kept[]): string => {
  const names = files.map((f, i) => (i ? nameOfFile(f).replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase()) : nameOfFile(f)));
  return names.length ? `${listWords(names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more`] : names)}, ready to keep.` : 'There are no files in this set.';
};
