// What the card of files knows without drawing anything: which files can be saved, their bytes, what kind each one is
// in plain words, and the page inside an .html file.

import type { MadeFile, MadeFilesArtifact } from '../../../apiTypes';
import { isWebPage, isWholePage } from '../../../shared/websitePage';

export const MADE_FILES = 'made_files';

const INLINE_FILE = /^data:[^,]*;base64,/i;

/** The files a payload really holds. Only inline data counts: a script's file is never fetched from an address. */
export const readMadeFiles = (data: MadeFilesArtifact | null | undefined): MadeFile[] =>
  (Array.isArray(data?.files) ? data.files : [])
    .filter((f): f is MadeFile => !!f && typeof f.name === 'string' && !!f.name.trim())
    .map((f) => ({
      name: f.name.trim(),
      mimeType: typeof f.mimeType === 'string' ? f.mimeType : 'application/octet-stream',
      size: typeof f.size === 'number' && f.size >= 0 ? f.size : 0,
      ...(typeof f.dataUrl === 'string' && INLINE_FILE.test(f.dataUrl) ? { dataUrl: f.dataUrl } : {}),
      ...(typeof f.note === 'string' && f.note.trim() ? { note: f.note.trim() } : {})
    }));

/** The bytes of a file, or null when they cannot be read. `max` reads only the start. */
export const fileBytes = (file: MadeFile, max?: number): Uint8Array<ArrayBuffer> | null => {
  if (!file.dataUrl) return null;
  const from = file.dataUrl.indexOf(',') + 1;
  try {
    // Whole base64 groups only: four characters are three bytes.
    const body = max === undefined ? file.dataUrl.slice(from) : file.dataUrl.slice(from, from + Math.ceil(max / 3) * 4);
    return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

export const fileText = (file: MadeFile, max?: number): string => {
  const bytes = fileBytes(file, max);
  // A start that stops inside a character ends in a replacement mark.
  return bytes ? new TextDecoder().decode(bytes).replace(/\uFFFD+$/, '') : '';
};

/** "site/style.min.css" is { folder: "site", stem: "style.min", ext: ".css" }: the ending stays readable in a long name. */
export const nameParts = (name: string): { folder: string; base: string; stem: string; ext: string } => {
  const cut = name.lastIndexOf('/');
  const base = name.slice(cut + 1) || name;
  const ext = /[^.](\.[a-z0-9]{1,8})$/i.exec(base)?.[1] ?? '';
  return { folder: cut > 0 ? name.slice(0, cut) : '', base, stem: ext ? base.slice(0, -ext.length) : base, ext };
};

export type MadeKind = 'table' | 'page' | 'pdf' | 'archive' | 'code' | 'slides' | 'text' | 'file';

const KINDS: Record<string, [MadeKind, string]> = {
  csv: ['table', 'CSV'], tsv: ['table', 'TSV'], xlsx: ['table', 'Excel'], xls: ['table', 'Excel'],
  html: ['page', 'Web page'], htm: ['page', 'Web page'],
  pdf: ['pdf', 'PDF'],
  zip: ['archive', 'ZIP'], gz: ['archive', 'GZ'], tar: ['archive', 'TAR'],
  json: ['code', 'JSON'], xml: ['code', 'XML'], yaml: ['code', 'YAML'], yml: ['code', 'YAML'], js: ['code', 'JavaScript'], css: ['code', 'CSS'], py: ['code', 'Python'], sql: ['code', 'SQL'],
  pptx: ['slides', 'PowerPoint'],
  docx: ['text', 'Word'], txt: ['text', 'Text'], md: ['text', 'Markdown'], log: ['text', 'Log'], ics: ['text', 'Calendar file']
};

export const kindOf = (name: string): { kind: MadeKind; word: string } => {
  const ext = nameParts(name).ext.slice(1);
  const [kind, word] = KINDS[ext.toLowerCase()] ?? ['file', ext ? ext.toUpperCase() : 'File'];
  return { kind, word };
};

export const isPageFile = (file: MadeFile): boolean => !!file.dataUrl && kindOf(file.name).kind === 'page';

/** Files whose first lines say something: a table, words or code, and never a packed format. */
export const hasReadableStart = (file: MadeFile): boolean =>
  !!file.dataUrl && file.size > 0 && (/^text\/(?!html)/.test(file.mimeType) || /^application\/(?:json|xml|yaml)$/.test(file.mimeType));

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The page inside an .html file, ready for the page card. A file is finished when the script ends, so one that leaves
 * out its last tag is still a whole page, and a piece of HTML (a table from pandas) gets a page around it.
 */
export const pageOf = (file: MadeFile): string => {
  const html = fileText(file);
  if (isWholePage(html)) return html;
  if (isWebPage(html)) return `${html}\n</html>`;
  return `<!doctype html>\n<html>\n<head><meta charset="utf-8"><title>${escapeHtml(nameParts(file.name).base)}</title></head>\n<body>\n${html}\n</body>\n</html>`;
};
