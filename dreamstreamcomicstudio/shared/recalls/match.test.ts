import { describe, expect, it } from 'vitest';
import type { RecallAnswer, RecallKind, RecallNotice, RecallThing } from '../../apiTypes.js';
import { alsoOf, asVehicle, byFit, coreWords, countByStrength, findCode, hasPhrase, isMeat, judge, kindOf, rejudge, sameKind, searchName, shortCompany, singular, thingName, wordsIn, yearIn, type NoticeWords } from './match.js';
import { areaOf, gapsFor, sourcesFor } from './sources.js';
import { answersSentence, answerSentence, answerState, coverageSentence, dayWords, listOf, opening, stateName, strengthName, tallySentence } from './words.js';

const notice = (over: Partial<NoticeWords> = {}): NoticeWords => ({
  source: 'cpsc',
  title: 'Northbay Recalls Drop-Side Cribs Due to Entrapment Hazard',
  products: ['Drop-Side Cribs'],
  companies: ['Northbay Nursery'],
  codes: 'NB-2040, NB-2041',
  text: 'Model numbers NB-2040 and NB-2041 were sold in 2023. The model number is printed on the headboard.',
  ...over
});

describe('words', () => {
  it('drops accents and apostrophes, and splits on the rest', () => {
    expect(wordsIn("Pack 'n Play®, Crème")).toEqual(['pack', 'n', 'play', 'creme']);
    expect(wordsIn(undefined)).toEqual([]);
  });
  it('makes one of many, and leaves codes and short words alone', () => {
    expect(['cribs', 'batteries', 'dishes', 'boxes', 'glass', 'gas', 'cr2032s', 'bus'].map(singular)).toEqual(['crib', 'battery', 'dish', 'box', 'glass', 'gas', 'cr2032s', 'bus']);
  });
  it('finds a phrase across spaces and hyphens, never inside a word', () => {
    expect(hasPhrase(wordsIn('Digital air fryers'), ['airfryer'])).toBe(true);
    expect(hasPhrase(wordsIn('Airfryer XL'), ['air', 'fryer'])).toBe(true);
    expect(hasPhrase(wordsIn('Large ranges'), ['ge'])).toBe(false);
    expect(hasPhrase(['a'], [])).toBe(false);
  });
  it('knows what a thing is from what only describes it', () => {
    expect(coreWords('my portable electric heater')).toEqual(['heater']);
    expect(coreWords('baby')).toEqual(['baby']);
  });
});

describe('the same kind of thing', () => {
  it('counts other names for it, in both kinds of English', () => {
    expect(sameKind('cot', wordsIn('Drop-Side Cribs'))).toBe(true);
    expect(sameKind('stroller', wordsIn('Compact pushchairs'))).toBe(true);
    expect(sameKind('power bank', wordsIn('Portable Chargers'))).toBe(true);
    expect(searchName('baby cots')).toBe('crib');
  });
  it('wants the words together', () => {
    expect(sameKind('space heater', wordsIn('Heaters, space'))).toBe(true);
    expect(sameKind('peanut butter', wordsIn('Cookies with peanuts, milk chocolate and butter'))).toBe(false);
  });
  it('does not take one thing for another', () => {
    expect(sameKind('crib', wordsIn('Crib mattresses'))).toBe(true);
    expect(sameKind('kettle', wordsIn('Drop-Side Cribs'))).toBe(false);
  });
});

describe('a model or lot number', () => {
  it('is found however it is spaced, never inside a longer one', () => {
    const text = 'Model CW-2000X, lot L24 118';
    expect(text.slice(...Object.values(findCode(text, 'cw2000x')!) as [number, number])).toBe('CW-2000X');
    expect(findCode(text, 'L24118')).not.toBeNull();
    expect(findCode('Model CW-20001', 'CW-2000')).toBeNull();
    expect(findCode('Model CW-20001', 'cw 2000')).toBeNull();
  });
  it('that is only a short number needs a word that says what it is', () => {
    expect(findCode('Sold in 2023 for about $120', '2023')).toBeNull();
    expect(findCode('Sold for about $120', '120')).toBeNull();
    expect(findCode('Model numbers 118, 120 and 122', '120')).not.toBeNull();
  });
  it('is not the one before it: CW-2000-X, Tread+ and Note 7 are other models', () => {
    expect(findCode('Models CW-2000-X and CW-2000-Z', 'CW-2000')).toBeNull();
    expect(findCode('The Tread+ treadmill', 'Tread')).toBeNull();
    expect(findCode('Galaxy Note 7 phones', 'Galaxy Note')).toBeNull();
    expect(findCode('AeroGarden Harvest Pro', 'Harvest')).toBeNull();
    expect(findCode('Models CW-2000-X and CW-2000', 'CW-2000')).not.toBeNull();
    expect(findCode('CW-2000, 12 quart', 'CW-2000')).not.toBeNull();
    expect(findCode('The CW-2000 12 quart cooker', 'CW-2000')).not.toBeNull();
    expect(findCode('Galaxy Note 7 phones', 'Galaxy Note 7')).not.toBeNull();
  });
  it('too short to mean anything finds nothing', () => {
    expect(findCode('Model X1', 'X1')).toBeNull();
    expect(findCode(undefined, 'ABC')).toBeNull();
    expect(findCode('ABC', undefined)).toBeNull();
  });
});

describe('how well a notice fits', () => {
  const crib: RecallThing = { brand: 'Northbay', product: 'crib' };
  it('names the model or the lot', () => {
    expect(judge({ ...crib, model: 'NB 2040' }, notice())).toEqual({ strength: 'exact', why: 'It names NB 2040, the model you gave.' });
    expect(judge({ ...crib, lot: 'NB-2041' }, notice())?.why).toBe('It lists lot NB-2041, the one you gave.');
  });
  it('says when the model given is not in it, and when the list was cut', () => {
    expect(judge({ ...crib, model: 'NB-9' }, notice())).toMatchObject({ strength: 'brand', why: expect.stringContaining('NB-9 is not named in it') });
    expect(judge({ ...crib, model: 'NB-9' }, notice({ codesCut: true }))?.why).toContain('check the notice');
  });
  it('is only similar with one of the two', () => {
    expect(judge({ brand: 'Northbay', product: 'stroller' }, notice())).toMatchObject({ strength: 'similar', why: expect.stringContaining('another kind') });
    expect(judge({ brand: 'Acorn', product: 'crib' }, notice())).toMatchObject({ strength: 'similar', why: expect.stringContaining('Northbay Nursery') });
    expect(judge({ product: 'crib' }, notice())).toMatchObject({ strength: 'similar', why: expect.stringContaining('did not give a brand') });
  });
  it('never calls another brand exact because a number is the same', () => {
    expect(judge({ brand: 'Acorn', product: 'crib', model: 'NB-2040' }, notice())?.strength).toBe('similar');
  });
  it('is nothing when neither fits', () => {
    expect(judge({ brand: 'Acorn', product: 'kettle' }, notice())).toBeNull();
  });
  it('takes the vehicle register at its word, and other registers by make and model', () => {
    const car = asVehicle({ product: '2021 Honda CR-V' });
    expect(judge(car, notice({ source: 'nhtsa', title: 'Steering', products: [] }))?.strength).toBe('exact');
    const eu = (companies: string[], name: string) => notice({ source: 'safety_gate', title: 'Passenger car', products: ['Passenger car', name], companies });
    expect(judge(car, eu(['Honda'], 'CR-V'))).toMatchObject({ strength: 'brand', why: expect.stringContaining('years') });
    expect(judge(car, eu(['Honda'], 'Jazz'))?.strength).toBe('similar');
    expect(judge(car, eu(['Other'], 'CR-V'))).toBeNull();
  });
  it('judges again for a new model, in order, and drops what no longer fits', () => {
    const full = (id: string, date: string, over: Partial<NoticeWords> = {}) => ({ id, date, url: 'https://www.cpsc.gov/x', strength: 'brand', why: '', ...notice(over) }) as RecallNotice;
    const all = [full('a', '2024-01-01', { codes: 'NB-1000', text: '' }), full('b', '2020-01-01'), full('c', '2026-01-01', { title: 'Kettles', products: ['Kettles'], companies: ['Elsewhere'] })];
    expect(rejudge({ brand: 'Northbay', product: 'crib', model: 'NB-2040' }, all).map((n) => [n.id, n.strength])).toEqual([['b', 'exact'], ['a', 'brand']]);
    expect([...all].sort(byFit).map((n) => n.id)).toEqual(['c', 'a', 'b']);
    expect(countByStrength(all)).toEqual({ exact: 0, brand: 3, similar: 0 });
  });
});

describe('what kind of thing it is', () => {
  it.each<[RecallThing, string]>([
    [{ product: 'crib', brand: 'Graco' }, 'product'],
    [{ product: 'peanut butter' }, 'food'],
    [{ product: 'coffee maker' }, 'product'],
    [{ product: 'water bottle' }, 'product'],
    [{ product: '2021 Honda CR-V' }, 'vehicle'],
    [{ brand: 'Honda', product: 'CR-V', year: 2021 }, 'vehicle'],
    [{ brand: 'Honda', product: 'lawn mower' }, 'product'],
    [{ product: 'toy car' }, 'product'],
    [{ product: 'car seat', brand: 'Chicco' }, 'product'],
    [{ product: 'losartan tablets' }, 'medicine'],
    [{ product: 'blood pressure monitor' }, 'device'],
    [{ product: 'something odd' }, 'product'],
    [{ product: 'crib', kind: 'food' }, 'food']
  ])('%o is %s', (thing, kind) => expect(kindOf(thing)).toBe(kind));
  it.each<[string, RecallKind, ...RecallKind[]]>([
    ['Apple laptop', 'product'], ['Samsung tablet', 'product'], ['Amazon Fire tablet', 'product'], ['drawing tablet', 'product'], ['dishwasher tablets', 'product'],
    ['egg chair', 'product'], ['water flosser', 'product'], ['juice extractor', 'product'], ['cheese grater', 'product'], ['chocolate fountain', 'product'], ['turkey fryer', 'product'], ['pill organizer', 'product', 'medicine'],
    ['face cream', 'product'], ['hand cream', 'product'], ['mascara', 'product'],
    ['coffee capsules', 'product', 'food'], ['maple syrup', 'food'], ['cough syrup', 'medicine'], ['hydrocortisone cream', 'medicine'], ['ice cream', 'food'], ['cream cheese', 'food'], ['barrier cream', 'product', 'medicine'],
    ['meat thermometer', 'product'], ['thermometer', 'device', 'product'], ['wheelchair ramp', 'device', 'product'],
    ['RC car', 'product'], ['remote control truck', 'product'], ['car phone holder', 'product'], ['Honda CR-V', 'vehicle', 'product'], ['Yamaha keyboard 2019', 'product'], ['smart tv 2021', 'product'],
    ['metoprolol tablets', 'medicine'], ['omeprazole', 'medicine'], ['Zolprin 20 mg', 'medicine'], ['vitamin D tablets', 'food', 'medicine'], ['tablets', 'product', 'medicine'],
    ['chicken nuggets', 'food'], ['granola bars', 'food'], ['chocolate chip cookies', 'food'], ['tomatoes', 'food'], ['hot dogs', 'food'], ['bagged salad', 'food'], ['egg whites', 'food'], ['olive oil', 'food'], ['frozen dog food rolls', 'food', 'product'],
    ['peanut butter, creamy, 16 oz', 'food'], ['water beads', 'product', 'food']
  ])('“%s” is looked up as %s', (product, kind, ...also) => {
    expect(kindOf({ product })).toBe(kind);
    expect(alsoOf({ product })).toEqual(also);
  });
  it('reads what the thing is and never its brand', () => {
    expect(kindOf({ brand: 'Apple', product: 'laptop' })).toBe('product');
    expect(kindOf({ brand: 'Butter', product: 'crib' })).toBe('product');
    expect(kindOf({ brand: 'Honda', product: 'CR-V' })).toBe('vehicle');
    expect(alsoOf({ product: 'coffee capsules', kind: 'food' })).toEqual([]);
  });
  it('knows meat, which has its own agency', () => {
    expect(isMeat({ product: 'chicken nuggets' })).toBe(true);
    expect(isMeat({ product: 'peanut butter' })).toBe(false);
  });
});

describe('a vehicle', () => {
  it('has its make, model and year put in place', () => {
    expect(asVehicle({ product: '2021 Honda CR-V' })).toEqual({ brand: 'Honda', product: 'CR-V', year: 2021, kind: 'vehicle' });
    expect(asVehicle({ product: 'car', brand: 'vw', model: 'Golf 2019' })).toEqual({ brand: 'Volkswagen', product: 'Golf', year: 2019, kind: 'vehicle' });
    expect(asVehicle({ product: 'Land Rover Defender' })).toMatchObject({ brand: 'Land Rover', product: 'Defender' });
    expect(asVehicle({ brand: 'Honda', product: 'Honda Civic', year: 2020 })).toMatchObject({ brand: 'Honda', product: 'Civic' });
    expect(asVehicle({ brand: 'Ford', product: 'Explorer', id: 'x' }).year).toBeUndefined();
  });
  it('takes only a year that can be one', () => {
    expect(yearIn('Civic 2019')).toBe(2019);
    expect(yearIn('3008')).toBeUndefined();
    expect(yearIn('1900')).toBeUndefined();
    expect(yearIn('2090')).toBeUndefined();
  });
  it('has a name to be called by', () => expect(thingName({ brand: 'Honda', product: 'CR-V', year: 2021 })).toBe('2021 Honda CR-V'));
});

describe('where to look', () => {
  it('asks the registers that fit', () => {
    expect(sourcesFor({ product: 'crib' }, ['US', 'EU', 'UK'])).toEqual(['cpsc', 'safety_gate']);
    expect(sourcesFor({ product: 'ground beef' }, ['US', 'UK'])).toEqual(['fda_food', 'fsis', 'fsa']);
    expect(sourcesFor({ product: 'CR-V', brand: 'Honda', kind: 'vehicle' }, ['US'])).toEqual(['nhtsa']);
    expect(sourcesFor({ product: 'car seat' }, ['US'])).toEqual([]);
    expect(sourcesFor({ product: 'thermometer' }, ['US', 'EU'])).toEqual(['fda_device', 'cpsc', 'safety_gate']);
    expect(sourcesFor({ product: 'coffee capsules' }, ['US', 'UK'])).toEqual(['cpsc', 'fda_food', 'fsa']);
  });
  it('has no US list to ask about creams and make-up, and says so', () => {
    expect(sourcesFor({ product: 'hand cream' }, ['US', 'EU'])).toEqual(['safety_gate']);
    expect(gapsFor({ product: 'hand cream' }, ['US'])).toMatchObject([{ words: expect.stringContaining('US creams and make-up were not checked'), url: expect.stringContaining('fda.gov') }]);
  });
  it('says what nobody here answers for', () => {
    expect(gapsFor({ product: 'crib' }, ['UK'])[0]).toMatchObject({ words: expect.stringContaining('UK household goods'), url: expect.stringContaining('gov.uk') });
    expect(gapsFor({ product: 'car seat' }, ['US'])).toHaveLength(1);
    expect(gapsFor({ product: 'crib' }, ['US'])).toEqual([]);
  });
  it('places a country, or says it cannot', () => {
    expect([areaOf('us'), areaOf('GB'), areaOf('DE'), areaOf('CA'), areaOf('')]).toEqual(['US', 'UK', 'EU', null, null]);
  });
});

describe('in words', () => {
  const answer = (over: Partial<RecallAnswer> = {}): RecallAnswer => ({
    thing: { brand: 'Northbay', product: 'crib' }, kind: 'product', notices: [], found: { exact: 0, brand: 0, similar: 0 },
    checks: [{ source: 'cpsc', state: 'ok' }], checkedAt: '2026-12-30T10:00:00Z', ...over
  });
  it('never reads a silent register as no recalls', () => {
    const down = answer({ checks: [{ source: 'cpsc', state: 'missed', why: 'no answer in time' }] });
    expect(answerState(down)).toBe('unsure');
    expect(answerSentence(down)).toBe('Could not check Northbay crib just now: US household goods did not answer.');
    const half = answer({ checks: [{ source: 'cpsc', state: 'ok' }, { source: 'safety_gate', state: 'missed' }] });
    expect(answerSentence(half)).toContain('Only part of the check worked');
    expect(answerSentence(answer({ checks: [] }))).toBe('No official list here covers Northbay crib.');
    expect(coverageSentence(down)).toContain('Nothing was checked');
  });
  it('never reads an answer that came in part as no recalls, and keeps what was found in it', () => {
    const half = answer({ checks: [{ source: 'cpsc', state: 'part', why: 'only part of its list came' }] });
    expect(answerState(half)).toBe('unsure');
    expect(stateName('unsure')).toBe('Not checked');
    expect(answerSentence(half)).toBe('Northbay crib could not be checked fully: US household goods answered only in part. Nothing was found in what came.');
    expect(answerState({ ...half, found: { exact: 0, brand: 1, similar: 0 }, notices: [{ strength: 'brand' } as RecallNotice] })).toBe('close');
  });
  it('asks for what is missing', () => {
    const car = answer({ thing: { brand: 'Honda', product: 'CR-V' }, kind: 'vehicle', checks: [{ source: 'nhtsa', state: 'ask' }] });
    expect(answerSentence(car)).toMatch(/^Which year/);
  });
  it('says what was found, and since when', () => {
    expect(answerSentence(answer({ found: { exact: 1, brand: 0, similar: 0 }, notices: [{ strength: 'exact' } as RecallNotice] }))).toBe('1 recall names your Northbay crib.');
    expect(answerSentence(answer())).toBe('No recall found for Northbay crib.');
    expect(answerSentence(answer(), [], '2026-12-01')).toBe('No recall found for Northbay crib since 1 Dec 2026.');
    expect(coverageSentence(answer({ checks: [{ source: 'safety_gate', state: 'ok', from: '2026-10-02' }] }))).toBe('Covers EU goods and vehicles since 2 Oct 2026. No match does not prove a thing is safe.');
  });
  it('sums up a list', () => {
    expect(answersSentence([{ name: 'crib', state: 'match' }, { name: 'car', state: 'none' }, { name: 'kettle', state: 'unsure' }])).toBe('2 things checked. Recalls found for crib. 1 could not be checked: kettle.');
    expect(answersSentence([{ name: 'car', state: 'none' }])).toBe('1 thing checked. No match found.');
    expect(answersSentence([{ name: 'car', state: 'unsure' }])).toBe('1 could not be checked: car.');
  });
  it('sums it up in numbers above a list that has the names', () => {
    expect(tallySentence(['match', 'close', 'none', 'unsure'])).toBe('1 of 4 things has a recall, and 1 may have one. 1 could not be checked.');
    expect(tallySentence(['close', 'close', 'similar'])).toBe('2 of 3 things may have a recall.');
    expect(tallySentence(['none', 'similar'])).toBe('No match found for any of the 2 things.');
    expect(tallySentence(['none', 'ask'])).toBe('No match found for the one thing checked. 1 could not be checked.');
    expect(tallySentence(['unsure', 'unsure'])).toBe('2 could not be checked.');
  });
  it('never says that a car itself is recalled: only some of a model and year are', () => {
    expect([stateName('match', 'vehicle'), strengthName('exact', 'vehicle')]).toEqual(['Has recalls', 'For this model and year']);
    expect([stateName('match', 'product'), stateName('none', 'vehicle'), strengthName('exact')]).toEqual(['Recalled', 'No match found', 'Matches yours']);
  });
  it('writes a day so that nobody can misread it', () => {
    expect([dayWords('2024-03-14'), dayWords('2019'), dayWords(''), dayWords(undefined)]).toEqual(['14 Mar 2024', '2019', '', '']);
    expect(listOf(['a', 'b', 'c'])).toBe('a, b and c');
  });
  it('shortens a notice to whole sentences', () => {
    const words = 'Stop using the crib at once. Contact the maker for a refund. Keep the receipt.';
    expect(opening(words, 60)).toBe('Stop using the crib at once. Contact the maker for a refund.');
    expect(opening(words, 30)).toBe('Stop using the crib at once.');
    expect(opening('One long sentence that goes past the room there is for it', 20)).toBe('One long sentence that goes past the room there is for it');
    expect(opening('The U.S. The side can come away and leave a gap. More.', 50)).toBe('The U.S. The side can come away and leave a gap.');
    expect(opening('', 20)).toBe('');
  });
  it('shortens a company to the name people know', () => {
    expect(shortCompany('Northbay Nursery Group Inc., of Columbus, Ind.')).toBe('Northbay Nursery Group');
    expect(shortCompany('Acme Foods, LLC')).toBe('Acme Foods');
    const started = performance.now();
    for (const piece of [' ', ',', '.', ', ', '(', 'a ']) shortCompany(`Acme${piece.repeat(100_000)}x`);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
