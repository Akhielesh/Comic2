// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankData } from '../data/shapes';
import type { LedgerData, StudyData, TripData } from '../data/types';
import { detect, readAs } from './read';
import { dateOrder, parseBankDate } from './bank';
import type { ReadContext } from './types';
import { parseRecipe } from './recipe';

let n = 0;
const ctx = (o: Partial<ReadContext> = {}): ReadContext => ({ today: '2026-12-28', newId: (p) => `${p}${++n}`, currency: 'USD', ...o });
const bank = (text: string, o: Partial<ReadContext> = {}) => {
  const r = readAs('ledger', text, ctx(o));
  if (!r) throw new Error('not read');
  const { data } = r.apply(blankData('ledger'));
  return { r, tx: (data as LedgerData).tx, data: data as LedgerData };
};
const trip = (text: string, o: Partial<ReadContext> = {}) => (readAs('trip', text, ctx(o))!.apply(blankData('trip')).data as TripData);

afterEach(() => vi.restoreAllMocks());

const CHASE = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,12/27/2026,"SQ *BLUE BOTTLE COFFEE OAKLAND CA",-12.50,DEBIT_CARD,2210.12,,
DEBIT,12/27/2026,"SQ *BLUE BOTTLE COFFEE OAKLAND CA",-12.50,DEBIT_CARD,2222.62,,
CREDIT,12/24/2026,"ACME CORP PAYROLL PPD ID: 9111111101",2500.00,ACH_CREDIT,2235.12,,
DEBIT,12/14/2026,"TRADER JOE'S #123 SAN FRANCISCO CA",-86.17,DEBIT_CARD,1235.12,,
`;

describe('a bank file', () => {
  it('reads a US export: signs, payees, categories, and two equal coffees on one day', () => {
    expect(detect(CHASE, '2026-12-28')[0]).toMatchObject({ kind: 'ledger', format: 'bank' });
    const { tx, r } = bank(CHASE);
    expect(tx.map((t) => [t.date, t.payee, t.amount, t.category])).toEqual([
      ['2026-12-27', 'Blue Bottle Coffee', -12.5, 'Eating out'],
      ['2026-12-27', 'Blue Bottle Coffee', -12.5, 'Eating out'],
      ['2026-12-24', expect.stringMatching(/^Acme Corp Payroll/), 2500, 'Income'],
      ['2026-12-14', "Trader Joe's", -86.17, 'Groceries']
    ]);
    expect(r).toMatchObject({ from: '2026-12-14', to: '2026-12-27', ask: { order: false, flip: false } });
  });

  it('adds nothing the second time, even after the person changed a row', () => {
    const { r, data } = bank(CHASE);
    const edited = { ...data, tx: data.tx.map((t, i) => (i ? t : { ...t, payee: 'Coffee with Sam', category: 'Fun' })) };
    const again = r.apply(edited);
    expect(again).toMatchObject({ added: 0, already: 4 });
    expect((again.data as LedgerData).tx[0].payee).toBe('Coffee with Sam');
  });

  it('reads a German export: notes above the header, semicolons, comma decimals, day first', () => {
    const { tx, r } = bank(`Kontonummer:;DE12 3456\nZeitraum:;01.12.2026 - 28.12.2026\n\nBuchungstag;Verwendungszweck;Betrag\n24.12.2026;"REWE SAGT DANKE 45";-1.234,56\n03.12.2026;Gehalt Dezember salary;2.500,00\n`);
    expect(r.choices.order).toBe('dmy');
    expect(tx.map((t) => [t.date, t.amount])).toEqual([['2026-12-24', -1234.56], ['2026-12-03', 2500]]);
  });

  it('reads separate money in and money out columns, parentheses and trailing minus signs', () => {
    expect(bank('Date,Description,Debit,Credit\n12/20/2026,Rent,1450.00,\n12/21/2026,Refund Amazon,,20.00\n').tx.map((t) => t.amount)).toEqual([20, -1450]);
    expect(bank('Date,Description,Amount\n12/20/2026,Rent,"(1,450.00)"\n12/21/2026,Power bill,60.10-\n12/22/2026,Refund,$5.00\n').tx.map((t) => t.amount)).toEqual([5, -60.1, -1450]);
  });

  it('uses a type column for the sign when amounts have none', () => {
    const { tx, r } = bank('Date,Transaction Type,Description,Amount\n12/20/2026,debit,Shell,40.00\n12/21/2026,credit,Payroll,900.00\n12/22/2026,debit,Netflix,15.49\n');
    expect(tx.map((t) => t.amount)).toEqual([-15.49, 900, -40]);
    expect(r.ask.flip).toBe(false);
  });

  it('notices a card statement that writes purchases as positive, and lets the person say otherwise', () => {
    const csv = 'Date,Description,Amount\n12/20/2026,NETFLIX.COM,15.49\n12/21/2026,TARGET 00012,44.10\n12/22/2026,UBER TRIP,12.00\n12/23/2026,ONLINE PAYMENT THANK YOU,-300.00\n';
    const { tx, r } = bank(csv);
    expect(r.ask.flip).toBe(true);
    expect(tx.find((t) => t.payee.startsWith('Netflix'))?.amount).toBe(-15.49);
    expect(tx.find((t) => t.payee.includes('Payment'))).toMatchObject({ amount: 300, category: 'Transfers' });
    expect(bank(csv, { choices: { flip: false } }).tx.find((t) => t.payee.startsWith('Netflix'))?.amount).toBe(15.49);
  });

  it('asks which part is the day only when no date settles it', () => {
    expect(dateOrder(['03/04/2026', '05/06/2026'])).toBe('ask');
    expect(dateOrder(['03/04/2026', '25/06/2026'])).toBe('dmy');
    expect(dateOrder(['2026-01-02'])).toBe('none');
    const csv = 'Date,Description,Amount\n03/04/2026,Tesco,-5.00\n05/06/2026,Lidl,-6.00\n';
    expect(bank(csv).r.ask.order).toBe(true);
    expect(bank(csv, { choices: { order: 'dmy' } }).tx.map((t) => t.date)).toEqual(['2026-06-05', '2026-04-03']);
    expect(parseBankDate('03-Dec-26', 'mdy')).toBe('2026-12-03');
    expect(parseBankDate('20261203', 'mdy')).toBe('2026-12-03');
    expect(parseBankDate('31/02/2026', 'dmy')).toBeNull();
  });

  it('reads a file with no header, and lists what it left out with the reason', () => {
    const { tx, r } = bank('"12/20/2026","-15.49","*","","NETFLIX.COM LOS GATOS CA"\n"12/21/2026","-8.00","*","","CAFE STRADA"\n"pending","-3.00","*","","SHOP"\n"Total","-26.49","","",""\n');
    expect(tx).toHaveLength(2);
    expect(r.skipped.map((s) => s.why)).toEqual(['Still pending at the bank', 'A total or a balance, not a payment']);
  });

  it('reads amounts with a currency after them, and leaves out payments that did not go through', () => {
    const { tx, r } = bank('Type,Started Date,Description,Amount,Currency,State\nCARD,2026-12-20,Blue Bottle,-4.50 USD,USD,COMPLETED\nCARD,2026-12-21,Uber,-US$18.20,USD,REVERTED\nCARD,2026-12-22,Hotel deposit,-200.00 USD,USD,Declined\nCARD,2026-12-23,Cancelled Plans Cafe,-C$9.00,USD,COMPLETED\n');
    expect(tx.map((t) => t.amount)).toEqual([-9, -4.5]);
    expect(r.skipped.map((s) => s.why)).toEqual(['This payment did not go through', 'This payment did not go through']);
  });

  it('starts with the day first for dates with dots, and else with the way this device writes dates, and still asks', () => {
    const dots = bank('Date;Text;Amount\n05.12.2026;Shell;-40,00\n03.12.2026;Rewe;-8,20\n').r;
    expect([dots.choices.order, dots.ask.order]).toEqual(['dmy', true]);
    const slashes = 'Date,Description,Amount\n05/12/2026,Shell,-40.00\n03/12/2026,Rewe,-8.20\n';
    expect(bank(slashes).r.choices.order).toBe('mdy');
    vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValue([{ type: 'day', value: '04' }, { type: 'literal', value: '/' }, { type: 'month', value: '03' }]);
    const here = bank(slashes).r;
    expect([here.choices.order, here.ask.order]).toEqual(['dmy', true]);
  });

  it('keeps quoted line breaks in one row and puts the person\'s own rule first', () => {
    const current = { ...blankData('ledger'), rules: [{ id: 'x', match: 'cafe strada', category: 'Fun' }] };
    const { tx } = bank('Date,Description,Amount\n12/21/2026,"CAFE STRADA\nBERKELEY",-8.00\n12/22/2026,"Cafe Strada",-9.00\n', { current });
    expect(tx).toHaveLength(2);
    expect(tx[0].category).toBe('Fun');
  });
});

describe('dates into a study plan', () => {
  const SYLLABUS = `BIO 101, Spring 2027\nWeek 1\tJan 19\tIntroduction and cells\nWeek 3\tFeb 2\tProblem set 1 due (5%)\nWeek 7\tMar 4\tMidterm exam, 25%\nEssay due Friday, April 16 at 5pm (20%)\nFinal exam: May 12, 9:00-11:00\nParticipation is worth 10% of the final grade\n`;
  it('ticks what is due, keeps the rest unticked, and says which lines had no date', () => {
    expect(detect(SYLLABUS, '2026-12-28')[0]).toMatchObject({ kind: 'study', format: 'dated' });
    const r = readAs('study', SYLLABUS, ctx())!;
    expect(r.rows.map((x) => [x.cells[1], !!x.off])).toEqual([
      ['Introduction and cells', true], ['Problem set 1', false], ['Midterm exam', false], ['Essay', false], ['Final exam', false]
    ]);
    const off = new Set(r.rows.filter((x) => x.off).map((x) => x.id));
    const { data } = r.apply(blankData('study'), off);
    expect((data as StudyData).deadlines.map((d) => [d.due, d.time, d.weight])).toEqual([['2027-02-02', undefined, 5], ['2027-03-04', undefined, 25], ['2027-04-16', '17:00', 20], ['2027-05-12', '09:00', undefined]]);
    expect(r.skipped).toHaveLength(1);
    expect(r.apply(data, off).added).toBe(0);
  });

  it('reads flashcards from tabs and from Q and A', () => {
    const r = readAs('study', 'mitosis\tcell division\nosmosis\twater movement\n\tno front\n', ctx(), { fileName: 'bio_cards.txt' })!;
    expect(r).toMatchObject({ format: 'deck', title: 'bio cards', count: '2 cards' });
    expect(r.skipped[0].why).toBe('No question side');
    expect(readAs('study', 'Q: What is ATP?\nA: The energy carrier\nQ: Where is it made?\nA: Mitochondria', ctx(), { format: 'deck' })!.rows).toHaveLength(2);
  });
});

describe('a trip', () => {
  it('gives a code at the top of an email to the first booking below it', () => {
    const t = trip('Your trip to Lisbon\nConfirmation: K3JH7Q\nFri 9 Jan 2027 08:35 Flight TP 202 Newark to Lisbon\nSat 10 Jan 2027 16:00 Castle walls ticket QX-4471');
    expect(t.stops.map((s) => [s.title, s.ref])).toEqual([['Flight TP 202 Newark to Lisbon', 'K3JH7Q'], ['Castle walls', 'QX-4471']]);
  });
  it('reads a booking email: flight, codes, hotel nights', () => {
    const t = trip(`Trip to Lisbon\n\nFlight TP 237\nConfirmation code: K3JH7Q\nDepart: SFO Sat, Jan 9 2027 4:35 PM\nArrive: LIS Sun, Jan 10 2027 11:40 AM\n\nHotel Bairro Alto\nBooking reference: 88213470\nCheck-in: Sun, Jan 10 2027, 3:00 PM\nCheck-out: Thu, Jan 14 2027, 11:00 AM\nTotal price: 640\n`);
    expect(t.destination).toBe('Lisbon');
    expect([t.start, t.end]).toEqual(['2027-01-09', '2027-01-14']);
    expect(t.stops).toHaveLength(2);
    expect(t.stops[0]).toMatchObject({ kind: 'flight', date: '2027-01-09', time: '16:35', ref: 'K3JH7Q', endDate: '2027-01-10', endTime: '11:40' });
    expect(t.stops[0].title).toMatch(/TP 237.*SFO/);
    expect(t.stops[1]).toMatchObject({ kind: 'stay', title: 'Hotel Bairro Alto', time: '15:00', endDate: '2027-01-14', ref: '88213470' });
  });

  it('reads a day-by-day plan under its dates', () => {
    const t = trip('Tokyo itinerary\nDay 1: Fri 5 March\n- 14:00 teamLab Planets\n- Dinner at Uogashi\nDay 2\n- 09:30 Tsukiji market walk\n');
    expect(t.stops.map((s) => [s.date, s.time, s.title, s.kind])).toEqual([
      ['2027-03-05', '14:00', 'teamLab Planets'.replace(/^t/, 'T'), 'see'], ['2027-03-05', undefined, 'Dinner at Uogashi', 'food'], ['2027-03-06', '09:30', 'Tsukiji market walk', 'see']
    ]);
    expect(t.stops[2].outdoors).toBe(true);
    expect(t.destination).toBe('Tokyo');
  });

  it('reads an .ics: folded lines, all-day stays, a zone kept as wall time', () => {
    const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Flight to Rome\\, AZ 611\r\nDTSTART;TZID=America/New_York:20270201T173000\r\nDTEND;TZID=Europe/Rome:20270202T075000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:Hotel Arte\r\n moda\r\nDTSTART;VALUE=DATE:20270202\r\nDTEND;VALUE=DATE:20270205\r\nBEGIN:VALARM\r\nSUMMARY:no\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(detect(ics, '2026-12-28')[0].kind).toBe('trip');
    const t = trip(ics);
    expect(t.stops.map((s) => [s.title, s.date, s.time, s.endDate])).toEqual([['Flight to Rome, AZ 611', '2027-02-01', '17:30', '2027-02-02'], ['Hotel Artemoda', '2027-02-02', undefined, '2027-02-05']]);
  });
});

describe('events that repeat', () => {
  const ics = (...events: string[]) => `BEGIN:VCALENDAR\n${events.map((e) => `BEGIN:VEVENT\n${e}\nEND:VEVENT`).join('\n')}\nEND:VCALENDAR`;
  const study = (text: string) => {
    const r = readAs('study', text, ctx())!;
    return { r, due: (r.apply(blankData('study')).data as StudyData).deadlines.map((d) => d.due) };
  };

  it('writes a weekly one out as its coming dates, without the days it leaves out', () => {
    const { r, due } = study(ics('UID:q\nSUMMARY:Quiz\nDTSTART;TZID=Europe/Lisbon:20261207T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270120T235959Z\nEXDATE;TZID=Europe/Lisbon:20261230T100000\nEXDATE;TZID=Europe/Lisbon:20270104T100000'));
    expect(due).toEqual(['2026-12-28', '2027-01-06', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-20']);
    expect(r.note).toBe('Repeating events: only the dates from today on are here.');
  });

  it('counts from the first date when the series has a number of dates, and moves the one that was changed', () => {
    const { r, due } = study(ics(
      'UID:e\nSUMMARY:Essay draft\nDTSTART;VALUE=DATE:20270101\nRRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3',
      'UID:e\nSUMMARY:Essay draft\nRECURRENCE-ID;VALUE=DATE:20270115\nDTSTART;VALUE=DATE:20270116'
    ));
    expect(due).toEqual(['2027-01-01', '2027-01-16', '2027-01-29']);
    expect(r.note).toBeUndefined();
  });

  it('leaves out what was called off: a whole event, or one date of a series', () => {
    const { due } = study(ics(
      'UID:e\nSUMMARY:Essay draft\nRECURRENCE-ID;VALUE=DATE:20270115\nDTSTART;VALUE=DATE:20270115\nSTATUS:CANCELLED',
      'UID:e\nSUMMARY:Essay draft\nDTSTART;VALUE=DATE:20270101\nRRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3',
      'UID:x\nSUMMARY:Biology exam\nDTSTART;VALUE=DATE:20270110\nSTATUS:CANCELLED',
      'UID:y\nSUMMARY:Lab report\nDTSTART;VALUE=DATE:20270111\nSTATUS:CONFIRMED'
    ));
    expect([...due].sort()).toEqual(['2027-01-01', '2027-01-11', '2027-01-29']);
  });

  it('stops a daily one at a set number of dates and says so', () => {
    const { r, due } = study(ics('UID:d\nSUMMARY:Reading report\nDTSTART;VALUE=DATE:20200101\nRRULE:FREQ=DAILY'));
    expect([due.length, due[0]]).toEqual([60, '2026-12-28']);
    expect(r.note).toContain('60 dates each');
  });

  it('says when a repeat could not be read, and keeps its first date', () => {
    const { r, due } = study(ics('UID:m\nSUMMARY:Lab report\nDTSTART;VALUE=DATE:20270108\nRRULE:FREQ=MONTHLY;BYDAY=2FR'));
    expect(due).toEqual(['2027-01-08']);
    expect(r.note).toContain('repeats in a way that could not be read');
  });

  it('does not make a trip longer than what is planned once', () => {
    const t = trip(ics(
      'UID:h\nSUMMARY:Hotel Avenida\nDTSTART;VALUE=DATE:20270301\nDTEND;VALUE=DATE:20270305',
      'UID:s\nSUMMARY:Standup\nDTSTART:20260105T090000\nRRULE:FREQ=WEEKLY;BYDAY=TU',
      'UID:g\nSUMMARY:Gym\nDTSTART:20260104T090000\nRRULE:FREQ=WEEKLY'
    ));
    expect([t.start, t.end]).toEqual(['2027-03-01', '2027-03-05']);
    expect(t.stops.filter((s) => s.title !== 'Hotel Avenida').map((s) => [s.title, s.date])).toEqual([['Standup', '2027-03-02']]);
  });
});

describe('other pastes', () => {
  it('reads a recipe copied from a page, without inventing servings', () => {
    const text = `Grandma's story goes on for a while.\n\nWeeknight Dal\nServes 4 | Total time: 35 minutes\n\nIngredients\n1 1/2 cups red lentils, rinsed\n2 tbsp ghee\n1 onion, finely chopped\n1 (14 oz) can coconut milk\nSalt to taste\n\nInstructions\n1. Rinse the lentils.\n2. Simmer for 20 to 25 minutes.\n\nNotes\nFreezes well.`;
    expect(detect(text, '2026-12-28')[0]).toMatchObject({ kind: 'kitchen', format: 'recipe' });
    const d = readAs('kitchen', text, ctx())!.apply(blankData('kitchen')).data as ReturnType<typeof blankData<'kitchen'>>;
    expect(d.recipes[0]).toMatchObject({ servings: 4, minutes: 35, steps: ['Rinse the lentils.', 'Simmer for 20 to 25 minutes.'] });
    expect(d.recipes[0].ingredients.map((i) => [i.qty, i.unit, i.item])).toEqual([[1.5, 'cup', 'red lentils'], [2, 'tbsp', 'ghee'], [1, undefined, 'onion'], [1, 'can', 'coconut milk'], [undefined, undefined, 'Salt to taste']]);
    const bare = readAs('kitchen', 'Pancakes\n2 cups flour\n2 eggs\n300 ml milk\n1. Mix everything together well.\n2. Fry in butter until golden.', ctx())!.apply(blankData('kitchen')).data as typeof d;
    expect(bare.recipes[0]).toMatchObject({ title: 'Pancakes', steps: ['Mix everything together well.', 'Fry in butter until golden.'] });
    expect(bare.recipes[0].servings).toBeUndefined();
    // A name that starts with a number word is a name, not two of something.
    expect(parseRecipe('One pot pasta\n200 g pasta\n2 tomatoes\n1. Boil the pasta with the tomatoes until soft.')?.recipe.title).toBe('One pot pasta');
  });

  it('reads a broker export, leaves cash and totals out, and updates a changed count', () => {
    const csv = 'Account Name,Symbol,Description,Quantity,Last Price,Cost Basis Total,Average Cost Basis\nIndividual,AAPL,APPLE INC,10,$204.20,"$1,500.00",$150.00\nIndividual,SPAXX**,CASH,1,$1.00,,\nIndividual,VTI,VANGUARD TOTAL,4.5,$290.10,"$1,000.00",\nDate downloaded 12/28/2026\n';
    expect(detect(csv, '2026-12-28')[0].kind).toBe('holdings');
    const r = readAs('holdings', csv, ctx())!;
    const { data } = r.apply(blankData('holdings'));
    expect((data as ReturnType<typeof blankData<'holdings'>>).lots.map((l) => [l.symbol, l.shares, l.costPerShare])).toEqual([['AAPL', 10, 150], ['VTI', 4.5, 222.2222]]);
    expect(r.skipped).toHaveLength(2);
    expect(r.apply(data).added).toBe(0);
    expect(readAs('holdings', csv.replace('INC,10', 'INC,12'), ctx())!.apply(data)).toMatchObject({ added: 1, already: 1 });
  });

  it('reads a checklist with ticks and never claims to know what a stray sentence is', () => {
    const r = readAs('pad', '- [ ] Book dentist\n- [x] Pay rent\n', ctx())!;
    expect((r.apply(blankData('pad')).data as ReturnType<typeof blankData<'pad'>>).checklist.map((c) => [c.text, c.done])).toEqual([['Book dentist', false], ['Pay rent', true]]);
    expect(detect('hello there, how are you today? I hope that this long sentence is nothing in particular at all.', '2026-12-28').every((g) => g.confidence < 0.5)).toBe(true);
    expect(detect('', '2026-12-28')).toEqual([]);
  });
});
