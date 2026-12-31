// What the chat model fills in when it calls plan_trip: only what the person said or plainly wants. No prices, no
// times, no place names of its own beyond the destinations; the specialists find those.

export const PLAN_TRIP_TOOL_NAME = 'plan_trip';

const text = (description: string) => ({ type: 'string', description });
const list = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

export const PLAN_TRIP_PARAMETERS = {
  type: 'object',
  properties: {
    stops: list('Where they go, one place per entry, in travel order, each with its country: ["Cusco, Peru", "Aguas Calientes, Peru"]. Split "Cusco & Machu Picchu" into two. When they named only a country or region, choose the places that fit their wishes best. Always the usual English name of the place, whatever language or spelling they used ("portgal", "München", "京都").'),
    nightsPerStop: { type: 'array', items: { type: 'number' }, description: 'Nights at each stop, same order, when they said or it is clear.' },
    from: text('Where they start, as they said it ("Fairfax, Virginia"). Leave out if unknown: their own location is used and said out loud.'),
    start: text('First day, YYYY-MM-DD, only when they gave an exact date, in any language: "del 3 al 10 de mayo" is start 3 May and nights 7. A day without a year is the next one to come.'),
    month: text('YYYY-MM when they named a month but no day ("im Mai", "5月", "अगले महीने": count from today).'),
    windowFrom: text('YYYY-MM-DD, first day they could go, when they are flexible.'),
    windowTo: text('YYYY-MM-DD, last day they must be back, when they are flexible.'),
    nights: { type: 'number', description: 'Nights away in total. "A 5 day trip" is 4 nights.' },
    adults: { type: 'number' },
    children: { type: 'number' },
    childAges: { type: 'array', items: { type: 'number' }, description: 'How old each child is, in whole years from 0 to 17, only when they said it: "two kids, 4 and 9" is [4, 9], a baby under one is 0. Never ask for it before planning.' },
    passports: list('Countries that gave them the passports they travel with, in English, only when they said so or you remember it: "Indian passport, US green card" is ["India"]. Entry rules go by this, not by where they live.'),
    budget: {
      type: 'object',
      description: 'Only what they said.',
      properties: { amount: { type: 'number' }, currency: text('ISO code'), per: { type: 'string', enum: ['person', 'group'] } },
      required: ['amount']
    },
    diet: {
      type: 'array',
      items: { type: 'string', enum: ['vegetarian', 'vegan', 'eggless', 'pescatarian', 'halal', 'kosher', 'jain', 'gluten-free', 'dairy-free', 'nut-free'] },
      description: 'Every food rule they mentioned, in this chat or in what you remember of them. "No eggs" is eggless.'
    },
    dietNote: text('Their own words about food, short: "no eggs, dairy is fine".'),
    pace: { type: 'string', enum: ['easy', 'steady', 'full'], description: 'easy: old legs, small children, rest. full: they want to see everything.' },
    interests: list('What they like, in one to three words each. A need for the body goes here too, in English: "wheelchair access", "step-free", "quiet".'),
    mustDo: list('Things they said they want to do or see.'),
    avoid: list('Things they said they do not want.'),
    prefer: { type: 'array', items: { type: 'string', enum: ['flight', 'train', 'bus', 'shuttle', 'taxi', 'rideshare', 'car', 'ferry'] }, description: 'Ways of travelling they asked for.' },
    refuse: { type: 'array', items: { type: 'string', enum: ['flight', 'train', 'bus', 'shuttle', 'taxi', 'rideshare', 'car', 'ferry'] }, description: 'Ways of travelling they ruled out.' },
    homeCurrency: text('ISO code of the money they think in.')
  },
  required: ['stops']
} as const;
