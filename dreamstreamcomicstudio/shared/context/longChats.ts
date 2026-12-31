// Two invented long conversations for the tests of the context modules: every name, number and address is made up.
// Each says in passing what a person would be annoyed to repeat, buried between long answers.

import type { SaidMessage } from './extract.js';

const filler = (topic: string, n: number): string =>
  Array.from({ length: n }, (_, i) => `Here is one more way to look at ${topic}, seen from side ${i % 5} of it. It is a general remark that nobody needs to keep, and it goes on for a while so that the message is long.`).join(' ');

/** A trip, 24 messages. */
export const TRIP_FIRST: SaidMessage[] = [
  { role: 'user', text: 'Hi! I want to plan a trip to Lisbon with my sister Marta. We fly on 14 March 2027 and we have 1,850 euros for everything.' },
  { role: 'assistant', text: `That sounds lovely. ${filler('Lisbon in spring', 12)}` },
  { role: 'user', text: 'Marta is allergic to peanuts, please keep that in mind for every restaurant.' },
  { role: 'assistant', text: `Noted, no peanuts anywhere. ${filler('eating out', 14)}` },
  { role: 'user', text: 'Which area is best to stay in?' },
  { role: 'assistant', text: `Alfama or Baixa.\n\n| Area | Price a night | Walk to the river |\n| --- | --- | --- |\n| Alfama | 95 EUR | 6 minutes |\n| Baixa | 120 EUR | 4 minutes |\n\n${filler('areas', 10)}` },
  { role: 'user', text: "Let's go with Alfama. The place I like is https://stay.example.com/alfama-loft?ref=77 and the host is called Rui Teles." },
  { role: 'assistant', text: `Good choice.\n[Card shown: Hotels: Alfama Loft, price 95, rating 4.7, currency EUR]\n${filler('lofts', 12)}` },
  { role: 'user', text: 'Our flight lands at 14:20, flight number XQ 481. We never want to get up before 9.' },
  { role: 'assistant', text: `Then the first afternoon stays light. ${filler('arrivals', 12)}` },
  { role: 'user', text: 'I still need to book the tram tour. My email for bookings is trips@example.org' },
  { role: 'assistant', text: `The tram tour costs 22 EUR a person and leaves at 10:30. ${filler('trams', 12)}` },
  { role: 'user', text: 'What is the weather like then?', },
  { role: 'assistant', text: `Mild.\n[Card shown: Weather: Lisbon, temperature 17, condition Partly cloudy]\n${filler('weather', 9)}` }
];

export const TRIP_SECOND: SaidMessage[] = [
  { role: 'user', text: "Actually, we can raise everything to 2,300 euros now, Marta got a bonus. The budget for everything changed." },
  { role: 'assistant', text: `Then there is room for Sintra. ${filler('Sintra', 12)}` },
  { role: 'user', text: "We'll take the day trip to Sintra on 17 March, with the guide Ines Prado." },
  { role: 'assistant', text: `Done in the plan. Entry to the palace is 14 EUR, see https://palace.example.com/tickets. ${filler('palaces', 12)}` },
  { role: 'user', text: 'Please write the plan in short bullet points, no tables.' },
  { role: 'assistant', text: `Short bullet points from now on. ${filler('bullet points', 12)}` },
  { role: 'user', text: 'Can you show me three fado places?' },
  { role: 'assistant', text: `Three small ones, all with a menu without peanuts. ${filler('fado', 12)} Shall I put one on the second evening?` }
];

/** What must still be there after both rounds: each is something the person said, or a card showed. */
export const TRIP_MUST: readonly RegExp[] = [
  /Lisbon/, /Marta/, /14 March 2027|2027-03-14/, /2,?300/, /allergic to peanuts|peanut allergy/i, /Alfama/, /https:\/\/stay\.example\.com\/alfama-loft\?ref=77/,
  /Rui Teles/, /14:20/, /XQ 481/, /before 9/, /tram tour/, /trips@example\.org/, /Sintra/, /17 March/, /Ines Prado/, /bullet points/, /no tables/,
  /Alfama Loft/, /4\.7/
];

/** Building an app, 16 messages, for a second kind of talk: code, versions and rules. */
export const APP_FIRST: SaidMessage[] = [
  { role: 'user', text: 'I am building an app called Tidewatch for harbour masters. It must work offline and the text has to be in Danish and English.' },
  { role: 'assistant', text: `Start with the data.\n\n\`\`\`ts\nexport const MAX_BERTHS = 240;\nexport type Berth = { id: string };\n\`\`\`\n\n${filler('offline apps', 14)}` },
  { role: 'user', text: 'We decided on SQLite, version 3.46, and never store passenger names.' },
  { role: 'assistant', text: `SQLite it is. ${filler('databases', 14)}` },
  { role: 'user', text: 'The sensor sends a reading every 15 minutes to https://api.example.net/v2/tides and the limit is 4 metres.' },
  { role: 'assistant', text: `Then a queue of readings is enough. ${filler('queues', 14)}` },
  { role: 'user', text: 'Not sure yet whether we need user accounts.' },
  { role: 'assistant', text: `You can add accounts later. ${filler('accounts', 14)}` }
];
export const APP_SECOND: SaidMessage[] = [
  { role: 'user', text: 'My colleague Sofie Lund will test it from 3 May, her phone is a Pixel 9.' },
  { role: 'assistant', text: `Give her a test build. ${filler('testing', 14)}` },
  { role: 'user', text: 'Make sure the alarm is louder than 70 decibels and use blue, not red.' },
  { role: 'assistant', text: `Blue and loud. ${filler('alarms', 14)}` },
  { role: 'user', text: "Let's switch the limit to 3.5 metres instead of 4 metres." },
  { role: 'assistant', text: `The limit is 3.5 metres now. ${filler('limits', 14)}` }
];
export const APP_MUST: readonly RegExp[] = [
  /Tidewatch/, /offline/, /Danish/, /SQLite/, /3\.46/, /never store passenger names/i, /15 minutes/, /https:\/\/api\.example\.net\/v2\/tides/, /3\.5 metres/,
  /user accounts/, /Sofie Lund/, /3 May/, /Pixel 9/, /70 decibels/, /blue, not red/
];
