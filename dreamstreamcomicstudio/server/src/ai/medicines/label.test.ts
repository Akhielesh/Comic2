// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { partOf } from '../../../../shared/medicines/parts.js';
import { isQuoteOf } from '../../../../shared/medicines/sentences.js';
import { CORVANTA, NIGHT, UNMATCHED, ZOLPRIN, ZOLPRIN_ID, ZOLPRIN_RX } from './__fixtures__/labels.js';
import { guideParts, plainText, readLabel, strengthIn, tableRows, type ReadLabel } from './label.js';

const ROOM = { people: 4_000, professionals: 3_000 };
const read = (raw: unknown): ReadLabel => readLabel(raw, ROOM)!;
const lines = (r: ReadLabel, id: Parameters<typeof partOf>[1]) => partOf(r.label, id)?.texts.map((t) => [t.from, ...t.lines]) ?? [];

describe('a label sold over the counter', () => {
  const r = read(ZOLPRIN);
  it('knows what it is', () => {
    expect(r.label).toMatchObject({ id: ZOLPRIN_ID, version: '7', kind: 'otc', brand: 'Zolprin', ingredients: ['zolprofen'], strength: 'Zolprofen 200 mg', maker: 'Orchard Consumer Health', groups: ['Nonsteroidal Anti-inflammatory Drug'], date: '2026-03-04' });
    expect(r.label.url).toBe(`https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${ZOLPRIN_ID}`);
  });
  it('puts each part under its own question, in the label\u2019s words', () => {
    expect(lines(r, 'avoid')).toEqual([['Do not use', 'if you have ever had an allergic reaction to any other pain reliever/fever reducer']]);
    expect(lines(r, 'mixing')).toEqual([['Ask a doctor or pharmacist before use', 'if you are', '\u2022 under a doctor\u2019s care for any serious condition', '\u2022 taking a blood thinning (anticoagulant) or steroid drug', '\u2022 taking any other drug']]);
    expect(lines(r, 'side_effects')[0][0]).toBe('Stop use and ask a doctor');
    expect(lines(r, 'pregnancy')).toEqual([['If pregnant or breast-feeding', 'If pregnant or breast-feeding, ask a health professional before use.']]);
    expect(lines(r, 'overdose')[0][1]).toContain('Poison Control Center');
    expect(lines(r, 'storing')[0]).toContain('\u2022 store between 20-25\u00b0C (68-77\u00b0F)');
    expect(partOf(r.label, 'boxed')).toBeUndefined();
    expect(r.label.parts.flatMap((p) => p.texts).every((t) => t.reader === 'people')).toBe(true);
  });
  it('says a repeated part once', () => {
    const warnings = lines(r, 'warnings').flat().join(' ');
    expect(warnings).toContain('Stomach bleeding warning');
    expect(warnings).not.toContain('any other pain reliever/fever reducer');
  });
  it('has the label\u2019s own limit, and its table', () => {
    expect(r.label.limits).toEqual({ from: 'Directions', rows: [
      { who: 'adults and children 12 years and over', text: expect.stringContaining('do not take more than 6 caplets in 24 hours, unless directed by a doctor') },
      { who: 'children under 12 years', text: 'ask a doctor' }
    ] });
    expect([r.label.form, r.amounts.map((a) => a.said), r.form.ways]).toEqual(['caplets', ['200 mg'], ['mouth']]);
    expect(partOf(r.label, 'how')?.texts[0].rows).toEqual([['Adults and children 12 years and over', '1 caplet every 4 to 6 hours'], ['Children under 12 years', 'Ask a doctor']]);
  });
});

describe('a prescription label', () => {
  const r = read(ZOLPRIN_RX);
  it('always has its boxed warning, whole', () => {
    expect(lines(r, 'boxed')).toEqual([['Boxed warning', 'WARNING: RISK OF SERIOUS CARDIOVASCULAR AND GASTROINTESTINAL EVENTS NSAIDs cause an increased risk of serious cardiovascular thrombotic events, which can be fatal.']]);
  });
  it('puts what was written for patients before what was written for doctors', () => {
    const avoid = partOf(r.label, 'avoid')!.texts;
    expect(avoid.map((t) => t.reader)).toEqual(['people', 'professionals']);
    expect(avoid[0]).toMatchObject({ from: 'Medication Guide: Who should not take zolprofen?', lines: ['Do not take zolprofen:', expect.stringContaining('asthma attack with aspirin')] });
    expect(partOf(r.label, 'how')?.texts[0].from).toBe('Medication Guide: How should I take zolprofen?');
    expect(r.label.version).toBe('12');
  });
  it('keeps every word around a sign that looks like a tag', () => {
    expect(lines(r, 'avoid')[1].join(' ')).toContain('CrCl <30 mL/min and weight >60 kg were not studied');
  });
  it('reads where to keep it out of how it is supplied', () => expect(lines(r, 'storing')).toEqual([['How supplied', 'Store at 20\u00b0 to 25\u00b0C.']]));
  it('finds the daily limit', () => expect(r.label.limits?.rows).toEqual([{ text: 'Do not exceed 3200 mg total daily dose.' }]));
  it('leaves out what is not about this medicine', () => expect(JSON.stringify(r.label)).not.toMatch(/What is a stroke|sometimes prescribed for other/));
});

it('copies: every line of every part stands in the record it came from', () => {
  for (const raw of [ZOLPRIN, ZOLPRIN_RX, CORVANTA, NIGHT, UNMATCHED] as Record<string, unknown>[]) {
    const source = Object.values(raw).flat().filter((v): v is string => typeof v === 'string').map(plainText).join(' \n ');
    for (const part of read(raw).label.parts) for (const t of part.texts) for (const line of t.lines) expect(isQuoteOf(source, line.replace(/^\u2022 /, '')), line).toBe(true);
  }
});

describe('labels that are not as they should be', () => {
  it('without the FDA\u2019s own fields are read by their headings', () => {
    expect(read(UNMATCHED).label).toMatchObject({ kind: 'otc', ingredients: ['mirelline'], strength: 'Mirelline 10 mg', groups: [], date: '2019-01-10' });
    expect(read(UNMATCHED).label.brand).toBeUndefined();
  });
  it('without a number, an ingredient or any words are not shown', () => {
    expect([readLabel(null, ROOM), readLabel('x', ROOM), readLabel({ ...ZOLPRIN, set_id: 'nope', openfda: { ...ZOLPRIN.openfda, spl_set_id: undefined } }, ROOM), readLabel({ set_id: ZOLPRIN_ID, openfda: { generic_name: ['ZOLPROFEN'] } }, ROOM), readLabel({ set_id: ZOLPRIN_ID, warnings: ['Warnings and more'] }, ROOM)]).toEqual([null, null, null, null, null]);
  });
  it('take a wrong type for a missing field', () => {
    const odd = readLabel({ ...ZOLPRIN, warnings: 12, do_not_use: { a: 1 }, effective_time: 'yesterday', dosage_and_administration_table: '<table>' }, ROOM)!;
    expect(odd.label.date).toBeUndefined();
    expect(partOf(odd.label, 'avoid')).toBeUndefined();
    expect(partOf(odd.label, 'how')?.texts[0].rows).toBeUndefined();
  });
  it('are cut at a sentence and say so', () => {
    const long = `Warnings ${Array.from({ length: 80 }, (_, i) => `Sentence number ${i} of a long warning.`).join(' ')}`;
    const t = partOf(readLabel({ ...ZOLPRIN, warnings: [long] }, { people: 500, professionals: 200 })!.label, 'warnings')!.texts[0];
    expect(t.cut).toBe(true);
    expect(t.lines.join(' ').length).toBeLessThan(700);
    expect(t.lines[t.lines.length - 1]).toMatch(/\.$/);
  });
});

describe('small readers', () => {
  it('strengths', () => {
    expect(strengthIn(NIGHT.active_ingredient[0])).toEqual([{ name: 'Zolprofen', amount: '200 mg' }, { name: 'Doxamine citrate', amount: '38 mg' }]);
    expect(strengthIn('Active ingredient (in each 15 mL) Zolprofen 160 mg')).toEqual([{ name: 'Zolprofen', amount: '160 mg' }]);
    expect(strengthIn('no numbers')).toEqual([]);
  });
  it('tables, only those that can be read on a phone', () => {
    expect(tableRows('<table><tr><td>a</td></tr></table>')).toBeUndefined();
    expect(tableRows(`<table>${'<tr><td>a</td><td>b</td></tr>'.repeat(40)}</table>`)).toBeUndefined();
    expect(tableRows(undefined)).toBeUndefined();
  });
  it('a guide that says it without asking', () => {
    const parts = guideParts('Do not take Zolprin if you are allergic to it or anything in it. Before you take Zolprin, tell your doctor about all the medicines you take. How should I store Zolprin? Keep it at room temperature, away from children.', 'Medication Guide');
    expect(parts.map((p) => [p.part, p.from])).toEqual([['avoid', 'Medication Guide: Do not take it if'], ['warnings', 'Medication Guide: Before taking it'], ['storing', 'Medication Guide: How should I store Zolprin?']]);
    expect(guideParts('nothing here', 'x')).toEqual([]);
    expect(guideParts('What is Zolprin? Zolprin is a medicine that is used for pain. What is pain? Pain is something else and not this medicine.', 'x', [/zolprin/i]).map((p) => p.text)).toEqual(['Zolprin is a medicine that is used for pain.']);
  });
  it('text with codes and tags', () => expect(plainText('<paragraph>Do&nbsp;not &lt;b&gt;use&lt;/b&gt; if x &lt; 5\u202e</paragraph>')).toBe('Do not use if x < 5'));
});
