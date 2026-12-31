// @vitest-environment node
// The phrases people really type, both ways: what must reach the trip planner, and what only sounds like travel.
import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { TripBoardData, TripWhen } from '../../../../shared/trip/types.js';
import { isTripTurn, mayBeTripTurn } from './tripTurn.js';

// The screen's own words for a trip. The server's typecheck does not read the client, so it is loaded by address.
const { tripInWords } = (await import(/* @vite-ignore */ new URL('../../../../components/chat/trip/boardFacts.ts', import.meta.url).href)) as {
  tripInWords(board: Pick<TripBoardData, 'brief'>, when: TripWhen): string;
};

const ON_BOARD = { tripId: 'trip-1' };

describe('a message that is about a trip by itself', () => {
  it.each([
    // planning
    'plan a 2 day trip to nyc from fairfax',
    'Plan a trip to Lisbon',
    'help me plan our honeymoon, somewhere warm in February',
    'weekend in Rome with kids',
    '3 days in Tokyo',
    'five nights in porto in may',
    'I want to go on a road trip through Utah',
    'make me an itinerary for 4 days in Kyoto',
    'write an itinerary for Hanoi',
    'we are thinking about a vacation in Costa Rica with two toddlers',
    'plan a trip to the New York Stock Exchange',
    'trip to machu picchu, vegetarian, no eggs, end of march',
    'summer holiday in Greece on a budget',
    '/trip Tokyo, 5 days',
    '/travel lisbon',
    '7 day family trip under $3000',
    'my trip to Peru is in March, what do I need to book first',
    'backpacking through south america for 3 months',
    // getting there and around
    'flights Hyderabad to Tokyo in March',
    'flights from Hyderabad to Tokyo in March',
    'flights to Tokyo in July',
    'cheapest flights to Delhi',
    'direct flights from Boston to Reykjavik',
    'find me a flight to Miami next Friday',
    'I need to fly to Denver on Tuesday',
    'trains between Rome and Florence',
    'train from Cusco to Aguas Calientes',
    'bus to Kandy',
    'ferry from Athens to Santorini',
    'how do I get from cusco to machu picchu',
    'how to get from the airport to downtown Lisbon',
    'how long is the drive from Denver to Moab',
    'delhi to goa flights',
    // sleeping, seeing, timing, paperwork
    'cheap hotels in Lisbon',
    'hotels near the Eiffel Tower',
    'where should we stay in Rome',
    'best ryokan in Hakone',
    'best time to visit japan',
    'when is the cheapest month to fly to Bali? best month to go?',
    'things to do in Porto',
    'where should we go in December with kids',
    'do I need a visa for Vietnam',
    'traveling to Japan in May',
    'We are visiting Rome in October',
    'going to Iceland for 6 days',
    'what to do on a 7 hour layover in Doha',
    'what should I wear in Iceland in March',
    'where to eat in Madrid',
    'is it safe to travel to Peru right now',
    // who goes, where and when, with no word for a trip
    'Family of five (baby, and our son has a severe nut allergy), two weeks over New Year, Bangkok and an island. 9,000 pounds is the limit.',
    'We are 12 friends from Berlin: Munich, Salzburg and Vienna by train in May, 400 euros each',
    'Me and my wife, Kyoto, first week of April, we do not eat meat',
    'solo, Lisbon, four nights in October, my budget is 600'
  ])('%s', (text) => {
    expect(isTripTurn([text])).toBe(true);
  });
});

describe('a message that only sounds like travel', () => {
  it.each([
    'my trip switch keeps going off, what is wrong with the wiring',
    'what is a trip hazard at work',
    'I tripped over a cable',
    'he keeps guilt tripping me',
    'how many steps are in a flight of stairs',
    'explain the fight or flight response',
    'best flight simulator for PC',
    'how do planes fly',
    'how do birds fly south in winter',
    'AAL stock price',
    'compare $DAL and $UAL',
    'which airline stocks benefit from flights to Asia',
    'is Tripadvisor stock a buy',
    'the history of trains in India',
    'who invented trains',
    'train a model on my dataset',
    'how do I train my dog to sit',
    'train to run a marathon in 12 weeks',
    'what is a train test split',
    'measure round trip time of a packet',
    'explain the travelling salesman problem',
    'is time travel possible',
    'how long does light take to travel to earth',
    'write a function that returns the cheapest flights from Boston to Paris',
    'build a travel booking app in React',
    'design a hotel booking database',
    'write a poem about a trip to Paris',
    'write a story about a road trip across Mars',
    'draw a comic about a train from Lima to Cusco',
    'translate this email about my trip to Paris into French',
    'hotel california lyrics meaning',
    'visit my website and tell me what you think',
    'what are the visiting hours at the hospital',
    'plan my study schedule for finals',
    'plan a birthday party for a 6 year old',
    'our vacation policy says 15 days',
    'holiday gift ideas for my mom',
    'what is the H1B visa lottery',
    'does Visa stock pay a dividend',
    'how do I go from junior to senior developer',
    'I worked 5 days in a row',
    'what to do in an emergency',
    'I spent 3 days in the hospital',
    'a trip down memory lane: best 90s songs',
    'summarize this article about flights to Mars',
    'make my resume better for hotel manager jobs in Dubai',
    'best lodge cast iron pan',
    'my travel expenses report is late',
    'going to the gym in March',
    'book a table for 2 tonight',
    'my friends in Berlin sent me this photo in May',
    'three people were arrested in London in May, what do we know',
    'our team of 12 people in Berlin has a review in March',
    'my son was born in Munich in May, what is his star sign',
    'we have 2 adults and 3 kids at home, dinner ideas for this week',
    'Track NVDA for me',
    'explain recursion for my exam',
    'what is the capital of France',
    'fix my code',
    'thanks',
    'hi',
    ''
  ])('%s', (text) => {
    expect(isTripTurn([text])).toBe(false);
  });
});

describe('with a trip on the board, a change is about the trip', () => {
  it.each([
    'make day 2 lighter',
    'what about June instead',
    'cheaper hotel',
    'make it 7 nights',
    'skip the museum',
    'add Florence',
    'can we leave a day later',
    'take the train instead',
    'no eggs please, and one of us is vegan',
    'is there anything closer to the station',
    'what will the weather be like',
    'what should we pack',
    'how much cash should I bring',
    'we are 4 people now',
    'swap the first two days'
  ])('%s', (text) => {
    expect(isTripTurn([text], ON_BOARD)).toBe(true);
    expect(isTripTurn(['Plan a trip to Lisbon in May', text])).toBe(true);
  });

  it.each([
    'explain recursion for my exam',
    'NVDA stock price',
    'what is the capital of France',
    'add a unit test for this function',
    'make the title of my essay shorter',
    'vegan chocolate cake recipe',
    'change the font in my slides',
    'write a poem about autumn',
    'my trip switch keeps going off',
    'how do I train my dog to sit',
    'who won the election'
  ])('something else stays something else: %s', (text) => {
    expect(isTripTurn([text], ON_BOARD)).toBe(false);
    expect(isTripTurn(['Plan a trip to Lisbon in May', text])).toBe(false);
  });

  // Somebody's health comes up late: "I forgot to say". A plan that never hears of it stays as it was, in silence.
  it.each([
    'I forgot to say, my son is allergic to peanuts',
    'my son is allergic to peanuts',
    'I am allergic to shellfish',
    'my son is coeliac',
    'one of us has celiac disease',
    'my daughter carries an EpiPen',
    'I use a wheelchair',
    'my dad is in a wheelchair and can’t climb stairs',
    'my wife is pregnant',
    "I can't eat sesame",
    'he cannot have dairy'
  ])('an allergy, an illness or a wheelchair is about the trip: %s', (text) => {
    expect(isTripTurn([text], ON_BOARD)).toBe(true);
    expect(isTripTurn(['Plan a trip to Lisbon in May', text])).toBe(true);
    expect(isTripTurn([text])).toBe(false);
  });
  it.each(['what is a peanut allergy', 'explain how celiac disease works', 'write an essay about living in a wheelchair'])('asked in general it is not: %s', (text) => {
    expect(isTripTurn([text], ON_BOARD)).toBe(false);
  });

  it('whatever else they say of themselves puts the planner on the table, and nothing about another subject does', () => {
    for (const text of ['my mother gets tired quickly', 'we have a two year old with us', 'I am scared of flying', `I wrote this down for you. ${'We like quiet places and good coffee. '.repeat(12)} Oh, and my son is allergic to peanuts.`]) {
      expect(isTripTurn([text], ON_BOARD) || mayBeTripTurn([text], ON_BOARD), text).toBe(true);
    }
    for (const text of ['explain recursion for my exam', 'what is the capital of France', 'write a poem about my mother', 'fix my python code', 'thanks', 'my tax return is late']) {
      expect(mayBeTripTurn([text], ON_BOARD), text).toBe(false);
    }
  });

  it('the same words mean nothing without a trip', () => {
    for (const text of ['cheaper hotel', 'make it 7 nights', 'add Florence', 'what about June instead', 'make day 2 lighter']) {
      expect(isTripTurn([text]), text).toBe(false);
      expect(isTripTurn(['Explain how transformers work', text]), text).toBe(false);
    }
  });
});

describe('answers', () => {
  const card = 'Here are my answers:\n• Diet: Vegetarian, no eggs\n• Pace: Easy';
  it('a question card belongs to the question it answers', () => {
    expect(isTripTurn(['Plan a trip to Peru', card])).toBe(true);
    expect(isTripTurn([card], ON_BOARD)).toBe(true);
    expect(isTripTurn(['Here are my answers:\n• When do you want to go: March\n• Where are you starting from: Fairfax'])).toBe(true);
    expect(isTripTurn(['Teach me algebra', 'Here are my answers:\n• Level: Beginner\n• Goal: Pass my class'])).toBe(false);
  });
  it.each(['yes', 'just plan it', 'you choose', 'from Fairfax, Virginia', 'in March', '2 adults', 'under $2000', 'late October', 'vegetarian', '5 nights', "I'm flexible"])('"%s" after a trip message carries on', (text) => {
    expect(isTripTurn(['I want to plan a trip to Peru', text])).toBe(true);
    expect(isTripTurn(['How do vaccines work?', text])).toBe(false);
  });
  it('several answers in a row still belong to the trip', () => {
    expect(isTripTurn(['Plan a trip to Peru', 'in March', 'from Fairfax', 'yes'])).toBe(true);
  });
  it('a thank you is only a thank you', () => {
    expect(isTripTurn(['Plan a trip to Peru', 'thanks'])).toBe(false);
  });
});

it('of a very long message the start and the end are read, quickly', () => {
  const pasted = 'the quick brown fox jumps over the lazy dog and then goes to sleep near the river '.repeat(5_000);
  // The time this test itself used: a busy machine does not count.
  const from = process.cpuUsage();
  expect(isTripTurn([pasted, pasted, pasted, pasted], ON_BOARD)).toBe(false);
  expect(process.cpuUsage(from).user / 1000).toBeLessThan(500);
  expect(isTripTurn([`Plan a trip to Lisbon. Here is what my friend wrote:\n${pasted}`])).toBe(true);
  expect(isTripTurn([`${pasted}\nPlan a trip to Lisbon from this.`])).toBe(true);
  expect(isTripTurn([`Summarise this: ${pasted} Plan a trip to Lisbon. ${pasted}`])).toBe(false);
});

describe('what the buttons on a board ask', () => {
  const PRICES = 'Look up the prices of my trip "Lisbon and Porto" again: fares and places to stay. Keep the dates and everything else as they are.';
  const FINISH = 'Finish my trip "Lisbon and Porto". Look again for places to eat. Keep the dates and everything else as they are.';
  const ABOUT = tripInWords(sampleTripBoard(), { start: '2027-06-28', nights: 6 });
  const DAY = 'Change day 3 of my trip "Lisbon and Porto", Wed, Jun 30 in Lisbon: more time by the river. Keep everything else on it as it is.';
  it.each([PRICES, FINISH, DAY])('is about the trip, in its own chat and in a new one: %s', (text) => {
    expect(isTripTurn([text], { tripId: 't' })).toBe(true);
    expect(isTripTurn([`${text}\n\n${ABOUT}`])).toBe(true);
  });
});
