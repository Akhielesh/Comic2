// Small real files of every kind the message box takes, built here by hand, each with the same two facts in it: a notice
// period of sixty days and a fee of 450. For the end-to-end tests: a File in, and what the model receives out.
import { strToU8, zipSync, type Zippable } from 'fflate';

const bytes = (parts: Record<string, string>, first?: string): Uint8Array<ArrayBuffer> => {
  // An EPUB and an OpenDocument say what they are in a first, uncompressed entry.
  const files: Zippable = first ? { mimetype: [strToU8(first), { level: 0 }] } : {};
  for (const [name, text] of Object.entries(parts)) files[name] = strToU8(text);
  return new Uint8Array(zipSync(files));
};
const file = (name: string, type: string, data: BlobPart): File => new File([data], name, { type });
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...targets: [id: string, type: string, target: string][]): string =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const types = (...parts: [part: string, type: string][]): string =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;

export const NOTICE = 'Either side may end this agreement with sixty days of written notice.';
export const FEE = 'Ending it early costs a fee of 450 euros.';

export const docxFile = (name = 'Agreement.docx'): File => {
  const p = (text: string, style?: string): string => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return file(
    name,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes({
      '[Content_Types].xml': types(['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles']),
      '_rels/.rels': rels(['rId1', 'officeDocument', 'word/document.xml']),
      'word/_rels/document.xml.rels': rels(['rId1', 'styles', 'styles.xml']),
      'word/styles.xml': `${XML}<w:styles ${w}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`,
      'word/document.xml': `${XML}<w:document ${w}><w:body>${p('Parties', 'Heading1')}${p('This agreement is between two sides.')}${p('Termination', 'Heading1')}${p(NOTICE)}${p(FEE)}</w:body></w:document>`
    })
  );
};

export const xlsxFile = (name = 'Costs.xlsx'): File => {
  const m = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const cell = (ref: string, v: string | number): string => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const sheet = (rows: (string | number)[][]): string =>
    `${XML}<worksheet ${m}><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(`${'ABC'[c]}${i + 1}`, v)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return file(
    name,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes({
      '[Content_Types].xml': types(['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['/xl/worksheets/sheet2.xml', 'spreadsheetml.worksheet']),
      '_rels/.rels': rels(['rId1', 'officeDocument', 'xl/workbook.xml']),
      'xl/_rels/workbook.xml.rels': rels(['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml']),
      'xl/workbook.xml': `${XML}<workbook ${m} xmlns:r="${REL}"><sheets><sheet name="Fees" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      'xl/worksheets/sheet1.xml': sheet([['What', 'Euros'], ['Ending early', 450], ['Cleaning', 90]]),
      'xl/worksheets/sheet2.xml': sheet([['Notice', 'sixty days']])
    })
  );
};

export const pptxFile = (name = 'Overview.pptx'): File => {
  const ns = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${REL}"`;
  const shape = (id: number, text: string, title = false): string =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr/><p:nvPr>${title ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const slide = (title: string, text: string): string =>
    `${XML}<p:sld ${ns}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shape(2, title, true)}${shape(3, text)}</p:spTree></p:cSld></p:sld>`;
  return file(
    name,
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    bytes({
      '[Content_Types].xml': types(['/ppt/presentation.xml', 'presentationml.presentation.main'], ['/ppt/slides/slide1.xml', 'presentationml.slide'], ['/ppt/slides/slide2.xml', 'presentationml.slide']),
      '_rels/.rels': rels(['rId1', 'officeDocument', 'ppt/presentation.xml']),
      'ppt/_rels/presentation.xml.rels': rels(['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml']),
      'ppt/presentation.xml': `${XML}<p:presentation ${ns}><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`,
      'ppt/slides/slide1.xml': slide('Agreement', 'What we agreed'),
      'ppt/slides/slide2.xml': slide('Termination', `${NOTICE} ${FEE}`)
    })
  );
};

export const epubFile = (name = 'Handbook.epub'): File => {
  const page = (title: string, text: string): string => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1><p>${text}</p></body></html>`;
  return file(
    name,
    'application/epub+zip',
    bytes(
      {
        'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'OEBPS/content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>The Handbook</dc:title><dc:creator>M. Quill</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
        'OEBPS/nav.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">Parties</a></li><li><a href="b.xhtml">Termination</a></li></ol></nav></body></html>',
        'OEBPS/a.xhtml': page('Parties', 'There are two sides.'),
        'OEBPS/b.xhtml': page('Termination', `${NOTICE} ${FEE}`)
      },
      'application/epub+zip'
    )
  );
};

const OFFICE = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.3"';
const manifest = (type: string): string => `<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="${type}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
export const odtFile = (name = 'Agreement.odt'): File => {
  const type = 'application/vnd.oasis.opendocument.text';
  return file(name, type, bytes({ 'META-INF/manifest.xml': manifest(type), 'content.xml': `<?xml version="1.0"?><office:document-content ${OFFICE}><office:body><office:text><text:h text:outline-level="1">Termination</text:h><text:p>${NOTICE}</text:p><text:p>${FEE}</text:p></office:text></office:body></office:document-content>` }, type));
};
export const odsFile = (name = 'Costs.ods'): File => {
  const type = 'application/vnd.oasis.opendocument.spreadsheet';
  const row = (what: string, n: number): string => `<table:table-row><table:table-cell office:value-type="string"><text:p>${what}</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="${n}"><text:p>${n}</text:p></table:table-cell></table:table-row>`;
  return file(name, type, bytes({ 'META-INF/manifest.xml': manifest(type), 'content.xml': `<?xml version="1.0"?><office:document-content ${OFFICE}><office:body><office:spreadsheet><table:table table:name="Fees">${row('Ending early', 450)}${row('Days of notice', 60)}</table:table></office:spreadsheet></office:body></office:document-content>` }, type));
};

/** A PDF of plain pages of text, one line of the print for each line given. An empty page is one that holds only a picture. */
export const pdfFile = (pages: readonly (readonly string[])[], name = 'Agreement.pdf'): File => {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const picture = add('<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nz\nendstream');
  const kids = pages.map((lines) => {
    const words = lines.map((line, i) => `BT /F1 11 Tf 72 ${760 - i * 16} Td (${line.replace(/[\\()]/g, '\\$&')}) Tj ET`).join('\n');
    const content = lines.length ? words : 'q 460 0 0 640 72 90 cm /Im1 Do Q';
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> /XObject << /Im1 ${picture} 0 R >> >> /Contents ${stream} 0 R >>`);
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const at = objects.map((body, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return file(name, 'application/pdf', out);
};

export const textFile = (name: string, text: string, type = ''): File => file(name, type, text);
