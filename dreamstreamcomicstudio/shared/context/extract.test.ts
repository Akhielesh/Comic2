import { describe, expect, it } from 'vitest';
import { extractSummary, mendSummary, particularsOf, readSummary, sentencesOf } from './extract';
import { cutMiddle } from './cut';
import { APP_FIRST, APP_MUST, APP_SECOND, TRIP_FIRST, TRIP_MUST, TRIP_SECOND } from './longChats';
import { MAX_SUMMARY_CHARS, SUMMARY_TARGET_CHARS } from './limits';

const chars = (messages: { text: string }[]) => messages.reduce((n, m) => n + m.text.length, 0);

describe('the extract keeps what a person would hate to repeat', () => {
  for (const [name, first, second, must] of [
    ['a trip', TRIP_FIRST, TRIP_SECOND, TRIP_MUST],
    ['an app', APP_FIRST, APP_SECOND, APP_MUST]
  ] as const) {
    it(`${name}: every fact, number, link and wish survives two rounds`, () => {
      const one = extractSummary(first);
      const two = extractSummary(second, one);
      expect(two.length).toBeLessThanOrEqual(SUMMARY_TARGET_CHARS);
      expect(two.length).toBeLessThan((chars([...first]) + chars([...second])) / 4);
      for (const fact of must) expect(two).toMatch(fact);
    });
  }

  it('marks an older figure the person changed later, in the same round and across rounds', () => {
    const two = extractSummary(APP_SECOND, extractSummary(APP_FIRST));
    expect(two).toMatch(/the limit is 4 metres\. \(may have changed since\)/);
    expect(two).toMatch(/3\.5 metres instead of 4 metres\.(?! \(may)/);
    const once = extractSummary([...TRIP_FIRST, ...TRIP_SECOND]);
    expect(once).toMatch(/1,850 euros for everything\. \(may have changed since\)/);
    expect(once).not.toMatch(/2,300 euros[^\n]*may have changed/);
  });

  it('does not call two different facts a change', () => {
    const text = extractSummary([
      { role: 'user', text: 'Our flight lands at 14:20.' },
      { role: 'user', text: 'The flight back leaves at 18:05.' }
    ]);
    expect(text).toContain('14:20');
    expect(text).toContain('18:05');
    expect(text).not.toContain('may have changed');
  });

  it('drops the filler, keeps a question by its first words and leaves an unanswered one open', () => {
    const text = extractSummary(TRIP_SECOND);
    expect(text).not.toContain('general remark');
    expect(readSummary(text).asked.join('\n')).toContain('three fado places');
    expect(readSummary(text).open.join('\n')).toContain('Shall I put one on the second evening?');
  });

  it('keeps the newest of the person’s words when there are far too many', () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ role: 'user' as const, text: `I want room ${i + 100} to be painted in shade ${i + 5000} before the party.` }));
    const text = extractSummary(many);
    expect(text.length).toBeLessThanOrEqual(SUMMARY_TARGET_CHARS);
    expect(text).toContain('room 499');
    expect(text).not.toContain('room 100 ');
  });

  it('a long message cut in the middle leaves no marker, no half sentence and no half figure', () => {
    const log = Array.from({ length: 400 }, (_, i) => `I need station ${i + 2000} to write ${i + 7000} readings a day.`).join(' ');
    const cut = cutMiddle(log, 9_000);
    const said = sentencesOf(cut);
    expect(said.length).toBeGreaterThan(100);
    for (const line of said) expect(line).toMatch(/^I need station 2\d{3} to write 7\d{3} readings a day\.$/);
    expect(extractSummary([{ role: 'user', text: cut }])).not.toMatch(/left out/);
  });

  it('works without English: figures, links and names carry a sentence', () => {
    const text = extractSummary([
      { role: 'user', text: 'Wir treffen Frau Keller am 12.05.2027 um 9:30 Uhr, siehe https://termin.example.de/keller. Danke dir sehr herzlich.' },
      { role: 'user', text: '預算是 45000 元，請用中文回答。' }
    ]);
    for (const kept of ['Frau Keller', '12.05.2027', '9:30', 'https://termin.example.de/keller', '45000']) expect(text).toContain(kept);
  });

  it('names code instead of copying it, reads tables by their headings, and survives odd input', () => {
    expect(sentencesOf('```ts\nconst a = 1;\nconst b = 2;\n```')).toEqual(['[Code: ts, 2 lines, starts with const a = 1;]']);
    expect(sentencesOf('| Area | Price |\n| --- | --- |\n| Alfama | 95 EUR |')).toEqual(['Alfama, Price 95 EUR']);
    expect(sentencesOf('```\nnever closed')).toEqual(['[Code: text, 1 lines]']);
    expect(extractSummary([])).toBe('');
    expect(extractSummary([{ role: 'user', text: 'ok' }])).toBe('');
    expect(extractSummary([{ role: 'user', text: 'x'.repeat(50_000) }]).length).toBeLessThan(400);
  });
});

describe('figures compare by value', () => {
  it('reads separators, dates and currencies', () => {
    expect(particularsOf('It is €1,250.00 on 03/11').figures).toEqual(['1250', '3', '11']);
    expect(particularsOf('Preis: 1.250,50').figures).toEqual(['1250.5']);
    expect(particularsOf('see https://a.example/2027/x').figures).toEqual([]);
  });
});

describe('a model’s summary is checked against what was said', () => {
  const good = `## What you want
- Plan a trip to Lisbon with your sister Marta, no getting up before 9.
- Marta is allergic to peanuts: every restaurant must respect that.

## Decided
- Stay in Alfama at https://stay.example.com/alfama-loft?ref=77 (host Rui Teles).

## Facts to keep
- Flying 2027-03-14, landing 14:20, flight XQ 481. Budget 1850 euros for everything.`;

  it('keeps a good summary as it was written and adds only what it left out', () => {
    const text = mendSummary(good, TRIP_FIRST);
    expect(text).toContain('Flying 2027-03-14, landing 14:20, flight XQ 481.');
    expect(text).not.toContain('We fly on 14 March 2027');
    expect(text).toContain('trips@example.org');
    expect(text).toContain('Alfama Loft');
  });

  it('takes out a line with a figure or a link nobody said', () => {
    const text = mendSummary(`${good}\n- The hotel costs 640 euros a night.\n- Book at https://fake.example.com/now`, TRIP_FIRST);
    expect(text).not.toContain('640');
    expect(text).not.toContain('fake.example.com');
  });

  it('two rounds of a careless model still keep every fact', () => {
    const one = mendSummary('## What you want\n- A trip to Lisbon.', TRIP_FIRST);
    const two = mendSummary('## What you want\n- A trip to Lisbon and Sintra.', TRIP_SECOND, one);
    for (const fact of TRIP_MUST) expect(two).toMatch(fact);
    expect(two.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS);
  });

  it('respects what the person removed by hand: only new turns and the summary itself count', () => {
    const edited = extractSummary(TRIP_FIRST).split('\n').filter((line) => !/trips@example\.org/.test(line)).join('\n');
    expect(mendSummary('', TRIP_SECOND, edited)).not.toContain('trips@example.org');
  });

  it('an empty reply becomes the extract', () => {
    const text = mendSummary('', TRIP_FIRST);
    for (const fact of [/Rui Teles/, /XQ 481/, /peanuts/]) expect(text).toMatch(fact);
  });
});

describe('cutMiddle', () => {
  it('keeps the start and the end and says how much is missing', () => {
    const text = `START${'x'.repeat(10_000)}END`;
    const cut = cutMiddle(text, 1_000);
    expect(cut.length).toBeLessThanOrEqual(1_000);
    expect(cut.startsWith('START')).toBe(true);
    expect(cut.endsWith('END')).toBe(true);
    expect(cut).toMatch(/9,\d{3} characters left out/);
    expect(cutMiddle('short', 100)).toBe('short');
  });
});
