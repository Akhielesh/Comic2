// Workbooks made in a test, from the few parts that matter to it.
import { makeZip, type Part } from './zip.testkit';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const relations = (rows: readonly [id: string, type: string, target: string, outside?: boolean][]): string =>
  `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows.map(([id, type, target, outside]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${outside ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

export interface TestSheet {
  name: string;
  /** What stands in `<worksheet>`; a string of rows alone is put into `<sheetData>`. */
  xml: string;
  state?: 'hidden' | 'veryHidden';
  relations?: Parameters<typeof relations>[0];
}
export interface TestBook {
  sheets: TestSheet[];
  /** What stands in `<styleSheet>`. */
  styles?: string;
  words?: string[];
  /** What stands in `<workbook>` beside the sheets. */
  book?: string;
  relations?: Parameters<typeof relations>[0];
  parts?: Part[];
}
export const NUMBERS = '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00&quot; EUR&quot;"/></numFmts><fonts count="2"><font><sz val="11"/></font><font><b/><sz val="14"/><color rgb="FFFF0000"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEEFF"/></patternFill></fill></fills><borders count="1"><border/></borders><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="164" fontId="0" fillId="0"/><xf numFmtId="14" fontId="0" fillId="0"/><xf numFmtId="0" fontId="1" fillId="2"><alignment horizontal="center" wrapText="1"/></xf><xf numFmtId="9" fontId="0" fillId="0"/><xf numFmtId="49" fontId="0" fillId="0"/></cellXfs>';

export const makeBook = ({ sheets, styles = NUMBERS, words, book = '', relations: more = [], parts = [] }: TestBook): Uint8Array =>
  makeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' },
    { name: '_rels/.rels', data: relations([['rId1', 'officeDocument', 'xl/workbook.xml']]) },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0"?><workbook xmlns="${MAIN}" xmlns:r="${REL}">${book}<sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="s${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: relations([...sheets.map((_, i): [string, string, string] => [`s${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), ['st', 'styles', 'styles.xml'], ...(words ? [['ss', 'sharedStrings', 'sharedStrings.xml'] as [string, string, string]] : []), ...more]) },
    { name: 'xl/styles.xml', data: `<?xml version="1.0"?><styleSheet xmlns="${MAIN}">${styles}</styleSheet>` },
    ...(words ? [{ name: 'xl/sharedStrings.xml', data: `<?xml version="1.0"?><sst xmlns="${MAIN}">${words.map((w) => `<si>${w.startsWith('<') ? w : `<t>${w}</t>`}</si>`).join('')}</sst>` }] : []),
    ...sheets.flatMap((s, i): Part[] => [
      { name: `xl/worksheets/sheet${i + 1}.xml`, data: `<?xml version="1.0"?><worksheet xmlns="${MAIN}" xmlns:r="${REL}">${s.xml.startsWith('<row') || !s.xml ? `<sheetData>${s.xml}</sheetData>` : s.xml}</worksheet>` },
      ...(s.relations ? [{ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: relations(s.relations) }] : [])
    ]),
    ...parts
  ]);

/** Rows of plain values: words in place, numbers, `null` for nothing. */
export const rowsOf = (rows: readonly (readonly (string | number | null)[])[], from = 1): string =>
  rows.map((cells, r) => `<row r="${from + r}">${cells.map((v, c) => (v === null ? '' : typeof v === 'number' ? `<c r="${letter(c)}${from + r}"><v>${v}</v></c>` : `<c r="${letter(c)}${from + r}" t="inlineStr"><is><t>${v}</t></is></c>`)).join('')}</row>`).join('');
const letter = (c: number): string => (c < 26 ? String.fromCharCode(65 + c) : letter(Math.floor(c / 26) - 1) + letter(c % 26));

/** An OpenDocument sheet: what stands in `<office:spreadsheet>`. */
export const makeOds = (body: string, { styles = '', settings, parts = [] }: { styles?: string; settings?: string; parts?: Part[] } = {}): Uint8Array =>
  makeZip([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet', method: 0 },
    { name: 'content.xml', data: `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>` },
    ...(settings ? [{ name: 'settings.xml', data: settings }] : []),
    ...parts
  ]);
