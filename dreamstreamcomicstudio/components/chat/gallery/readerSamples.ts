// Files of several kinds for the gallery's look at the reader, each made here in code when it is opened: nothing comes
// from another site, and nothing in them is anybody's.
import { createZipBlob } from '../../../services/zip';
import { deckDraftDemo } from './deckSample';

const TITLE = 'A small guide to the tides';
const CHAPTERS: readonly { name: string; words: readonly string[] }[] = [
  {
    name: 'Why the sea goes in and out',
    words: [
      'The moon pulls on the sea. The water on the side that faces the moon is pulled a little more than the Earth beneath it, and the water on the far side a little less, so the sea stands higher on both sides at once.',
      'The Earth turns under those two high places. Most coasts meet each of them once in a day of 24 hours and 50 minutes, which is why most coasts have two high waters a day, and why each comes about 50 minutes later than the day before.'
    ]
  },
  {
    name: 'Spring tides and neap tides',
    words: [
      'The sun pulls too, with a little less than half the strength of the moon. At new moon and at full moon the two pull along one line. High water is then higher and low water lower: a spring tide, which has nothing to do with the season.',
      'A week later they pull at a right angle and work against each other. The difference between high and low water is then at its smallest: a neap tide.'
    ]
  },
  {
    name: 'Reading a tide table',
    words: [
      'A tide table gives the times of high and low water at one harbour, and the height of the water above a fixed mark. Check three things before you use one: that it is for your harbour, that the clock is the one you live by, and that the date is today.',
      'Between two times the water does not move evenly. In six hours it goes up by one, two, three, three, two and one twelfths of the whole. Half of the change comes in the middle two hours.'
    ]
  }
];

// ── PDF ──────────────────────────────────────────────────────────────────────

const lines = (words: string, most: number): string[] => {
  const out = [''];
  for (const w of words.split(' ')) {
    if (`${out[out.length - 1]} ${w}`.trim().length > most) out.push(w);
    else out[out.length - 1] = `${out[out.length - 1]} ${w}`.trim();
  }
  return out;
};
const inPdf = (s: string): string => s.replace(/[\\()]/g, '\\$&');

/** Three pages with real words and contents, written by hand in the oldest way a PDF can be. */
export const samplePdf = (): Blob => {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  const catalog = add('');
  const pages = add('');
  const body = add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const outline = add('');
  const kids: number[] = [];
  const entries: number[] = [];
  CHAPTERS.forEach((chapter, i) => {
    const draw: string[] = ['0.13 g', `BT /F2 10 Tf 72 770 Td (${inPdf(TITLE)}) Tj ET`, `BT /F2 22 Tf 72 716 Td (${inPdf(chapter.name)}) Tj ET`];
    let y = 684;
    for (const paragraph of chapter.words) {
      for (const line of lines(paragraph, 82)) {
        draw.push(`BT /F1 13 Tf 72 ${y} Td (${inPdf(line)}) Tj ET`);
        y -= 19;
      }
      y -= 11;
    }
    // The height of the water over a day and a bit, drawn as a line.
    const range = [46, 74, 58][i];
    draw.push('0.6 G 0.8 w 72 180 m 523 180 l S', '0.13 G 1.6 w');
    for (let x = 0; x <= 450; x += 3) draw.push(`${72 + x} ${(180 + range * Math.sin((x / 450) * Math.PI * 4)).toFixed(1)} ${x ? 'l' : 'm'}`);
    draw.push('S', '0.35 g', 'BT /F1 11 Tf 72 90 Td (The height of the water over 25 hours, from one high water to the next but one.) Tj ET', `BT /F1 11 Tf 517 40 Td (${i + 1}) Tj ET`);
    const stream = draw.join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${body} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R >>`));
  });
  CHAPTERS.forEach((chapter, i) => entries.push(add(`<< /Title (${inPdf(chapter.name)}) /Parent ${outline} 0 R /Dest [${kids[i]} 0 R /XYZ 72 760 null]`)));
  entries.forEach((id, i) => {
    objects[id - 1] += `${i ? ` /Prev ${entries[i - 1]} 0 R` : ''}${i < entries.length - 1 ? ` /Next ${entries[i + 1]} 0 R` : ''} >>`;
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R /Outlines ${outline} 0 R /Lang (en) >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  objects[outline - 1] = `<< /Type /Outlines /First ${entries[0]} 0 R /Last ${entries[entries.length - 1]} 0 R /Count ${entries.length} >>`;
  let file = '%PDF-1.4\n';
  const at = objects.map((o, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info << /Title (${inPdf(TITLE)}) >> >>\nstartxref\n${table}\n%%EOF`;
  return new Blob([file], { type: 'application/pdf' });
};

// ── Books, sheets, Word, slides ──────────────────────────────────────────────

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';

export const sampleBook = (): Blob => {
  const page = (name: string, inner: string): string => `${HEAD}<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>${xml(name)}</title></head><body>${inner}</body></html>`;
  const chapters = CHAPTERS.map((c, i) => ({ file: `chapter-${i + 1}.xhtml`, ...c }));
  return createZipBlob([
    { name: 'mimetype', content: 'application/epub+zip' },
    { name: 'META-INF/container.xml', content: `${HEAD}<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>` },
    {
      name: 'OEBPS/book.opf',
      content: `${HEAD}<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">sample-tides</dc:identifier><dc:title>${TITLE}</dc:title><dc:creator>DreamStream sample library</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((c, i) => `<item id="c${i}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`
    },
    { name: 'OEBPS/nav.xhtml', content: page('Contents', `<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol>${chapters.map((c) => `<li><a href="${c.file}">${xml(c.name)}</a></li>`).join('')}</ol></nav>`) },
    ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, content: page(c.name, `<h1>${xml(c.name)}</h1>${c.words.map((w) => `<p>${xml(w)}</p>`).join('')}`) }))
  ]);
};

const HARBOURS = ['North quay', 'Old harbour', 'Lighthouse', 'River mouth'];
/** High waters of two weeks at four made-up harbours, with a formula on every row. */
const waters = (): { day: string; where: string; high: number; low: number }[] =>
  Array.from({ length: 56 }, (_, i) => {
    const day = Math.floor(i / 4);
    const range = 2.6 + 1.1 * Math.cos((day / 14.77) * 2 * Math.PI) + (i % 4) * 0.35;
    return { day: `2027-03-${String(day + 1).padStart(2, '0')}`, where: HARBOURS[i % 4], high: Math.round((3.2 + range / 2) * 100) / 100, low: Math.round((3.2 - range / 2) * 100) / 100 };
  });

export const sampleSheet = (): Blob => {
  const text = (at: string, s: string, style = 0): string => `<c r="${at}" t="inlineStr" s="${style}"><is><t>${xml(s)}</t></is></c>`;
  const rows = waters();
  const last = rows.length + 1;
  const sheet = `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="13" customWidth="1"/><col min="2" max="2" width="18" customWidth="1"/><col min="3" max="5" width="14" customWidth="1"/></cols><sheetData><row r="1">${['Day', 'Harbour', 'High water, m', 'Low water, m', 'Difference, m'].map((h, i) => text(`${'ABCDE'[i]}1`, h, 1)).join('')}</row>${rows.map((w, i) => `<row r="${i + 2}">${text(`A${i + 2}`, w.day)}${text(`B${i + 2}`, w.where)}<c r="C${i + 2}" s="2"><v>${w.high}</v></c><c r="D${i + 2}" s="2"><v>${w.low}</v></c><c r="E${i + 2}" s="2"><f>C${i + 2}-D${i + 2}</f><v>${(w.high - w.low).toFixed(2)}</v></c></row>`).join('')}</sheetData><autoFilter ref="A1:E${last}"/></worksheet>`;
  return createZipBlob([
    { name: '[Content_Types].xml', content: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', content: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', content: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="March" sheetId="1" r:id="r1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', content: `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>` },
    { name: 'xl/worksheets/sheet1.xml', content: sheet }
  ]);
};

const csv = (): string => ['Day,Harbour,High water (m),Low water (m)', ...waters().map((w) => [w.day, w.where, w.high, w.low].join(','))].join('\n');

const MARKDOWN = `# ${TITLE}

${CHAPTERS.map((c) => `## ${c.name}\n\n${c.words.join('\n\n')}`).join('\n\n')}

> [!TIP]
> Look at the table the evening before. The time of low water decides when you can walk out.

## What to take

- [x] The tide table for *this* harbour
- [ ] A watch
- [ ] Boots, and dry socks

| Tide | When | Difference |
| --- | --- | ---: |
| Spring | New moon and full moon | 5.2 m |
| Neap | A week after each | 2.4 m |

\`\`\`ts
const minutesLater = 50; // each day
\`\`\`

The rule of twelfths is only a rule of thumb.[^1]

[^1]: In narrow bays the water keeps its own time.
`;

const CODE = `// The height of the water between two times in a tide table.
export interface Water {
  /** Minutes since midnight. */
  at: number;
  metres: number;
}

/** The rule of twelfths, as the smooth curve it stands for. */
export const heightAt = (from: Water, to: Water, now: number): number => {
  const part = Math.min(1, Math.max(0, (now - from.at) / (to.at - from.at)));
  return from.metres + (to.metres - from.metres) * (1 - Math.cos(Math.PI * part)) / 2;
};

/** When the way to the island is dry, to the nearest minute. */
export const dryFrom = (high: Water, low: Water, path: number): number | null => {
  for (let now = high.at; now <= low.at; now += 1) {
    if (heightAt(high, low, now) <= path) return now;
  }
  return null; // It stays under water today.
};
`;

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" font-family="Georgia, serif"><rect width="960" height="600" fill="#e9e4d8"/><circle cx="720" cy="140" r="62" fill="#fbf8f0" stroke="#40566b" stroke-width="3"/><path d="M0 420 C120 360 240 360 360 420 S600 480 720 420 900 380 960 400 V600 H0Z" fill="#7fa3b5"/><path d="M0 470 C140 420 260 430 400 470 S660 520 800 470 920 450 960 456 V600 H0Z" fill="#40566b"/><path d="M190 372 V214 L160 214 L200 160 L240 214 L210 214 V366Z" fill="#fbf8f0" stroke="#40566b" stroke-width="3"/><g stroke="#40566b" stroke-width="2" stroke-dasharray="6 7" fill="none"><path d="M720 202 V404"/></g><g fill="#26323d" font-size="26"><text x="640" y="60">The moon</text><text x="744" y="320">pulls</text><text x="250" y="200">North quay</text></g></svg>`;

/** Twelve seconds of two bells, for the player. */
const sampleSound = (): Uint8Array<ArrayBuffer> => {
  const rate = 11_025;
  const count = rate * 12;
  const out = new DataView(new ArrayBuffer(44 + count * 2));
  const word = (at: number, s: string): void => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  out.setUint32(4, 36 + count * 2, true);
  word(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  word(36, 'data');
  out.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i += 1) {
    const t = i / rate;
    const since = t % 3;
    const pitch = Math.floor(t / 3) % 2 ? 293.7 : 392;
    const bell = [1, 2.76, 5.4].reduce((sum, part, n) => sum + Math.sin(2 * Math.PI * pitch * part * since) * Math.exp(-since * (1.4 + n)) / (n + 1), 0);
    out.setInt16(44 + i * 2, Math.round(bell * 11_000 * Math.min(1, since * 200)), true);
  }
  return new Uint8Array(out.buffer);
};
const CAPTIONS = 'WEBVTT\n\n00:00.000 --> 00:03.000\nThe bell at the north quay.\n\n00:03.000 --> 00:06.000\nThe bell at the lighthouse answers.\n\n00:06.000 --> 00:12.000\nBoth ring until the water is high.\n';

const text = (words: string, type: string) => async (): Promise<Blob> => new Blob([words], { type });

export interface ReaderSample {
  name: string;
  /** What to look at in it. */
  line: string;
  make(): Promise<Blob>;
}

export const READER_SAMPLES: readonly ReaderSample[] = [
  { name: 'Tides.pdf', line: 'Pages, contents and a night look', make: async () => samplePdf() },
  { name: 'Tides.epub', line: 'A book, with its place kept', make: async () => sampleBook() },
  { name: 'Tides.docx', line: 'A Word document set for reading', make: async () => (await import('../../../services/platformExport')).exportMarkdownDocx(MARKDOWN, { fileName: 'Tides' }).then((f) => f.blob) },
  { name: 'High water.xlsx', line: 'Sort, filter and see the formulas', make: async () => sampleSheet() },
  {
    name: 'The sea floor.pptx',
    line: 'Slides with charts, tables and notes',
    make: async () => {
      const { deckFileAgain } = await import('../artifacts/deck/deckAgain');
      const blob = await deckFileAgain(deckDraftDemo);
      if (!blob) throw new Error('no slides');
      return blob;
    }
  },
  { name: 'Tide notes.md', line: 'Notes with a table and boxes to tick', make: text(MARKDOWN, 'text/markdown') },
  { name: 'water.ts', line: 'Code in colour, line by line', make: text(CODE, 'text/plain') },
  { name: 'Harbour.svg', line: 'Zoom, turn and ask about a part', make: text(SVG, 'image/svg+xml') },
  { name: 'Bells.wav', line: 'Speed, skips and the place kept', make: async () => new Blob([sampleSound()], { type: 'audio/wav' }) },
  {
    name: 'Field trip.zip',
    line: 'Look inside, and open a file from it',
    make: async () => createZipBlob([
      { name: 'read me first.txt', content: 'Everything for the walk to the island.\n\nLow water is at 13:40. Leave the quay at 12:10.\n' },
      { name: 'data/high-water.csv', content: csv() },
      { name: 'data/harbours.json', content: JSON.stringify({ month: '2027-03', harbours: HARBOURS.map((name, i) => ({ name, metres: 3.2 + i / 4, lit: i !== 1 })) }, null, 2) },
      { name: 'sound/bells.wav', content: sampleSound() },
      { name: 'sound/bells.vtt', content: CAPTIONS },
      { name: 'maps/harbour.svg', content: SVG },
      { name: 'code/water.ts', content: CODE }
    ])
  }
];
