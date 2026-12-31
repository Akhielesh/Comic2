import type { FilesArtifact, MadeFile, MadeFileLook } from '../../../apiTypes';
import { formatBytes } from '../../../services/chatLibrary';

// What a card of made files says about each file, and how its bytes get from the chat to the person's device. The file
// travels inside the artifact, so nothing is fetched and a file is still there after a reload.

/** The part after the last dot of the file's own name, in small letters. */
export const endingOf = (name: string): string => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? '';

const KIND: Record<string, string> = {
  xlsx: 'Excel workbook', xlsm: 'Excel workbook', csv: 'CSV table', tsv: 'TSV table',
  docx: 'Word document', pdf: 'PDF', pptx: 'Slides', md: 'Markdown', markdown: 'Markdown', txt: 'Text', log: 'Log',
  html: 'Web page', htm: 'Web page', json: 'JSON data', ndjson: 'JSON data', jsonl: 'JSON data', geojson: 'Map data', xml: 'XML data', yaml: 'YAML data', yml: 'YAML data',
  zip: 'Zip archive', ics: 'Calendar file', vcf: 'Contacts', srt: 'Subtitles', py: 'Python script', sql: 'SQL script', parquet: 'Parquet data', db: 'Database', sqlite: 'Database',
  png: 'Picture', jpg: 'Picture', jpeg: 'Picture', webp: 'Picture', gif: 'Animated picture', svg: 'Drawing (SVG)', wav: 'Sound', mp3: 'Sound', mp4: 'Video'
};

export const kindOf = (name: string): string => {
  const ending = endingOf(name);
  return KIND[ending] ?? (ending ? `${ending.toUpperCase()} file` : 'File');
};

/** Tells kinds of file apart at a glance: the 0-based hue of its icon, or -1 for a plain one. */
export const hueOf = (file: MadeFile): number => {
  const ending = endingOf(file.name);
  if (isPicture(file)) return 4;
  if (/^(xlsx|xlsm|csv|tsv|parquet)$/.test(ending)) return 5;
  if (ending === 'pptx') return 2;
  if (ending === 'pdf') return 1;
  if (/^(docx|md|markdown|txt|html?)$/.test(ending)) return 0;
  return /^(json|ndjson|jsonl|geojson|xml|ya?ml|py|sql|db|sqlite)$/.test(ending) ? 3 : -1;
};

export const isPicture = (file: MadeFile): boolean => /^image\//.test(file.mimeType);
export const isPdf = (file: MadeFile): boolean => file.mimeType === 'application/pdf';
/** Plain words, whatever the kind: what a copy button and "Show all" can use. */
export const isWords = (file: MadeFile): boolean => /^text\/|json|xml|yaml|x-sh|sql/.test(file.mimeType) && !/openxmlformats|svg/.test(file.mimeType);

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** The one measure that says how much is in it: "3 sheets", "420 rows", "2 pages", "8 slides". */
export const sizeInWords = (look?: MadeFileLook): string | undefined => {
  if (!look) return undefined;
  if (look.kind === 'table') {
    const sheets = look.sheets.length + (look.more ?? 0);
    const total = look.sheets[0]?.total;
    return sheets > 1 ? count(sheets, 'sheet') : total === undefined ? undefined : count(total, 'row');
  }
  if (look.kind === 'text') return count(look.lines, 'line');
  if (look.kind === 'page') return look.pages ? count(look.pages, 'page') : look.words ? count(look.words, 'word') : undefined;
  if (look.kind === 'slides') return count(look.total, 'slide');
  return `${count(look.total, 'file')} inside`;
};

/** Under a file's name: what it is, how much is in it, how big it is. */
export const factsOf = (file: MadeFile): string[] =>
  [kindOf(file.name), sizeInWords(file.look), formatBytes(file.bytes)].filter((f): f is string => !!f);

/** "charts/" and "sales.png". */
export const partsOf = (name: string): { folder: string; file: string } => {
  const at = name.lastIndexOf('/') + 1;
  return { folder: name.slice(0, at), file: name.slice(at) };
};

/** The files that can really be given to the person: one with no bytes in it is not shown as if it were there. */
export const readFiles = (data: FilesArtifact | null | undefined): MadeFile[] =>
  (Array.isArray(data?.files) ? data.files : []).filter((f) => !!f && typeof f.name === 'string' && !!f.name && typeof f.dataUri === 'string' && f.dataUri.startsWith('data:'));

/** What the script saved, byte for byte. */
export const bytesOf = (file: MadeFile): Uint8Array<ArrayBuffer> => {
  const comma = file.dataUri.indexOf(',');
  const body = file.dataUri.slice(comma + 1);
  if (!file.dataUri.slice(0, comma).endsWith(';base64')) return new TextEncoder().encode(decodeURIComponent(body));
  const raw = atob(body);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};

export const blobOf = (file: MadeFile): Blob => new Blob([bytesOf(file)], { type: file.mimeType || 'application/octet-stream' });

/** The words in a text file. */
export const wordsOf = (file: MadeFile): string => new TextDecoder().decode(bytesOf(file)).replace(/^\uFEFF/, '');

/** A name for the zip that holds them all. */
export const zipName = (title?: string): string => `${(title || 'files').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'files'}.zip`;

/** What was made and is not on the card, with the way to still get it. */
export const leftWords = (left: FilesArtifact['left']): string | undefined => {
  if (!Array.isArray(left) || !left.length) return undefined;
  const large = left.filter((f) => f.reason === 'large');
  const name = ({ name, bytes }: { name: string; bytes: number }): string => `${name} (${formatBytes(bytes)})`;
  const list = (files: typeof left): string => (files.length > 3 ? `${files.slice(0, 3).map(name).join(', ')} and ${files.length - 3} more` : files.map(name).join(', '));
  const said = [
    large.length ? `${list(large)} ${large.length === 1 ? 'is' : 'are'} too large to keep in a chat. Ask for a smaller version, or one part at a time.` : '',
    left.length > large.length ? `Not shown, because there were too many files: ${list(left.filter((f) => f.reason !== 'large'))}. Ask for them in a zip.` : ''
  ];
  return said.filter(Boolean).join(' ');
};

/** A cell that is a figure: those line up on the right. */
export const isFigure = (cell: string): boolean => /^[-+(]?\s?[$€£¥]?\s?\d[\d,.\s]*(?:e[-+]?\d+)?\s?%?\)?$/i.test(cell.trim());

/** Whether a column holds figures: every cell with something in it does. */
export const figureColumns = (rows: readonly (readonly string[])[], width: number): boolean[] =>
  Array.from({ length: width }, (_, c) => {
    const cells = rows.map((r) => r[c] ?? '').filter((v) => v.trim());
    return cells.length > 0 && cells.every(isFigure);
  });

type Block = Extract<MadeFileLook, { kind: 'page' }>['blocks'][number];
export type PagePart = { as: Exclude<Block['as'], 'row' | 'item'>; text: string } | { as: 'table'; rows: string[][] } | { as: 'list'; items: string[] };

/** A page's opening with its rows put back together as a table, and its points as one list. */
export const pageParts = (blocks: readonly Block[]): PagePart[] => {
  const parts: PagePart[] = [];
  for (const { as, text } of blocks) {
    const last = parts[parts.length - 1];
    if (as === 'row') {
      const cells = text.split(' | ');
      if (last?.as === 'table') last.rows.push(cells);
      else parts.push({ as: 'table', rows: [cells] });
    } else if (as === 'item') {
      if (last?.as === 'list') last.items.push(text);
      else parts.push({ as: 'list', items: [text] });
    } else parts.push({ as, text });
  }
  return parts;
};
