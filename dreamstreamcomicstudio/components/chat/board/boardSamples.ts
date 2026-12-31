// Rows for the component gallery only. They live in that page's memory and are never saved or shown on a board.
import type { EmailMessage } from '../../../apiTypes';
import type { Quote } from '../../../shared/board/data/life';
import { addDays, addMonths, dayOf, monthOf, weekStart } from '../../../shared/board/data/dates';
import { categorize } from '../../../shared/board/data/money';
import { parseIngredient, parseShopLine } from '../../../shared/board/data/kitchen';
import { newCard } from '../../../shared/board/data/study';
import { tickId } from '../../../shared/board/data/life';
import { blankData } from '../../../shared/board/data/shapes';
import type { DatasetKind, DatasetShapes, MoneyTx } from '../../../shared/board/data/types';

let n = 0;
const id = (p: string) => `${p}${++n}`;

export const sampleData = (now: Date): DatasetShapes => {
  const today = dayOf(now);
  const month = monthOf(today);
  const on = (m: string, d: number) => `${m}-${String(d).padStart(2, '0')}`;
  const spend: [number, number, string][] = [
    [1, 1450, 'Rent'], [2, 62.4, 'Corner Market'], [3, 4.75, 'Blue Door Coffee'], [4, 18.2, 'Noodle House'], [5, 15.49, 'Netflix'], [6, 41.1, 'City Transit'], [8, 88.05, 'Corner Market'], [9, 5.25, 'Blue Door Coffee'],
    [11, 64, 'Bistro Ana'], [12, 72.3, 'Northside Power'], [13, 35, 'Cinema Lux'], [14, 54.9, 'Corner Market'], [16, 11.99, 'Spotify'], [17, 120, 'Harbour Shoes'], [19, 4.75, 'Blue Door Coffee'], [20, 23.5, 'Pharmacy Plus'], [22, 97.4, 'Corner Market'], [24, 48, 'Bistro Ana'], [26, 31.2, 'City Transit'], [27, 14.9, 'Noodle House']
  ];
  const tx: MoneyTx[] = [0, -1, -2].flatMap((k) => {
    const m = addMonths(month, k);
    return [
      ...spend.map(([d, a, payee]) => ({ id: id('t'), date: on(m, /Rent|Netflix|Spotify|Power/.test(payee) ? d : Math.max(1, Math.min(28, d + ((d * k * 5) % 7)))), amount: -Math.round(a * (payee === 'Netflix' && k < -1 ? 0.9 : /Rent|Netflix|Spotify/.test(payee) ? 1 : 1 + ((d * 7 + k * 5) % 9) / 40) * 100) / 100, payee, category: categorize(payee, -a) })),
      { id: id('t'), date: on(m, 25), amount: 2900, payee: 'Payroll', category: 'Income' }
    ];
  }).filter((t) => t.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const start = addDays(today, -1);
  const mon = weekStart(today);
  const recipe = {
    id: 'dal', title: 'Weeknight red lentil dal', servings: 4, minutes: 35, tags: ['Dinner'],
    ingredients: ['1 1/2 cups red lentils, rinsed', '2 tbsp ghee', '1 onion, finely chopped', '4 cloves garlic, sliced', '1 tbsp ginger, grated', '1 tsp ground cumin', '1/2 tsp turmeric', '1 (14 oz) can chopped tomatoes', '3 cups water', '1 lemon', '1 handful coriander', 'Salt to taste'].map(parseIngredient),
    steps: ['Rinse the lentils until the water runs clear, then leave them to drain.', 'Melt the ghee in a wide pan. Cook the onion for 8 minutes, until it is soft and starting to brown.', 'Add the garlic, ginger, cumin and turmeric and stir for 1 minute.', 'Pour in the tomatoes, lentils and water. Simmer for 20 to 25 minutes, stirring now and then.', 'Take it off the heat, squeeze in the lemon, salt it, and leave it to stand for 5 minutes. Scatter over the coriander.']
  };
  const shop = (s: string, done = false) => ({ id: id('s'), done, ...parseShopLine(s)! });
  const walk = { id: 'walk', name: 'Walk', perWeek: 5 };
  const read = { id: 'read', name: 'Read 20 pages', perWeek: 7 };
  const gym = { id: 'gym', name: 'Gym', perWeek: 3 };
  const ticks = Array.from({ length: 30 }, (_, i) => addDays(today, -i)).flatMap((date, i) => [walk, read, gym].filter((h, k) => (h === gym ? i % 7 === 1 || i % 7 === 3 || i % 7 === 5 : (i * 3 + k) % 7 !== 2) && !(i === 0 && h !== walk)).map((h) => ({ id: tickId(h.id, date), habitId: h.id, date })));
  return {
    // A trip board shows itself with a sample trip of its own (ComponentGallery, `trip_board`).
    tripboard: blankData('tripboard', 'USD'),
    // The shelf, the things checked for recalls and the medicines have no tile here; their cards bring samples of their own.
    reading: blankData('reading', 'USD'),
    belongings: blankData('belongings', 'USD'),
    driving: blankData('driving', 'USD'),
    medicines: blankData('medicines', 'USD'),
    games: blankData('games', 'USD'),
    ledger: { ...blankData('ledger', 'USD'), tx, budgets: [{ id: '*', category: '*', limit: 2600 }, { id: 'Eating out', category: 'Eating out', limit: 180 }, { id: 'Groceries', category: 'Groceries', limit: 320 }], bills: [{ id: 'b1', payee: 'Home insurance', amount: 41.5, every: 'month', next: addDays(today, 6) }] },
    trip: {
      ...blankData('trip', 'USD'), destination: 'Lisbon', country: 'Portugal', start, end: addDays(start, 4), localCurrency: 'EUR', budget: 1800,
      stops: [
        { id: 'f1', date: start, time: '08:35', endTime: '20:10', title: 'Flight TP 202 to Lisbon', kind: 'flight', ref: 'K3JH7Q, seat 22A', cost: 540 },
        { id: 'h1', date: start, endDate: addDays(start, 4), time: '21:30', title: 'Casa do Largo', kind: 'stay', ref: '88213470', cost: 612, place: 'Alfama' },
        { id: 'a1', date: today, time: '09:30', title: 'Tram 28 up to Graca', kind: 'train' }, { id: 'a2', date: today, time: '13:00', title: 'Lunch at the market hall', kind: 'food', place: 'Cais do Sodre' },
        { id: 'a3', date: today, time: '16:00', title: 'Castle walls', kind: 'see', outdoors: true, ref: 'QX-4471' }, { id: 'a4', date: today, time: '23:15', title: 'Fado night', kind: 'see', place: 'Mouraria' },
        { id: 'b1', date: addDays(start, 2), time: '08:40', title: 'Train to Sintra', kind: 'train' }, { id: 'b2', date: addDays(start, 2), time: '10:30', title: 'Pena Palace', kind: 'see', outdoors: true, ref: 'PN88213' },
        { id: 'c1', date: addDays(start, 4), time: '12:20', title: 'Flight TP 203 home', kind: 'flight', ref: 'K3JH7Q, seat 21C' }
      ],
      packing: [['Passport', 'Documents', true], ['Plug adapter', 'Tech', true], ['Phone charger', 'Tech', false], ['Walking shoes', 'Clothes', true], ['Rain jacket', 'Clothes', false], ['Sunscreen', 'Toiletries', false], ['Medicine', 'Toiletries', true]].map(([text, group, done]) => ({ id: id('p'), text: text as string, group: group as string, done: done as boolean })),
      expenses: [{ id: id('e'), date: start, label: 'Airport taxi', amount: 22, kind: 'Getting around' }, { id: id('e'), date: start, label: 'Late dinner', amount: 34.5, kind: 'Food' }, { id: id('e'), date: today, label: 'Pastries and coffee', amount: 7.2, kind: 'Food' }]
    },
    kitchen: {
      recipes: [recipe, { id: 'soup', title: 'Tomato soup', servings: 2, minutes: 25, tags: [], ingredients: ['800 g tomatoes', '1 onion', '500 ml vegetable stock'].map(parseIngredient), steps: ['Roast the tomatoes and onion for 20 minutes.', 'Blend with the stock and warm through.'] }],
      plan: [...(mon < today ? [{ id: id('m'), date: mon, meal: 'dinner' as const, recipeId: 'soup' }] : []), { id: id('m'), date: today, meal: 'dinner', recipeId: 'dal' }, { id: id('m'), date: addDays(today, 1), meal: 'dinner', text: 'Leftovers' }, { id: id('m'), date: addDays(mon, 4), meal: 'dinner', text: 'Out with Mia' }],
      shopping: [shop('2 lemons'), shop('Coriander'), shop('400 g red lentils'), shop('Ghee'), shop('Oat milk', true), shop('Sourdough'), shop('6 eggs'), shop('Kitchen roll')]
    },
    study: {
      courses: [{ id: 'bio', name: 'Biology', exam: addDays(today, 19) }, { id: 'his', name: 'History' }],
      deadlines: [{ id: id('d'), title: 'Lab report: enzymes', due: addDays(today, 1), time: '17:00', courseId: 'bio', weight: 15, done: false }, { id: id('d'), title: 'Essay draft', due: addDays(today, 5), courseId: 'his', weight: 20, done: false }, { id: id('d'), title: 'Problem set 4', due: addDays(today, 9), courseId: 'bio', weight: 5, done: false }, { id: id('d'), title: 'Reading log', due: addDays(today, -3), courseId: 'his', done: true }],
      decks: [{ id: 'k1', title: 'Cell biology', courseId: 'bio', cards: [['What does the mitochondrion do?', 'It makes ATP, the energy the cell runs on.'], ['Osmosis', 'Water moving across a membrane towards the side with more solute.'], ['Mitosis or meiosis: which makes gametes?', 'Meiosis.'], ['What is an enzyme?', 'A protein that speeds up a reaction without being used up.']].map(([f, b], i) => ({ ...newCard(`c${i}`, f, b, today), ...(i === 3 ? { reps: 4, intervalDays: 24, due: addDays(today, 11) } : i === 1 ? { reps: 2, intervalDays: 6 } : {}) })) }],
      sessions: [[0, 25], [1, 60], [2, 45], [3, 0], [4, 90], [5, 30]].filter(([, m]) => m).map(([d, minutes]) => ({ id: id('x'), date: addDays(today, -d), minutes, courseId: 'bio' })), weeklyGoalMinutes: 300
    },
    holdings: { currency: 'USD', lots: [{ id: 'l1', symbol: 'AAPL', name: 'Apple', shares: 10, costPerShare: 150 }, { id: 'l2', symbol: 'VTI', name: 'Vanguard Total Stock Market', shares: 14.5, costPerShare: 222.2 }, { id: 'l3', symbol: 'MSFT', name: 'Microsoft', shares: 3 }], watch: [] },
    habits: { habits: [walk, read, gym], ticks, measures: [{ id: 'w', name: 'Sleep', unit: 'h', goal: 8 }], points: Array.from({ length: 12 }, (_, i) => ({ id: id('q'), measureId: 'w', date: addDays(today, -11 + i), value: Math.round((7 + Math.sin(i * 1.3) * 0.8) * 10) / 10 })) },
    pad: {
      notes: [{ id: 'n1', text: 'Ideas for the kitchen\nOpen shelf above the sink. Ask Tom about the old tiles.\nMeasure the window before Saturday.' }, { id: 'n2', text: 'Books: The Overstory, Piranesi' }],
      checklist: [{ id: id('k'), text: 'Book the dentist', done: false, due: today }, { id: id('k'), text: 'Send Mia the photos', done: false }, { id: id('k'), text: 'Renew the library card', done: false, due: addDays(today, 4) }, { id: id('k'), text: 'Water the plants', done: true }],
      countdowns: [{ id: id('q'), title: 'Mum\u2019s birthday', date: addDays(today, 23) }, { id: id('q'), title: 'Marathon', date: addDays(today, 96), time: '09:00' }]
    }
  };
};
export const SAMPLE_KINDS: readonly DatasetKind[] = ['ledger', 'trip', 'holdings', 'kitchen', 'study', 'habits', 'pad'];

const mail = (now: Date, hours: number, m: Pick<EmailMessage, 'subject' | 'snippet'> & { name: string; email: string } & Partial<EmailMessage>): EmailMessage => {
  const { name, email, ...rest } = m;
  const key = email + hours;
  return { id: key, threadId: key, url: 'https://mail.google.com/', from: { name, email }, date: new Date(now.getTime() - hours * 3_600_000).toISOString(), unread: true, category: 'primary', ...rest };
};
export const sampleMails = (now: Date): { mails: EmailMessage[]; me: string[] } => ({
  me: ['you@example.com'],
  mails: [
    mail(now, 2, { name: 'Priya Shah', email: 'priya@example.com', subject: 'Slides for tomorrow?', snippet: 'Could you send me your three slides by tomorrow noon so I can put the deck together?' }),
    mail(now, 5, { name: 'Northside Power', email: 'billing@example.com', subject: 'Payment due on Friday', snippet: 'Your December bill of $72.30 is due by Friday.' }),
    mail(now, 9, { name: 'Tom Okafor', email: 'tom@example.com', subject: 'Re: Old tiles', snippet: 'I still have a box of them. Do you want to come and look at the weekend?' }),
    mail(now, 26, { name: 'Example Air', email: 'no-reply@example.net', subject: 'Check-in is open for Lisbon', snippet: 'Choose your seat and get your boarding pass.' }),
    mail(now, 30, { name: 'Shop', email: 'news@example.org', subject: '30% off everything', snippet: 'Limited time. Unsubscribe any time.' }),
    mail(now, 52, { name: 'Dentist', email: 'desk@example.com', subject: 'Please confirm your visit', snippet: 'Please confirm that you can come on Tuesday at 10:30.', unread: false })
  ]
});
export const SAMPLE_QUOTES: Record<string, Quote> = { AAPL: { price: 214.3, changePct: 0.8, currency: 'USD' }, VTI: { price: 291.12, changePct: 0.3, currency: 'USD' }, MSFT: { price: 441.8, changePct: -0.6, currency: 'USD' }, KO: { price: 63.2, changePct: 0.1, currency: 'USD' } };
