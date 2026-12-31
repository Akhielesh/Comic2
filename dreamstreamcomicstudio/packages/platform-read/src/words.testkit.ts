// Small documents and books built from their parts, for the tests of the parsers of words.
import { makeZip, type Part } from './zip.testkit.js';
import type { Block, Pages, TextRun } from './contract.js';

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export interface DocxParts {
  body: string;
  styles?: string;
  numbering?: string;
  footnotes?: string;
  endnotes?: string;
  settings?: string;
  core?: string;
  /** Relations of the document: id, type, target, and whether it is outside. */
  rels?: readonly [id: string, type: string, target: string, outside?: boolean][];
  more?: readonly Part[];
}

export const docx = (p: DocxParts): Uint8Array => {
  const rels: [string, string, string, boolean?][] = [...(p.rels ?? [])];
  const parts: Part[] = [];
  for (const [name, inner] of [['styles', p.styles], ['numbering', p.numbering], ['footnotes', p.footnotes], ['endnotes', p.endnotes], ['settings', p.settings]] as const) {
    if (inner === undefined) continue;
    rels.push([`own-${name}`, name, `${name}.xml`]);
    parts.push({ name: `word/${name}.xml`, data: `<?xml version="1.0"?><w:${name} ${NS}>${inner}</w:${name}>` });
  }
  const relation = ([id, type, target, outside]: readonly [string, string, string, boolean?]): string => `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"${outside ? ' TargetMode="External"' : ''}/>`;
  return makeZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: '_rels/.rels', data: `<Relationships>${relation(['rId1', 'officeDocument', 'word/document.xml'])}</Relationships>` },
    ...(p.core === undefined ? [] : [{ name: 'docProps/core.xml', data: `<cp:coreProperties xmlns:cp="cp" xmlns:dc="dc">${p.core}</cp:coreProperties>` }]),
    { name: 'word/_rels/document.xml.rels', data: `<Relationships>${rels.map(relation).join('')}</Relationships>` },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${p.body}</w:body></w:document>` },
    ...parts,
    ...(p.more ?? [])
  ]);
};
/** A paragraph: its properties, then its runs (plain words become one). */
export const p = (inner: string, props = ''): string => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner.startsWith('<') || !inner ? inner : r(inner)}</w:p>`;
export const r = (text: string, props = ''): string => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
export const list = (id: number, level = 0): string => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;
export const level = (n: number, format: string, text: string, more = ''): string => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${more}<w:lvlText w:val="${text}"/></w:lvl>`;
export const style = (id: string, name: string, inner = '', attrs = ''): string => `<w:style w:type="paragraph" w:styleId="${id}" ${attrs}><w:name w:val="${name}"/>${inner}</w:style>`;
/** A picture in its line. */
export const drawing = (embed: string, w = 100, h = 50, alt = ''): string =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="${w * 9525}" cy="${h * 9525}"/><wp:docPr id="1" name="x"${alt ? ` descr="${alt}"` : ''}/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${embed}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

/** The head of a PNG of this size: enough to be known as one and measured. */
export const png = (w: number, h: number): Uint8Array => {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};

export interface EpubParts {
  /** File name and what its body holds, in reading order; a whole page when it starts with "<html" or "<?xml". */
  pages: readonly [file: string, body: string, attrs?: string][];
  nav?: string;
  ncx?: string;
  meta?: string;
  manifest?: string;
  guide?: string;
  more?: readonly Part[];
}
export const xhtml = (body: string, head = ''): string => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title>${head}</head><body>${body}</body></html>`;
export const epub = (b: EpubParts): Uint8Array =>
  makeZip([
    { name: 'mimetype', data: 'application/epub+zip', method: 0 },
    { name: 'META-INF/container.xml', data: '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    {
      name: 'OPS/book.opf',
      data: `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${b.meta ?? '<dc:title>A book</dc:title><dc:language>en</dc:language>'}</metadata><manifest>${b.pages.map(([file], i) => `<item id="p${i}" href="${file}" media-type="application/xhtml+xml"/>`).join('')}${b.nav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}${b.ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ''}${b.manifest ?? ''}</manifest><spine${b.ncx ? ' toc="ncx"' : ''}>${b.pages.map(([, , attrs], i) => `<itemref idref="p${i}" ${attrs ?? ''}/>`).join('')}</spine>${b.guide ? `<guide>${b.guide}</guide>` : ''}</package>`
    },
    ...b.pages.map(([file, body]) => ({ name: `OPS/${file}`, data: /^<(?:html|\?xml)/.test(body) ? body : xhtml(body) })),
    ...(b.nav ? [{ name: 'OPS/nav.xhtml', data: xhtml(`<nav epub:type="toc"><ol>${b.nav}</ol></nav>`) }] : []),
    ...(b.ncx ? [{ name: 'OPS/toc.ncx', data: `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${b.ncx}</navMap></ncx>` }] : []),
    ...(b.more ?? [])
  ]);

const ODF =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"';
export const odt = (body: string, how: { auto?: string; styles?: string; meta?: string; more?: readonly Part[] } = {}): Uint8Array =>
  makeZip([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text', method: 0 },
    { name: 'content.xml', data: `<office:document-content ${ODF}><office:automatic-styles>${how.auto ?? ''}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>` },
    { name: 'styles.xml', data: `<office:document-styles ${ODF}><office:styles>${how.styles ?? ''}</office:styles></office:document-styles>` },
    { name: 'meta.xml', data: `<office:document-meta ${ODF}><office:meta>${how.meta ?? ''}</office:meta></office:document-meta>` },
    ...(how.more ?? [])
  ]);

// ── A document as lines somebody can read in a test ─────────────────────────────────────────────────────────────────

const runSays = ({ text, ...look }: TextRun): string => {
  const said = Object.entries(look).map(([k, v]) => (v === true ? k : `${k}=${String(v)}`));
  return said.length ? `{${said.join(' ')}|${text}}` : text;
};
export const runsSay = (runs: readonly TextRun[]): string => runs.map(runSays).join('');
/** One line for each block: "2 heading1 The plan". A table's cells follow it, set in. */
export const lines = (blocks: readonly Block[], ids = false): string[] =>
  blocks.flatMap((b): string[] => {
    const head = ids ? `${b.id} ` : '';
    const more = `${'align' in b && b.align ? ` ${b.align}` : ''}${'indent' in b && b.indent ? ` in${b.indent}` : ''}${b.direction ? ` ${b.direction}` : ''}`;
    const caption = 'caption' in b && b.caption ? ` / ${runsSay(b.caption)}` : '';
    switch (b.as) {
      case 'heading':
        return [`${head}h${b.level}${more}: ${runsSay(b.runs)}`];
      case 'text':
        return [`${head}p${more}: ${runsSay(b.runs)}`];
      case 'item':
        return [`${head}${'  '.repeat(b.depth)}${b.mark ?? (b.ordered ? '#' : '-')} ${runsSay(b.runs)}${more}`];
      case 'quote':
        return [`${head}quote${more}: ${runsSay(b.runs)}`];
      case 'code':
        return [`${head}code${b.language ? ` ${b.language}` : ''}: ${b.text.replace(/\n/g, '\\n')}`];
      case 'picture':
        return [`${head}picture ${b.picture} ${b.width ?? '?'}x${b.height ?? '?'}${b.alt ? ` "${b.alt}"` : ''}${caption}`];
      case 'formula':
        return [`${head}formula: ${b.text}`];
      case 'missing':
        return [`${head}missing: ${b.what}`];
      case 'table':
        return [
          `${head}table${b.widths ? ` ${b.widths.join(',')}` : ''}${caption}`,
          ...b.rows.map((row) => `${row.head ? '  head' : '  row'} ${row.cells.map((c) => `[${c.across ? `>${c.across} ` : ''}${c.down ? `v${c.down} ` : ''}${c.fill ? `${c.fill} ` : ''}${lines(c.blocks).join('; ').replace(/(^|; )p: /g, '$1')}]`).join(' ')}`)
        ];
      default:
        return [`${head}${b.as}`];
    }
  });
export const allLines = (pages: Pages, ids = false): string[] => pages.chapters.flatMap((c) => lines(c.blocks, ids));
