// Small PDFs written by hand for the tests of the PDF reader, so that every place on the page is known.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pdfAssetSource } from '../services/reader/pdfAssets';

/** Left edge, baseline from the top, size, words, font: 0 serif, 1 serif bold, 2 sans. */
export type MadeLine = [x: number, down: number, size: number, words: string, font?: 0 | 1 | 2];
export interface MadePage {
  size?: [number, number];
  rotate?: number;
  lines?: MadeLine[];
  /** Drawing instructions of its own. */
  draw?: string;
  /** Annotation dictionaries. `P3` stands for the third page. */
  annots?: string[];
}
export interface MadePdf {
  pages: MadePage[];
  outline?: { title: string; page: number; down?: number }[];
  labels?: string;
  info?: string;
  lang?: string;
  /** More entries of the catalog. */
  root?: string;
}

const quoted = (words: string): string =>
  `(${[...words].map((c) => {
    const code = c === '\u2019' ? 0x92 : c.charCodeAt(0);
    return '()\\'.includes(c) ? `\\${c}` : code > 126 ? `\\${code.toString(8).padStart(3, '0')}` : c;
  }).join('')})`;

export const makePdf = ({ pages, outline = [], labels, info, lang, root = '' }: MadePdf): Blob => {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  add('');
  add('');
  const fonts = ['Times-Roman', 'Times-Bold', 'Helvetica'].map((name) => add(`<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`));
  const first = objects.length + 1;
  const pageAt = (n: number): number => first + (n - 1) * 2;
  const named = (body: string): string => body.replace(/\bP(\d+)\b/g, (_, n: string) => `${pageAt(Number(n))} 0 R`);
  for (const { size: [width, height] = [612, 792], rotate, lines = [], draw = '', annots } of pages) {
    const content = `${draw}\nBT ${lines.map(([x, down, size, words, font = 0]) => `/F${font} ${size} Tf 1 0 0 1 ${x} ${height - down} Tm ${quoted(words)} Tj`).join('\n')} ET`;
    add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]${rotate ? `/Rotate ${rotate}` : ''}/Contents ${objects.length + 2} 0 R/Resources<</Font<<${fonts.map((f, i) => `/F${i} ${f} 0 R`).join('')}>>>>${annots ? `/Annots[${annots.map(named).join('')}]` : ''}>>`);
    add(`<</Length ${content.length}>>stream\n${content}\nendstream`);
  }
  let contents = '';
  if (outline.length) {
    const top = objects.length + 1;
    contents = `/Outlines ${top} 0 R`;
    add(`<</Type/Outlines/First ${top + 1} 0 R/Last ${top + outline.length} 0 R/Count ${outline.length}>>`);
    outline.forEach(({ title, page, down }, i) =>
      add(`<</Title${quoted(title)}/Parent ${top} 0 R/Dest[${pageAt(page)} 0 R/XYZ 0 ${down === undefined ? 'null' : (pages[page - 1].size?.[1] ?? 792) - down} null]${i ? `/Prev ${top + i} 0 R` : ''}${i < outline.length - 1 ? `/Next ${top + i + 2} 0 R` : ''}>>`)
    );
  }
  objects[0] = `<</Type/Catalog/Pages 2 0 R${contents}${labels ? `/PageLabels<</Nums[${labels}]>>` : ''}${lang ? `/Lang(${lang})` : ''}${root}>>`;
  objects[1] = `<</Type/Pages/Kids[${pages.map((_, i) => `${pageAt(i + 1)} 0 R`).join(' ')}]/Count ${pages.length}>>`;
  const about = info ? add(`<<${info}>>`) : 0;
  let file = '%PDF-1.7\n';
  const at = objects.map((body, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R${about ? `/Info ${about} 0 R` : ''}>>\nstartxref\n${table}\n%%EOF`;
  return new Blob([Uint8Array.from(file, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
};

/** What the reader's site would answer, from the installed files. */
export const assetFromDisk = async (name: string): Promise<Uint8Array> => new Uint8Array(readFileSync(path.join(__dirname, '..', pdfAssetSource(name))));

/** A paragraph set in lines of a given height. */
export const paragraph = (x: number, down: number, words: string[], size = 11, font: 0 | 1 | 2 = 0): MadeLine[] => words.map((line, i) => [x, down + i * size * 1.3, size, line, font]);
