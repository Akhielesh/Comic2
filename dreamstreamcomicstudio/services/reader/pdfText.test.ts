// @vitest-environment node
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { assetFromDisk as asset, makePdf, paragraph, type MadeLine, type MadePage } from '../../tests/pdfMade';
import { openPdf } from './pdfEngine';
import { outlineOf, pageName, pdfToText, wordsOfPdf } from './pdfText';

const WORDS = ['harbour', 'evening', 'copper', 'letter', 'market', 'silver', 'garden', 'signal', 'winter', 'bridge', 'music', 'engine'];
/** Lines of words that differ from page to page. */
const text = (page: number, count: number): string[] => Array.from({ length: count }, (_, i) => Array.from({ length: 8 }, (_, k) => WORDS[(page * 7 + i * 5 + k * k) % WORDS.length]).join(' '));
const book = (count: number): MadePage[] =>
  Array.from({ length: count }, (_, i) => ({
    lines: [[72, 40, 9, 'The Quiet Harbour'], ...(i % 3 === 0 ? ([[72, 100, 20, `Part ${i / 3 + 1}: ${WORDS[i % 12]}`, 1]] as MadeLine[]) : []), ...paragraph(72, 150, text(i, 24)), [300, 760, 9, String(i + 1)]]
  }));
const read = (blob: Blob, how: Parameters<typeof pdfToText>[1] = {}) => pdfToText(blob, { asset, ...how });
const trouble = (promise: Promise<unknown>): Promise<string> => promise.then(() => 'opened', (e: { trouble?: string; code?: unknown; name?: string }) => e.trouble ?? (typeof e.code === 'string' ? e.code : e.name) ?? 'other');

describe('the words of a PDF', () => {
  it('come a page at a time, without the running head and the page number, with what the file says of itself', async () => {
    const said = await read(makePdf({ pages: book(9), info: '/Title(The Quiet Harbour)/Author(Ada Example)', lang: 'en-GB' }));
    expect(said).toMatchObject({ title: 'The Quiet Harbour', author: 'Ada Example', language: 'en-GB' });
    expect(said.sections).toHaveLength(9);
    expect(said.sections[4].text).toContain(text(4, 1)[0]);
    for (const { text: words } of said.sections) expect(words).not.toMatch(/The Quiet Harbour|\n\d+$/);
  });

  it('hold what was filled into a form and typed onto the page, where it stands, and the comments after it', async () => {
    const field = (down: number, more: string): string => `<</Type/Annot/Subtype/Widget/Rect[200 ${792 - down - 4} 400 ${792 - down + 14}]/F 4/DA(/Helv 11 Tf 0 g)${more}>>`;
    const said = await read(
      makePdf({
        pages: [
          {
            lines: [[72, 60, 14, 'Application for a parking permit'], [72, 120, 11, 'Full name:'], [72, 160, 11, 'Yearly income:'], [72, 200, 11, 'Owns a car'], [72, 240, 11, 'Owns a boat'], [72, 280, 11, 'Secret:']],
            annots: [
              field(120, '/FT/Tx/T(name)/V(Ada Example)'),
              field(160, '/FT/Tx/T(income)/V(48,250.00)'),
              field(200, '/FT/Btn/T(car)/V/Yes/AS/Yes/AP<</N<</Yes null/Off null>>>>'),
              field(240, '/FT/Btn/T(boat)/V/Off/AS/Off/AP<</N<</Yes null/Off null>>>>'),
              field(280, '/FT/Tx/Ff 8192/T(pin)/V(4711)'),
              '<</Type/Annot/Subtype/FreeText/Rect[72 400 300 420]/DA(/Helv 11 Tf 0 g)/Contents(Paid on 3 March)>>',
              '<</Type/Annot/Subtype/Text/Rect[500 600 520 620]/T(Ben)/Contents(Is this figure right?)>>'
            ]
          }
        ]
      })
    );
    const [{ text: words }] = said.sections;
    expect(words).toMatch(/Full name:[ |]+Ada Example\n/);
    expect(words).toMatch(/Yearly income:[ |]+48,250\.00\n/);
    expect(words).toMatch(/Owns a car[ |]+\[x\]/);
    expect(words).toMatch(/Owns a boat[ |]+\[ \]/);
    expect(words).toContain('Paid on 3 March');
    expect(words).toMatch(/\n\n\[Comment by Ben: Is this figure right\?\]$/);
    expect(words).not.toContain('4711');
  });

  it('say that a scan is one, also when somebody filled it in', async () => {
    const said = await read(makePdf({ pages: [{ draw: '0 0 1 rg 100 100 300 300 re f', annots: ['<</Type/Annot/Subtype/FreeText/Rect[72 400 300 420]/DA(/Helv 11 Tf 0 g)/Contents(Seen by Ada)>>'] }] }));
    expect(said).toMatchObject({ wordless: 1, wordlessPages: [1] });
    expect(said.sections[0].text).toBe('Seen by Ada');
  });

  it('take only the pages that were asked for, and tell how far they are', async () => {
    const seen: number[] = [];
    const said = await read(makePdf({ pages: book(9) }), { range: { from: 3, to: 4 }, progress: (p) => seen.push(p) });
    expect(said.sections.map((s) => s.text.includes(text(3, 1)[0]) || s.text.includes(text(4, 1)[0]))).toEqual([true, true]);
    expect(seen.at(-1)).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });

  it('name pages as they are printed when that differs', async () => {
    const said = await read(makePdf({ pages: book(5), labels: '0<</S/r>>2<</S/D>>' }));
    const names = said.sections.map((s) => s.label);
    expect(names[1]).toContain('ii');
    expect(names[1]).toMatch(/2/);
    expect(pageName(3, null)).toBe('Page 3');
    expect(pageName(3, ['i', 'ii', '3'])).toBe('Page 3');
  });

  it('say how many pages have none', async () => {
    const said = await read(makePdf({ pages: [...book(2), { draw: '0 0 1 rg 100 100 300 300 re f' }] }));
    expect(said.sections).toHaveLength(2);
    expect(said.wordless).toBe(1);
  });

  it('say which page could not be read', async () => {
    const open = await openPdf(makePdf({ pages: book(5) }), { asset });
    const page = open.pdf.getPage.bind(open.pdf);
    open.pdf.getPage = (n: number) => (n === 3 ? Promise.reject(new Error('damaged')) : page(n));
    const said = await wordsOfPdf(open);
    expect(said.sections.map((s) => s.at)).toEqual(['p:1', 'p:2', 'p:4', 'p:5']);
    expect(said).toMatchObject({ total: 5, wordless: 1, wordlessPages: [3] });
    await open.close();
  });

  it('stop when told, also while the file is still opening', async () => {
    const atOnce = new AbortController();
    // Long enough that it cannot be read to its end before the timer comes.
    const opening = read(makePdf({ pages: book(60) }), { signal: atOnce.signal });
    setTimeout(() => atOnce.abort());
    expect(await trouble(opening)).toBe('AbortError');
    const stop = new AbortController();
    const going = read(makePdf({ pages: book(60) }), { signal: stop.signal, progress: (p) => p > 0.1 && stop.abort() });
    expect(await trouble(going)).toBe('AbortError');
  });
});

describe('the contents of a PDF', () => {
  it('are the file\'s own list when it has one', async () => {
    const open = await openPdf(makePdf({ pages: book(4), outline: [{ title: 'Beginning', page: 1 }, { title: 'Middle', page: 3, down: 396 }] }), { asset });
    expect(await outlineOf(open.pdf)).toEqual([{ title: 'Beginning', depth: 0, page: 1 }, { title: 'Middle', depth: 0, page: 3, down: 0.5 }]);
    await open.close();
  });
  it('are its headings, by their size, when it has none', async () => {
    const said = await read(makePdf({ pages: book(9) }));
    expect(said.outline?.map((o) => o.title)).toEqual(['Part 1: harbour', 'Part 2: letter', 'Part 3: garden']);
  });
});

describe('a PDF that does not open', () => {
  it('says why', async () => {
    const good = await makePdf({ pages: book(1) }).text();
    expect(await trouble(read(new Blob([])))).toBe('empty');
    expect(await trouble(read(new Blob(['nothing of the kind'])))).toBe('damaged');
    expect(await trouble(read(new Blob([good.slice(0, 200)])))).toBe('damaged');
  });
  it('is mended when only its table is wrong', async () => {
    const good = await makePdf({ pages: book(2) }).text();
    const said = await read(new Blob([good.replace(/startxref\n\d+/, 'startxref\n7')]));
    expect(said.sections).toHaveLength(2);
  });
  it('asks for the password, says when it is the wrong one, and opens with the right one', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    page.drawText('A letter for the harbour master.', { x: 40, y: 300, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
    doc.encrypt({ userPassword: 'harbour', ownerPassword: 'other' });
    const file = new Blob([new Uint8Array(await doc.save())]);
    expect(await trouble(read(file))).toBe('password');
    expect(await trouble(read(file, { password: 'river' }))).toBe('password');
    expect(await trouble(openPdf(file, { asset, password: 'river' }))).toBe('wrong-password');
    expect((await read(file, { password: 'harbour' })).sections[0].text).toBe('A letter for the harbour master.');
  });
});
