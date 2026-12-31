// What may stand as a fare, a time or a tariff. Pages are made-up sentences in the ways real pages write them.
import { describe, expect, it } from 'vitest';
import { SourceBook } from '../book.js';
import { createPull, type PullDoc } from '../pull.js';
import { aroundSpec, byMeter, isEnd, isOfficial, journeySpec, mergeWays, modeOf, otherNames, partOf, plausible, travelLines, type End, type SourcedFact } from './groundRead.js';

const end = (name: string, over: Partial<End> = {}): End => ({ key: name.toLowerCase(), name, lat: 0, lng: 0, ...over });
const francisco = end('San Francisco', { currency: 'USD' });
const angeles = end('Los Angeles', { currency: 'USD' });
const lisbon = end('Lisbon', { country: 'Portugal', currency: 'EUR' });
const porto = end('Porto', { country: 'Portugal', currency: 'EUR' });
const dulles = end('Washington Dulles International Airport (IAD)', { iata: 'IAD', city: 'Washington', currency: 'USD' });
const washington = end('Washington', { currency: 'USD' });
const page = (text: string, over: Partial<PullDoc> = {}): PullDoc => ({ url: 'https://example.com/a', title: 'Travel', text, ...over });

const pull = (item: Record<string, string>, doc: PullDoc, from: End, to: End, km = 300) =>
  createPull(async () => JSON.stringify({ items: [{ page: 1, ...item }] }), new SourceBook())(journeySpec(from, to, km), [doc]).then((r) => r[0]);

describe('whose journey it is', () => {
  it('knows a place by its own words, not by words many places share', () => {
    expect(isEnd('San Francisco Transbay Terminal', francisco, angeles)).toBe(true);
    expect(isEnd('San Jose', francisco, angeles)).toBe(false);
    expect(isEnd('New Haven', end('New York'), angeles)).toBe(false);
    expect(isEnd('Porto Campanhã', porto, lisbon)).toBe(true);
    expect(isEnd('Porto Alegre', lisbon, porto)).toBe(false);
  });
  it('knows an airport by its code, its name, or as "the airport"', () => {
    for (const words of ['IAD', 'Dulles Airport', 'the airport']) expect(isEnd(words, dulles, washington)).toBe(true);
    expect(isEnd('Baltimore airport', dulles, washington)).toBe(false);
    expect(isEnd('downtown', washington, dulles)).toBe(true);
    expect(isEnd('Dulles Airport', washington, dulles)).toBe(false);
  });
  it('tells the whole way, a part of it, the way back and another journey apart', () => {
    const doc = page('Lisbon to Porto, Porto to Lisbon, Fatima to Porto, Madrid to Seville');
    expect(partOf('Lisbon', 'Porto', doc, lisbon, porto)).toEqual({});
    expect(partOf('Porto', 'Lisbon', doc, lisbon, porto)).toEqual({ back: true });
    expect(partOf('Fatima', 'Porto', doc, lisbon, porto)).toEqual({ partFrom: 'Fatima' });
    expect(partOf('Madrid', 'Seville', doc, lisbon, porto)).toBeNull();
    // Nothing is said about the ends, and the page never names one of them.
    expect(partOf('', '', page('Trains to Porto leave often'), lisbon, porto)).toBeNull();
  });
  it('reads the other names a guide opens with', () => {
    expect(otherNames('Aguas Calientes, also officially called Machu Picchu Pueblo, is a town.')).toEqual(['Machu Picchu Pueblo']);
    expect(otherNames('Lisbon is the capital, also called home by many.')).toEqual([]);
  });
});

describe('what may stand', () => {
  it('takes the way of travelling from the words', () => {
    expect(modeOf('train', 'The coach leaves at nine')).toBe('bus');
    expect(modeOf('rideshare', 'You can grab a taxi outside')).toBe('taxi');
    expect(modeOf('train', 'Alfa Pendular is the fastest')).toBe('train');
    expect(modeOf('plane', 'Fly there')).toBeNull();
  });
  it('drops a time nobody could travel in', async () => {
    expect(plausible('bus', 60, 270)).toBe(false);
    expect(plausible('train', 170, 270)).toBe(true);
    const quote = 'The bus from Lisbon to Porto takes 1 hour from the station and leaves every 30 minutes';
    const fact = await pull({ mode: 'bus', operator: 'bus', from: 'Lisbon', to: 'Porto', time: '1 hour', runs: 'every 30 minutes', quote }, page(quote), lisbon, porto, 274);
    expect(fact.minutes).toBeUndefined();
    expect(fact.runs).toBe('Every 30 minutes');
  });
  it.each([
    ['a discount', 'Book the train from Lisbon to Porto early and save €10 on every ticket', '€10'],
    ['a fee on top', 'The train from Lisbon to Porto has a €4 booking fee and takes 3 hours', '€4'],
    ['a price of time', 'A taxi from Lisbon to Porto will charge €15 per hour of waiting at the station', '€15']
  ])('does not take %s for the fare', async (_what, quote, price) => {
    const fact = await pull({ mode: /taxi/.test(quote) ? 'taxi' : 'train', operator: /taxi/.test(quote) ? 'taxi' : 'train', from: 'Lisbon', to: 'Porto', price, time: /3 hours/.test(quote) ? '3 hours' : '', quote }, page(quote), lisbon, porto);
    expect(fact?.price).toBeUndefined();
  });
  it('says one way, round trip, or that the page does not say', async () => {
    const read = async (quote: string) => mergeWays([await pull({ mode: 'train', operator: 'train', from: 'Lisbon', to: 'Porto', price: '€32', quote }, page(quote), lisbon, porto)])[0].price!.covers;
    expect(await read('The train from Lisbon to Porto costs €32 one way in second class')).toBe('one way');
    expect(await read('The train from Lisbon to Porto costs €32 for a return ticket')).toBe('round trip');
    expect(await read('The train from Lisbon to Porto costs €32 in second class')).toBe('one way or round trip not stated');
  });
  it('reads a meter counted in parts of a mile', async () => {
    const quote = 'From Washington to Dulles airport a taxi costs $0.27 for each 1/8 mile after the start';
    const fact = await pull({ mode: 'taxi', operator: 'taxi', each: '$0.27', quote }, page(quote), washington, dulles, 40);
    expect(fact.each).toEqual({ amount: 2.16, currency: 'USD', unit: 'mile' });
  });
  it('calls only the operator\'s own site and governments official', () => {
    expect(isOfficial('https://www.perurail.com/tickets', 'PeruRail')).toBe(true);
    expect(isOfficial('https://www.fairfaxcounty.gov/taxi', '')).toBe(true);
    expect(isOfficial('https://transporte.gob.pe/x', 'Bus')).toBe(true);
    expect(isOfficial('https://www.perurail-tickets-guide.com/', 'PeruRail')).toBe(false);
    expect(isOfficial('https://dulles-airport-taxi.com/', 'taxi')).toBe(false);
  });
  it('gives each town its own ways of getting around', async () => {
    const docs = [page('A metro ticket in Lisbon costs €1.85 for one hour', { url: 'https://guide.example/lisbon' }), page('The Porto metro day pass costs €7.50 for all zones', { url: 'https://guide.example/porto' })];
    const facts = await createPull(async () => JSON.stringify({ items: [
      { page: 1, mode: 'metro', operator: 'metro', price: '€1.85', quote: docs[0].text },
      { page: 2, mode: 'metro', operator: 'metro', price: '€7.50', quote: docs[1].text }
    ] }), new SourceBook())(aroundSpec(new Map([[docs[0].url, lisbon], [docs[1].url, porto]])), docs);
    expect(facts.map((f) => [f.town, f.price!.low, f.price!.per])).toEqual([['lisbon', 1.85, 'ride'], ['porto', 7.5, 'day']]);
  });
});

describe('several sources, one option', () => {
  const fact = (src: string, over: Partial<SourcedFact>): SourcedFact => ({ mode: 'train', name: 'CP', basis: 'reported', url: `https://${src}.example/`, src: [src], ...over });
  const price = (low: number, over = {}) => ({ low, currency: 'EUR', per: 'person' as const, trip: 'one way' as const, ...over });

  it('makes a range of fares that agree, with both sources', () => {
    const [way, ...rest] = mergeWays([fact('a', { price: price(32), minutes: 180 }), fact('b', { price: price(38), minutes: 190 })]);
    expect(rest).toEqual([]);
    expect(way).toMatchObject({ minutes: 180, price: { low: 32, high: 38, basis: 'reported', src: ['a', 'b'] }, cons: [], src: ['a', 'b'] });
  });
  it('says so when they disagree widely', () => {
    const [way] = mergeWays([fact('a', { price: price(20), minutes: 120 }), fact('b', { price: price(60), minutes: 200 })]);
    expect(way.cons).toEqual([{ text: 'Sources say 2 h to 3 h 20 min', src: ['a', 'b'] }, { text: 'Sources disagree on the fare: 20 to 60 EUR', src: ['a', 'b'] }]);
  });
  it('never mixes one way with a round trip, or two currencies', () => {
    const [way] = mergeWays([fact('a', { price: price(60, { trip: 'round trip' }) }), fact('b', { price: price(32) }), fact('c', { price: price(35, { currency: 'USD' }) })]);
    expect(way.price).toMatchObject({ low: 32, currency: 'EUR', covers: 'one way', src: ['b'] });
    expect(way.price!.high).toBeUndefined();
  });
  it('drops "buses take two hours" once a company with a time and a fare is there', () => {
    const ways = mergeWays([fact('a', { mode: 'bus', name: 'Bus', generic: true, minutes: 200 }), fact('b', { mode: 'bus', name: 'Rede Expressos', minutes: 210, price: price(19) })]);
    expect(ways.map((w) => w.name)).toEqual(['Rede Expressos']);
  });
  it('takes the start of the meter only from the page the rate is on', () => {
    const rate = { amount: 2, currency: 'EUR', unit: 'km' as const };
    const other = byMeter([fact('a', { mode: 'taxi', each: rate }), fact('b', { mode: 'taxi', start: { amount: 9, currency: 'EUR' } })], 10, ['road'])!;
    expect(other.low).toBe(20);
    expect(other.how).toContain('The starting fare is not stated.');
    expect(byMeter([fact('b', { mode: 'taxi', start: { amount: 9, currency: 'EUR' } })], 10, ['road'])).toBeNull();
  });
});

describe('long pages', () => {
  it('keeps the lines about travelling, with their heading, in order', () => {
    const filler = Array.from({ length: 80 }, (_, i) => `Paragraph ${i} about cafes and churches and nothing else at all.`);
    const text = [...filler.slice(0, 40), 'By bus', 'Buses leave every 20 minutes and cost €4 per person.', ...filler.slice(40), 'The train station is in the north.'].join('\n');
    const kept = travelLines(text, 400);
    expect(kept.split('\n')).toEqual(expect.arrayContaining(['By bus', 'Buses leave every 20 minutes and cost €4 per person.', 'The train station is in the north.']));
    expect(kept.indexOf('By bus')).toBeLessThan(kept.indexOf('Buses leave'));
    expect(kept.length).toBeLessThanOrEqual(400);
  });
});
