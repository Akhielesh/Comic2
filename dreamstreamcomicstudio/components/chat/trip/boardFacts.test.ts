import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { emptyTripBoard, TRIP_SECTIONS, type TripBoardData } from '../../../shared/trip/types';
import { tripView, type BudgetView } from '../../../shared/trip/when';
import { checkingWords, countFacts, dietWords, factWords, leftWords, nextStep, partState, progressOf, routeOf, tripInWords, whoWords } from './boardFacts';

const board = sampleTripBoard();
const MAY = { start: '2027-05-10', nights: 6 };
const none = new Set<string>();

describe('what the head of the board says', () => {
  it('counts only facts that name a page the board really holds', () => {
    const start = emptyTripBoard(board.brief, { tripId: 't', runId: 'r', asOf: board.asOf });
    const point = { text: 'x', src: ['a'] };
    const b: TripBoardData = {
      ...start,
      sources: [{ key: 'a', url: 'https://a.example', title: 'A' }, { key: 'b', url: 'https://b.example', title: 'B' }] as TripBoardData['sources'],
      notes: [{ key: 'n1', topic: 'power', text: 'x', src: ['a'] }, { key: 'n2', topic: 'power', text: 'y', src: ['gone'] }, { key: 'n3', topic: 'power', text: 'z', src: [] }],
      sights: [{ ...board.sights[0], price: undefined, bookAhead: undefined, links: [], image: undefined, pros: [point], cons: [], src: ['a'] }]
    };
    // One note, the sight and its good point. A page nobody read is not a source.
    expect(countFacts(b)).toEqual({ facts: 3, sources: 1 });
    expect(factWords(b)).toBe('3 facts from 1 source');
    expect(factWords(start)).toBeNull();
    // Two passages of one page are one source, as in the row under the answer.
    const twice = { ...b, sources: [...b.sources, { key: 'a2', url: 'https://www.a.example/#part', title: 'A' }] as TripBoardData['sources'], notes: [...b.notes, { key: 'n4', topic: 'power' as const, text: 'w', src: ['a2'] }] };
    expect(factWords(twice)).toBe('4 facts from 1 source');
  });

  it('tells the whole trip to a chat that has never seen it', () => {
    expect(tripInWords(board, MAY, ['Alfa Pendular'])).toBe(
      'The trip: from Chicago to Lisbon (4 nights) and Porto (2 nights), May 10, 2027 to May 16, 2027, 2 people, 6 nights. Food: Vegetarian, no eggs. Dairy is fine. Budget: $3,600 in all. Must do: Sintra. Likes: food, architecture. Already picked: Alfa Pendular.'
    );
    const bare = { ...board.brief, origin: undefined, stops: [board.brief.stops[0]], diet: [], dietNote: undefined, mustDo: [], interests: [], passports: ['US', 'DE'], budget: { amount: 3000, currency: 'USD', per: 'group' as const }, avoid: ['museums'] };
    expect(tripInWords({ brief: bare }, { start: '2027-05-10', nights: 2 })).toBe(
      'The trip: Lisbon, May 10, 2027 to May 12, 2027, 2 people, 2 nights. Passport: United States and Germany. Budget: $3,000 in all. Avoid: museums.'
    );
  });

  it('says who goes, what they eat, and the way with the nights each stop gets', () => {
    expect(whoWords(board.brief, MAY)).toBe('2 people, 6 nights');
    expect(dietWords(board.brief)).toBe('Vegetarian, no eggs. Dairy is fine');
    expect(dietWords({ diet: ['vegetarian', 'eggless'] })).toBe('vegetarian and no eggs');
    expect(dietWords({ diet: [] })).toBe('');
    // A choice their own words do not speak of is never left out.
    expect(dietWords({ diet: ['vegetarian', 'nut-free'], dietNote: 'no nuts at all, severe allergy.' })).toBe('vegetarian, no nuts at all, severe allergy');
    expect(dietWords({ diet: ['vegetarian', 'eggless'], dietNote: 'allergic to shellfish' })).toBe('vegetarian and no eggs, allergic to shellfish');
    expect(routeOf(board.brief, MAY).map((s) => [s.name, s.nights])).toEqual([['Chicago', undefined], ['Lisbon', 4], ['Porto', 2]]);
    // One stop: the head has said the nights already.
    expect(routeOf({ ...board.brief, origin: undefined, stops: [board.brief.stops[0]] }, MAY)).toEqual([{ key: 'lisbon', name: 'Lisbon' }]);
  });
});

describe('what is left to spend', () => {
  const at = (limit: BudgetView['limit'], missing: string[] = []): BudgetView => ({ currency: 'USD', lines: [], low: 2000, high: 3000, missing, limit });
  it('does not say the total again, and is honest about what is not counted', () => {
    expect(leftWords(at(undefined))).toBeNull();
    expect(leftWords(at({ amount: 3600, left: 600, verdict: 'under' }))).toBe('At least $600 of the $3,600 you want to spend is left.');
    expect(leftWords(at({ amount: 3600, left: 600, verdict: 'under' }, ['Food']))).toContain('is left for what is not counted yet');
    expect(leftWords(at({ amount: 3600, left: 600, verdict: 'under', without: ['flight home', 'places to stay'] }))).toBe('That is not the whole trip yet, so nobody can say if it fits the $3,600 you want to spend. Still to come: flight home and places to stay.');
    expect(leftWords(at({ amount: 2500, left: -500, verdict: 'close' }))).toBe('The low end fits the $2,500 you want to spend. The high end is $500 over it.');
    expect(leftWords(at({ amount: 1500, left: -1500, verdict: 'over' }))).toBe('That is over the $1,500 you want to spend, by at least $500.');
  });
});

describe('the next step', () => {
  const TODAY = '2027-01-10';
  const book = (text: string): TripBoardData => ({ ...board, sights: board.sights.map((s) => (s.key === 'sight-1' ? { ...s, bookAhead: { text, src: ['s-guide'] } } : s)) });

  it('is the booking that runs out first', () => {
    const next = nextStep(book('Book 2 months ahead'), MAY, none, TODAY);
    expect(next?.words).toMatch(/^Book Belém Tower by /);
    expect(next?.link).toBeUndefined();
    expect(nextStep(book('Book 2 months ahead'), MAY, none, '2027-05-01')?.words).toBe('Belém Tower is usually booked earlier than this. Look today.');
  });

  it('is the exact fare when nothing has to be booked, or that sight was put away', () => {
    expect(nextStep(board, MAY, none, TODAY)?.link).toMatchObject({ provider: 'Google Flights', href: expect.stringContaining('2027-05-10') });
    expect(nextStep(book('Book 2 months ahead'), MAY, new Set(['sight-1']), TODAY)?.link).toBeDefined();
  });

  it('is nothing for dates that have passed', () => {
    expect(nextStep(board, MAY, none, '2027-06-01')).toBeNull();
  });
});

describe('while it is being made', () => {
  const at = (states: Partial<Record<(typeof TRIP_SECTIONS)[number], 'waiting' | 'working' | 'ready'>>): Pick<TripBoardData, 'status'> => ({ status: TRIP_SECTIONS.map((key) => ({ key, state: states[key] ?? 'ready' })) });
  it('counts the parts and names what is being checked now', () => {
    expect(progressOf(at({}))).toBeNull();
    const total = TRIP_SECTIONS.length;
    expect(progressOf(at({ flights: 'working', stays: 'working', days: 'waiting' }))).toEqual({ done: total - 3, total, now: 'Now checking fares and places to stay.' });
    expect(progressOf(at({ days: 'waiting' }))?.now).toBe('Starting.');
    expect(progressOf(at({ flights: 'working', ground: 'working', stays: 'working', food: 'working' }))?.now).toBe('Now checking fares, trains and roads and 2 more.');
  });

  it('knows a part made by two helpers is done when both are', () => {
    expect(partState(at({}), ['flights', 'ground'])).toBe('done');
    expect(partState(at({ ground: 'waiting' }), ['flights', 'ground'])).toBe('waiting');
    expect(partState(at({ flights: 'working', ground: 'waiting' }), ['flights', 'ground'])).toBe('working');
    expect(partState(at({ flights: 'working' }), [])).toBe('done');
  });

  it('says what every helper is doing in words, without a full stop of its own', () => {
    for (const key of TRIP_SECTIONS) expect(checkingWords(key, board.brief)).toMatch(/^[A-Z].*[^.]$/);
  });
});

it('keeps the view and the facts apart: moving the dates changes no count', () => {
  tripView(board, MAY);
  expect(countFacts(board)).toEqual(countFacts(sampleTripBoard()));
});
