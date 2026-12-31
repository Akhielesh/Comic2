// "[Lease.pdf, p. 12]" back to a place: only one that is really there.
import { describe, expect, it } from 'vitest';
import type { PassageSection } from '../library/passages';
import { asWritten, citedUnread, placesCited, wordsBehind, type Citable } from './cites';

const file = (name: string, sections: PassageSection[], numbered?: Citable['numbered']): Citable => ({ name, ...(numbered ? { numbered } : {}), sections: () => sections });
const lease = file('Lease, signed.pdf', [
  { label: 'Page 2', at: 'p:2', text: 'The rent is due on the first.' },
  { label: 'Page 12', at: 'p:12', text: 'Pets are welcome.\nEither side may end this lease with sixty days\nof written notice. It must be signed.' }
], { mark: 'p', count: 24 });
const deck = file('Plan.pptx', [{ label: 'Slide 3', at: 's:3', text: 'Three goals' }], { mark: 's', count: 9 });
const costs = file('Costs 2026.xlsx', [{ label: 'Fees, rows 1 to 40', at: 'x:Fees!A1:C40', text: 'What\tEuros\nEnding early\t450' }, { label: 'My notes, rows 1 to 9', at: 'x:My%20notes!A1:B9', text: 'x' }]);
const deed = file('deed_final.docx', [{ label: '12. Termination and renewal', at: 'b:h12', text: 'Sixty days.' }, { label: 'Fees', at: 'b:h13', text: '450' }]);
const code = file('fee.py', [{ label: 'Lines 1 to 120', at: 'l:1', text: 'a\nb\nc' }]);
const all = [lease, deck, costs, deed, code];
const at = (words: string, files: readonly Citable[] = all): string[] => placesCited(words, files).map((p) => `${p.file.name}|${p.at}|${p.said}`);

describe('a file whose words are not at hand', () => {
  const away = (name: string): Citable => ({ name, sections: () => null });
  it('is named by the brackets, each file once, and one at hand is left out', () => {
    const files = [away('Costs.xlsx'), away('Deed.docx'), lease];
    const named = (words: string) => citedUnread(words, files).map((f) => f.name);
    expect(named('Costs.xlsx, Fees, B2; Costs.xlsx, B3; deed, Fees')).toEqual(['Costs.xlsx', 'Deed.docx']);
    expect(named('Lease, signed.pdf, Fees')).toEqual([]);
    expect(named('a, b')).toEqual([]);
  });
});

describe('a cited place', () => {
  it('a page of a file whose name holds a comma', () => {
    expect(at('Lease, signed.pdf, p. 12')).toEqual(['Lease, signed.pdf|p:12|p. 12']);
    expect(placesCited('Lease, signed.pdf, p. 12', all)[0].sections).toHaveLength(1);
  });
  it('however it was put: the word, a span, a list, no ending, quotes', () => {
    expect(at('Lease, signed.pdf, Page 12')).toEqual(['Lease, signed.pdf|p:12|p. 12']);
    expect(at('Lease, signed.pdf, pp. 11–13')).toEqual(['Lease, signed.pdf|p:11|p. 11 to 13']);
    expect(at('lease, signed, pages 2 and 12')).toEqual(['Lease, signed.pdf|p:2|p. 2, 12']);
    expect(at('"Lease, signed.pdf", p. 2')).toEqual(['Lease, signed.pdf|p:2|p. 2']);
    expect(at('Plan.pptx, Slide 3')).toEqual(['Plan.pptx|s:3|slide 3']);
  });
  it('rows, a cell, a heading said shorter, a line', () => {
    expect(at('Costs 2026.xlsx, Fees, rows 1 to 40')).toEqual(['Costs 2026.xlsx|x:Fees!A1:C40|Fees, rows 1 to 40']);
    expect(at('Costs 2026.xlsx, My notes, B2')).toEqual(['Costs 2026.xlsx|x:My%20notes!B2|My notes, B2']);
    expect(at('deed_final.docx, Termination')).toEqual(['deed_final.docx|b:h12|12. Termination and renewal']);
    expect(at('fee.py, lines 2 to 3')).toEqual(['fee.py|l:2|lines 2 to 3']);
    expect(placesCited('fee.py, line 2', all)[0].sections[0].text).toBe('b');
  });
  it('a cell without its sheet, where only one can be meant', () => {
    const budget = file('budget.xlsx', [{ label: 'Sheet1, rows 1 to 40', at: 'x:Sheet1!A1:C40', text: 'a' }]);
    expect(at('budget.xlsx, B12', [budget])).toEqual(['budget.xlsx|x:Sheet1!B12|Sheet1, B12']);
    expect(at('budget.xlsx, B2:C5', [budget])).toEqual(['budget.xlsx|x:Sheet1!B2:C5|Sheet1, B2:C5']);
    expect(at('budget.xlsx, cells B2 to C5', [budget])).toEqual(['budget.xlsx|x:Sheet1!B2:C5|Sheet1, B2:C5']);
    expect(at('Costs 2026.xlsx, B30')).toEqual(['Costs 2026.xlsx|x:Fees!B30|Fees, B30']);
    expect(at('Costs 2026.xlsx, My notes, B2; B4')).toEqual(['Costs 2026.xlsx|x:My%20notes!B2|My notes, B2', 'Costs 2026.xlsx|x:My%20notes!B4|My notes, B4']);
    // Both sheets have a B2: which one is meant is not made up.
    expect(at('Costs 2026.xlsx, B2')).toEqual([]);
    expect(at('deed_final.docx, B2')).toEqual([]);
  });
  it('a sheet called Q1 is the sheet, and not the cell', () => {
    const year = file('year.xlsx', [{ label: 'Q1, rows 1 to 40', at: 'x:Q1!A1:Z40', text: 'a' }, { label: 'Q2, rows 1 to 40', at: 'x:Q2!A1:Z40', text: 'b' }]);
    expect(at('year.xlsx, Q1', [year])).toEqual(['year.xlsx|x:Q1!A1:Z40|Q1, rows 1 to 40']);
  });
  it('several in one pair of brackets', () => {
    expect(at('Lease, signed.pdf, p. 2; p. 12; Plan.pptx, slide 3')).toEqual(['Lease, signed.pdf|p:2|p. 2', 'Lease, signed.pdf|p:12|p. 12', 'Plan.pptx|s:3|slide 3']);
  });
  it('is nothing when the file or the place is not there', () => {
    for (const words of ['Lease, signed.pdf, p. 25', 'Lease, signed.pdf, p. 0', 'Other.pdf, p. 2', 'Plan.pptx, slide 3; slide 40', 'deed_final.docx, Insurance', 'fee.py, line 9', 'Costs 2026.xlsx, Taxes, B2', 'one, two', 'Lease, signed.pdf']) expect(at(words), words).toEqual([]);
    expect(at('Lease, signed.pdf, p. 2', [])).toEqual([]);
  });
  it('a page is known before its words are, a heading is not', () => {
    const away = { ...lease, sections: () => null };
    expect(at('Lease, signed.pdf, p. 12', [away])).toEqual(['Lease, signed.pdf|p:12|p. 12']);
    expect(at('deed_final.docx, Fees', [{ ...deed, sections: () => null }])).toEqual([]);
  });
  it('Report.pdf and Report.docx are told apart by what they have', () => {
    const pdf = file('Report.pdf', [], { mark: 'p', count: 3 });
    const doc = file('Report.docx', [{ label: 'Costs', at: 'b:1', text: 'x' }]);
    expect(at('Report, Costs', [pdf, doc])).toEqual(['Report.docx|b:1|Costs']);
    expect(at('Report, p. 3', [doc, pdf])).toEqual(['Report.pdf|p:3|p. 3']);
  });
});

describe('the words behind it', () => {
  it('the sentence the answer stands on, across the lines of the page', () => {
    const [place] = placesCited('Lease, signed.pdf, p. 12', all);
    const words = wordsBehind(place, 'You can end the lease with sixty days of written notice');
    expect(words?.quote).toContain('Either side may end this lease with sixty days of written notice.');
    expect(words?.show).toBe('Either side may end this lease with sixty days of written notice.');
  });
  it('shows the sentence that says it, not the one before it that is much like it', () => {
    const [place] = placesCited('Land.docx, Summary', [file('Land.docx', [{ label: 'Summary', at: 'b:2', text: 'Rivers cover 11 percent of the land. Deserts cover 33 percent of the land. Ice covers the rest.' }])]);
    expect(wordsBehind(place, 'Deserts cover 33 percent of the land')).toMatchObject({ quote: expect.stringContaining('Rivers cover'), show: 'Deserts cover 33 percent of the land.' });
  });
  it('opens the place where they stand, of several pages or of a heading that comes back', () => {
    const land = file('Land.docx', [
      { label: 'Summary (Rivers)', at: 'b:2', text: 'Rivers cover 11 percent of the land.' },
      { label: 'Summary (Deserts)', at: 'b:4', text: 'Deserts are dry.' },
      { label: 'Summary (Deserts), part 2', at: 'b:5', text: 'Deserts cover 33 percent of the land.' }
    ]);
    const [place] = placesCited('Land.docx, Summary', [land]);
    expect(place).toMatchObject({ at: 'b:2', said: 'Summary' });
    expect(wordsBehind(place, 'Deserts cover 33 percent of the land')).toMatchObject({ at: 'b:5', show: 'Deserts cover 33 percent of the land.' });
    const [one] = placesCited('Land.docx, Summary (Deserts)', [land]);
    expect(one).toMatchObject({ at: 'b:4', said: 'Summary (Deserts)' });
    expect(wordsBehind(one, 'Deserts cover 33 percent of the land')?.at).toBe('b:5');
    const [pages] = placesCited('Lease, signed.pdf, pp. 2-12', all);
    expect(wordsBehind(pages, 'Either side may end this lease with sixty days of written notice')?.at).toBe('p:12');
  });
  it('are shown as the file writes them, without the names of notes and the signs for crossed out', () => {
    expect(asWritten('Rent ~~1,200~~ 1,250 [note 3] for 45 m² [3].')).toBe('Rent 1,200 1,250 for 45 m² [3].');
  });
  it('shows the one point of a slide that says it, and does not run its points together', () => {
    const slide = { sections: [{ label: 'Slide 2', at: 's:2', text: 'Three things to decide\n\nRepair the north quay before winter\nThe fund covers 290,000 euros\nKeep the ferry at eight crossings a day' }] };
    expect(wordsBehind(slide, 'The meeting has to decide three things')).toEqual({ quote: 'Three things to decide', show: 'Three things to decide' });
    expect(wordsBehind(slide, 'The fund covers 290,000 euros of it')?.show).toBe('The fund covers 290,000 euros');
  });
  it('none when the page has none', () => {
    expect(wordsBehind({ sections: [] }, 'x')).toBeNull();
  });
});
