import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../../shared/trip/sample.js';
import type { Listing } from '../../../lib/travel/wikivoyage.js';
import { bookingLine, chooseSights, fitsInterest, freeWhen, howMany, isAvoided, isFree, kindOf, line, sentencesOf, sightOf, ticketPrice, visitMinutes, wishName } from './sightRead.js';

describe('ticketPrice', () => {
  it.each([
    ['S/15', 'PEN', 15, undefined],
    ['Adults S/15, students S/8', 'PEN', 15, 'PEN'],
    ['Students S/8, adults S/15', 'PEN', 15, 'PEN'],
    ['Peruvians S/64, foreigners S/152', 'PEN', 152, 'PEN'],
    ['Children €5; adult €12', 'EUR', 12, 'EUR'],
    ['€12/€8 reduced', 'EUR', 12, 'EUR'],
    ['¥2000', 'JPY', 2000, undefined],
    ['¥1,000 (2019)', 'JPY', 1000, undefined],
    ['US$5 (as of March 2024)', 'PEN', 5, undefined],
    ['2023: S/20', 'PEN', 20, undefined],
    ['Rs. 500 for foreigners, Rs. 30 for Indians', 'INR', 500, 'INR'],
    ['S/. 130 adult', 'PEN', 130, 'PEN'],
    ['Adults (over 12 years) €10, children free', 'EUR', 10, 'EUR'],
    ['Free on Sundays, otherwise €9', 'EUR', 9, 'EUR']
  ])('%s', (words, local, low, covers) => {
    const got = ticketPrice(words, local);
    expect(got?.low).toBe(low);
    // The full line stays when there is more than one price or a word that limits it.
    expect(!!got?.covers).toBe(covers !== undefined);
  });
  it('gives nothing when the full price is not said', () => {
    for (const words of ['Free', 'Students S/8', 'Varies', 'S/70 guide', 'ask at the desk', '']) expect(ticketPrice(words, 'PEN')).toBeNull();
    expect(ticketPrice('S/70-152', 'PEN')).toMatchObject({ low: 70, high: 152 });
  });
  it('knows free from free for some', () => {
    expect(isFree('Free')).toBe(true);
    expect(isFree('Free entry, donations welcome')).toBe(true);
    expect(isFree('Admission is free')).toBe(true);
    expect(isFree('Free on Sundays, otherwise €9')).toBe(false);
    expect(isFree('€9')).toBe(false);
    for (const words of ['Free of charge.', 'Free for everyone', 'free to enter', 'No charge', 'Entry free, but donations are welcome', 'Free admission (donation)']) expect(isFree(words), words).toBe(true);
    for (const words of ['Free on the first Sunday of the month', 'Free for locals, foreigners pay at the gate', 'Free for children under twelve', 'Free with the Boleto Turístico', 'Free guided tour at noon', 'Free audio guide with admission', 'Free admission on Mondays', 'Free, except the tower']) expect(isFree(words), words).toBe(false);
  });
  it('keeps what makes it free, in the words of the page', () => {
    expect(freeWhen('Free on the first Sunday of the month')).toBe('Free on the first Sunday of the month');
    expect(freeWhen('free for children under 12')).toBe('Free for children under 12');
    expect(freeWhen('Free with the Boleto Turístico')).toBe('Free with the Boleto Turístico');
    for (const words of ['Free', 'Free entry, donations welcome', 'Free guided tour at noon', 'Free audio guide with admission', 'Free parking', '€9', 'Closed']) expect(freeWhen(words), words).toBeNull();
    const at = (price: string) => sightOf(sight('Cathedral', { price }), stop, 'k', ['s1']);
    expect(at('Free').pros).toEqual([{ text: 'Free to enter', src: ['s1'] }]);
    expect(at('Free on the first Sunday of the month').pros).toEqual([{ text: 'Free on the first Sunday of the month', src: ['s1'] }]);
    // With a price the whole line stands under it already.
    expect(at('Free on Sundays, otherwise S/9')).toMatchObject({ price: { low: 9 }, pros: [] });
  });
});

describe('time and booking', () => {
  it.each([
    ['A fine temple. Allow an hour.', 60],
    ['Plan on 2 to 3 hours for the whole site.', 150],
    ['A visit takes about 45 minutes.', 45],
    ['Most people spend 3 hours here.', 180],
    ['It takes 20 minutes by bus.', undefined],
    ['Allow an hour to walk there from the square.', undefined],
    ['You need to book 2 hours before.', undefined],
    ['Spend a day.', undefined],
    ['Built in the 15th century.', undefined]
  ])('%s', (text, minutes) => {
    expect(visitMinutes(text)?.minutes).toBe(minutes);
  });
  it('finds the sentence that says to book', () => {
    expect(bookingLine('The Inca citadel. Tickets sell out weeks ahead in July. Bring water.')).toBe('Tickets sell out weeks ahead in July.');
    expect(bookingLine('Reservations are required.')).toBe('Reservations are required.');
    expect(bookingLine('Buy train tickets well in advance.')).toBeNull();
    expect(bookingLine('A quiet church with old tickets on show.')).toBeNull();
  });
  it('splits sentences at real ends only', () => {
    expect(sentencesOf('Built by St. Francis in 1552. Open daily! See the crypt.')).toEqual(['Built by St. Francis in 1552.', 'Open daily!', 'See the crypt.']);
    expect(line('  - the old market; ')).toBe('The old market');
    expect(line('word '.repeat(60), 40)).toMatch(/^Word( word)*…$/);
  });
});

// ------------------------------------------------------------ choosing ------

const stop = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.52, lng: -71.97, currency: 'PEN', nights: 3 };
const brief = { ...sampleTripBoard().brief, stops: [stop], interests: [] as string[], mustDo: [] as string[], avoid: [] as string[], nights: 3 };
const sight = (name: string, more: Partial<Listing> = {}): Listing => ({ kind: 'see', name, section: 'See', pageTitle: 'Cusco', pageUrl: 'https://en.wikivoyage.org/wiki/Cusco', lat: -13.52, lng: -71.97, ...more });

describe('chooseSights', () => {
  const list = [
    sight('Small Church of San Pedro'), sight('Church of La Merced'), sight('Church of San Blas'), sight('Cathedral'), sight('Qorikancha', { alt: 'Temple of the Sun', wikidata: 'Q1' }),
    sight('Mercado San Pedro', { content: 'The main food market.' }), sight('Museo Inka'), sight('Cusco Tours and Travel', { kind: 'do' }), sight('Cooking class', { kind: 'do' }),
    sight('Rainbow Mountain trek', { kind: 'do' }), sight('Machu Picchu', { wikidata: 'Q2', lat: -13.163, lng: -72.545 }), sight('Lake in the far south', { lat: -16, lng: -70 }),
    sight('Hotel Sun', { kind: 'sleep' }), sight('Cusco')
  ];
  const names = (b = brief, fame = new Map<string, { count: number }>()) => chooseSights(list, stop, b, fame).map((c) => c.listing.name);
  it('puts what they asked for first and says which wish it answers', () => {
    const got = chooseSights(list, stop, { ...brief, mustDo: ['hike to the Rainbow Mountain', 'Visit Machu Picchu at sunrise'] });
    expect(got.slice(0, 2).map((c) => [c.listing.name, c.wish]).sort()).toEqual([['Machu Picchu', 'Visit Machu Picchu at sunrise'], ['Rainbow Mountain trek', 'hike to the Rainbow Mountain']]);
  });
  it('ranks what the world knows, what they like and what is near', () => {
    expect(names(brief, new Map([['Q1', { count: 40 }]]))[0]).toBe('Qorikancha');
    expect(names({ ...brief, interests: ['food'] }).slice(0, 2).sort()).toEqual(['Cooking class', 'Mercado San Pedro']);
    const all = names({ ...brief, pace: 'full' });
    for (const never of ['Lake in the far south', 'Hotel Sun', 'Cusco']) expect(all).not.toContain(never);
  });
  it('leaves out what they do not want, unless they asked for that very thing', () => {
    const without = names({ ...brief, avoid: ['museums', 'long hikes'], pace: 'full' });
    expect(without).not.toContain('Museo Inka');
    expect(without).not.toContain('Rainbow Mountain trek');
    expect(names({ ...brief, avoid: ['churches'] }).some((n) => /church/i.test(n))).toBe(false);
    expect(names({ ...brief, avoid: ['hiking'], mustDo: ['Rainbow Mountain'] })).toContain('Rainbow Mountain trek');
    expect(isAvoided({ name: 'Museo Inka' }, ['museums'])).toBe(true);
  });
  it('does not fill a day with churches', () => {
    const got = names();
    expect(got).toHaveLength(8);
    expect(got.filter((n) => /church|cathedral/i.test(n)).length).toBeLessThanOrEqual(3);
  });
  it('gives 5 to 12 by nights and pace', () => {
    expect([howMany(1, 'easy'), howMany(3, 'steady'), howMany(3, 'full'), howMany(20, 'full')]).toEqual([5, 8, 9, 12]);
  });
  it('understands wishes and interests', () => {
    expect(wishName('Go to the Rainbow Mountain')).toBe('Rainbow Mountain');
    expect(wishName('sunrise at Machu Picchu')).toBe('Machu Picchu');
    expect(wishName('Sintra')).toBe('Sintra');
    expect(fitsInterest(sight('Sacsayhuaman', { content: 'Inca ruins above the city.' }), 'history')).toBe(1);
    expect(fitsInterest(sight('Plaza'), 'alpacas')).toBe(0);
    expect(fitsInterest(sight('Alpaca farm'), 'alpacas')).toBe(1);
    expect([kindOf('Museo Inka'), kindOf('Plaza de Armas'), kindOf('Cooking class', { kind: 'do' }), kindOf('Qorikancha')]).toEqual(['Museum', 'Square', 'Activity', undefined]);
  });
});

describe('sightOf', () => {
  it('says only what the guide says', () => {
    const got = sightOf(
      sight('Qorikancha', { price: 'Adults S/15, students S/8', hours: 'M-Sa 08:30-17:30', content: 'The main temple of the Inca. Allow an hour. Tickets sell out weeks ahead.' }), stop, 'k', ['s1']);
    expect(got).toEqual({
      key: 'k', name: 'Qorikancha', placeKey: 'cusco', why: 'The main temple of the Inca.', lat: -13.52, lng: -71.97, hours: 'M-Sa 08:30-17:30', minutes: 60,
      price: { low: 15, currency: 'PEN', covers: 'Adults S/15, students S/8', per: 'ticket', basis: 'reported', src: ['s1'] },
      bookAhead: { text: 'Tickets sell out weeks ahead.', src: ['s1'] }, pros: [], cons: [], links: [], src: ['s1']
    });
    const bare = sightOf(sight('Plaza', { price: 'Free', hours: 'varies' }), stop, 'k', ['s1']);
    expect(bare).not.toHaveProperty('price');
    expect(bare).not.toHaveProperty('hours');
    expect(bare).not.toHaveProperty('minutes');
    expect(bare.pros).toEqual([{ text: 'Free to enter', src: ['s1'] }]);
  });
});
