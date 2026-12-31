// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { addDays, deviceOrder, findDate, findTime } from './dates';
import { ingredientAmount, missingFor, noteAt, parseIngredient, parseShopLine, staysAsWritten, stepIngredients, stepTimers } from './kitchen';
import { countdownLeft, habitView, parseHabit, parseLot, positions, tickId } from './life';
import { cleanPayee, monthView, parseAmount, parseQuickBill, parseQuickMoney, recurringCharges, upcomingCharges } from './money';
import { blankData } from './shapes';
import { dueCards, gradeCard, newCard, nextUp, parseQuickDeadline, parseSession, studyWeek } from './study';
import { summarizeDataset } from './summarize';
import { nextStop, parseQuickExpense, parseQuickStop, parseQuickTrip, stayOn, tripGaps, tripMoney } from './trip';
import type { Dataset, MoneyTx, TripData } from './types';

const today = '2026-12-28'; // a Monday

describe('quick words', () => {
  it('turns "12.50 coffee" into an amount, a payee, a category and a day', () => {
    expect(parseQuickMoney('12.50 coffee', { today })).toMatchObject({ amount: -12.5, payee: 'Coffee', category: 'Eating out', date: today });
    expect(parseQuickMoney('groceries $84.20 yesterday', { today })).toMatchObject({ amount: -84.2, category: 'Groceries', date: '2026-12-27' });
    expect(parseQuickMoney('+2500 salary', { today })).toMatchObject({ amount: 2500, category: 'Income' });
    expect(parseQuickMoney('coffee', { today })).toBeNull();
    expect(parseQuickMoney('12.50 cafe strada', { today, rules: [{ id: 'r', match: 'cafe strada', category: 'Fun' }] })!.category).toBe('Fun');
  });
  it('reads bills, deadlines, study time, stops, lots, habits', () => {
    expect(parseQuickBill('rent 1450 on the 1st', today)).toEqual({ payee: 'Rent', amount: 1450, every: 'month', next: '2027-01-01' });
    expect(parseQuickDeadline('Bio essay due Fri 5pm 40%', { today, courses: [{ id: 'c', name: 'Bio 101' }] })).toEqual({ title: 'Bio essay', due: '2027-01-01', time: '17:00', weight: 40 });
    expect(parseQuickDeadline('Bio essay', { today, courses: [] })).toBeNull();
    expect(parseSession('45 bio', [{ id: 'c', name: 'Bio' }])).toEqual({ minutes: 45, label: 'Bio', courseId: 'c' });
    expect(parseSession('1h30 reading', [])).toEqual({ minutes: 90, label: 'Reading' });
    const trip = { ...blankData('trip'), start: '2027-03-05', end: '2027-03-09' };
    expect(parseQuickStop('Day 2 14:00 teamLab at Toyosu', { today, trip })).toMatchObject({ date: '2027-03-06', time: '14:00', place: 'Toyosu', kind: 'see' });
    expect(parseLot('10 AAPL @ 150')).toEqual({ symbol: 'AAPL', shares: 10, costPerShare: 150 });
    expect(parseLot('vti 4.5')).toEqual({ symbol: 'VTI', shares: 4.5 });
    expect(parseHabit('gym three times a week')).toEqual({ name: 'Gym', perWeek: 3 });
    expect(parseHabit('Read daily')).toEqual({ name: 'Read', perWeek: 7 });
  });
  it('finds dates and times the way people write them', () => {
    const on = (t: string) => findDate(t, { today })?.day;
    expect([on('tomorrow'), on('next friday'), on('14 March'), on('Mar 14 2028'), on('3/4'), on('nothing here'), on('may I ask')]).toEqual(['2026-12-29', expect.any(String), '2027-03-14', '2028-03-14', '2027-03-04', undefined, undefined]);
    expect([findTime('at 6pm')?.time, findTime('9:30-11:00')?.endTime, findTime('14:05')?.time, findTime('25 apples')]).toEqual(['18:00', '11:00', '14:05', null]);
  });
  it('reads amounts in both styles', () => {
    expect(['1,234.56', '1.234,56', '(12.00)', '12.00-', '$5', '-\u20ac3,20', 'abc', ''].map((s) => parseAmount(s))).toEqual([1234.56, 1234.56, -12, -12, 5, -3.2, null, null]);
  });
  it('reads an amount with its currency written out, and tells it from the bank\'s own marks', () => {
    expect(['-4.50 USD', '12.50cad', '9 SGD', 'US$12.50', '-C$8', 'A$5.00', 'kr 40', '12.00 DR', '12.00CR', '7.20 D'].map((s) => parseAmount(s))).toEqual([-4.5, 12.5, 9, 12.5, -8, 5, 40, -12, 12, -7.2]);
    const said = (t: string) => { const q = parseQuickMoney(t, { today }); return q && [q.amount, q.payee]; };
    expect([said('12.50 usd coffee'), said('C$30 books'), said('100 sek lunch'), said('2k rent')]).toEqual([[-12.5, 'Coffee'], [-30, 'Books'], [-100, 'Lunch'], [-2000, 'Rent']]);
  });
  it('reads a numeric date after a price, day first with dots, and the device\'s way with slashes', () => {
    const on = (t: string, order?: 'mdy' | 'dmy') => findDate(t, { today, order })?.day;
    expect([on('coffee 4.50 05/12', 'mdy'), on('lunch 12.50 on 05.12.2026', 'mdy'), on('3/4', 'dmy'), on('paid 12.50')]).toEqual(['2027-05-12', '2026-12-05', '2027-04-03', undefined]);
    expect([deviceOrder('en-US'), deviceOrder('en-GB'), deviceOrder('de-DE'), deviceOrder('fr-FR')]).toEqual(['mdy', 'dmy', 'dmy', 'dmy']);
    const parts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValue([{ type: 'day', value: '04' }, { type: 'month', value: '03' }]);
    expect(on('3/4')).toBe('2027-04-03');
    parts.mockRestore();
  });
  it('keeps payee names people would recognise', () => {
    expect(['SQ *BLUE BOTTLE COFFEE OAKLAND CA', 'POS PURCHASE 12/03 TARGET 00012 SAN FRANCISCO CA', 'Netflix.com', "Mum's cafe"].map(cleanPayee)).toEqual(['Blue Bottle Coffee', 'Target', 'Netflix.com', "Mum's cafe"]);
  });
});

const tx = (date: string, amount: number, payee: string, category: string): MoneyTx => ({ id: `${date}${payee}${amount}`, date, amount, payee, category });
describe('money', () => {
  const d = {
    ...blankData('ledger'),
    budgets: [{ id: 'Eating out', category: 'Eating out', limit: 100 }],
    tx: [
      tx('2026-12-03', -40, 'Cafe', 'Eating out'), tx('2026-12-10', -45, 'Bistro', 'Eating out'), tx('2026-12-12', 10, 'Cafe', 'Eating out'), tx('2026-12-05', -15.49, 'Netflix', 'Subscriptions'),
      tx('2026-12-24', 2500, 'Acme', 'Income'), tx('2026-12-24', -500, 'Card payment', 'Transfers'),
      tx('2026-11-05', -15.49, 'Netflix', 'Subscriptions'), tx('2026-10-05', -13.99, 'Netflix', 'Subscriptions'), tx('2026-11-30', -60, 'Shoes', 'Shopping'),
      tx('2026-12-01', -6, 'Kiosk', 'Eating out'), tx('2026-12-02', -31, 'Kiosk', 'Eating out')
    ]
  };
  it('adds up a month without counting transfers or income, and takes refunds off', () => {
    const v = monthView(d, '2026-12', today);
    expect(v.spent).toBeCloseTo(127.49);
    expect(v.income).toBe(2500);
    expect(v.categories[0]).toMatchObject({ category: 'Eating out', spent: 112, limit: 100 });
    expect(v.left).toBeCloseTo(100 - 127.49);
    expect(v.lastMonthByNow).toBeCloseTo(15.49);
    expect(v.daily.reduce((a, b) => a + b, 0)).toBeCloseTo(v.spent);
  });
  it('finds a subscription and its price change, but not a cafe', () => {
    const r = recurringCharges(d, today);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ payee: 'Netflix', amount: 15.49, every: 'month', next: '2027-01-05' });
    expect(upcomingCharges({ ...d, bills: [{ id: 'b', payee: 'Rent', amount: 1450, every: 'month', next: '2026-12-01' }] }, today, 10).map((x) => [x.payee, x.next])).toEqual([['Rent', '2027-01-01'], ['Netflix', '2027-01-05']]);
    expect(recurringCharges({ ...d, notBills: [{ id: 'n', match: 'netflix' }] }, today)).toEqual([]);
  });
  it('summarises for the brief, marked private', () => {
    const s = summarizeDataset({ id: 'x', kind: 'ledger', title: 'Money', rev: 1, updatedAt: '', data: d } as Dataset, 'month', new Date(`${today}T12:00`));
    expect(s).toMatchObject({ private: true, state: 'ok', urgency: 2 });
    expect(s.headline).toContain('over the limit');
    expect(summarizeDataset(null, undefined, new Date()).state).toBe('empty');
  });
});

describe('kitchen', () => {
  it('scales what people can measure and leaves words alone', () => {
    const i = (s: string, k = 1) => ingredientAmount(parseIngredient(s), k);
    expect([i('1 1/2 cups flour', 2), i('\u00bd tsp salt', 3), i('200g rice', 0.75), i('2-3 cloves garlic', 2), i('1 egg', 0.5), i('Salt to taste', 4)]).toEqual(['3 cups', '1\u00bd tsp', '150 g', '4 to 6 cloves', '\u00bd', '']);
    expect(parseIngredient('1 (14 oz) can coconut milk')).toMatchObject({ item: 'coconut milk', unit: 'can', note: '14 oz' });
    expect(parseIngredient('- 2 large eggs, beaten')).toMatchObject({ qty: 2, item: 'large eggs', note: 'beaten' });
  });
  it('offers a timer for each time in a step, using the shorter end of a range', () => {
    expect(stepTimers('Simmer 20 to 25 minutes, then rest for 1 hour.').map((t) => t.label)).toEqual(['20 min', '1 hr']);
    expect(stepTimers('Bake at 200 degrees. Add a second egg.')).toEqual([]);
    expect(stepTimers('Bake for 1 hour 15 minutes')[0].seconds).toBe(4500);
    const ing = ['2 onions', '1 tbsp olive oil', '200 g red lentils'].map(parseIngredient);
    expect(stepIngredients('Fry the onion in the oil.', ing).map((x) => x.item)).toEqual(['onions', 'olive oil']);
  });
  it.each([
    ['1,200 g flour', 1200, 'g', 'flour'], ['1,000 ml water', 1000, 'ml', 'water'], ['1,5 l milk', 1.5, 'l', 'milk'], ['1.200 g flour', 1200, 'g', 'flour'], ['0,250 kg beef', 0.25, 'kg', 'beef'], ['1\u20442 tsp salt', 0.5, 'tsp', 'salt'], ['1 1\u20442 cups milk', 1.5, 'cup', 'milk'],
    ['2-1/2 cups flour', 2.5, 'cup', 'flour'], ['1 and 1/2 cups flour', 1.5, 'cup', 'flour'], ['250g/9oz plain flour', 250, 'g', 'plain flour'], ['1 cup (120 g) flour', 1, 'cup', 'flour'], ['1 cup + 2 tbsp sugar', 1.125, 'cup', 'sugar'], ['1 cup less 2 tbsp flour', 0.875, 'cup', 'flour'], ['2lb 4oz potatoes', 2.25, 'lb', 'potatoes'],
    ['half an onion', 0.5, undefined, 'onion'], ['two eggs', 2, undefined, 'eggs'], ['a dozen eggs', 12, undefined, 'eggs'], ['half cup sugar', 0.5, 'cup', 'sugar'], ['2 or 3 sprigs thyme', 2, 'sprig', 'thyme'], ['1-inch piece ginger', 1, 'piece', 'ginger'], ['Juice of 1 lemon', 1, undefined, 'lemon']
  ])('reads "%s"', (line, qty, unit, item) => {
    const i = parseIngredient(line);
    expect(i.qty).toBeCloseTo(qty as number, 3);
    expect([i.unit, i.item, i.raw]).toEqual([unit, item, line]);
  });
  it('scales an amount that is said twice, and leaves no stale one beside it', () => {
    expect(parseIngredient('1 cup (120 g) flour')).toMatchObject({ also: [{ qty: 120, unit: 'g' }] });
    expect(parseIngredient('1 cup (120 g) flour').note).toBeUndefined();
    const at = (line: string, scale: number) => noteAt(parseIngredient(line), scale);
    expect([at('300 g carrots (about 2 medium)', 1), at('300 g carrots (about 2 medium)', 2)]).toEqual(['about 2 medium', undefined]);
    expect([at('4 fillets of cod (150 g each)', 2), at('1 (14 oz) can tomatoes', 2), at('1 onion, cut into 2 cm pieces', 2)]).toEqual(['150 g each', '14 oz', 'cut into 2 cm pieces']);
    expect(at('1 egg plus 1 yolk', 2)).toBe('plus 1 yolk (not scaled)');
    expect(ingredientAmount(parseIngredient('1 cup + 2 tbsp sugar'))).toBe('1 cup + 2 tbsp');
  });
  it('says so when the amount of a line cannot be read, and takes no number from words that are none', () => {
    expect(staysAsWritten(parseIngredient('scant 1 cup sugar'))).toBe(true);
    for (const line of ['Half and half', 'a little oil', 'a few sprigs mint', 'Salt to taste']) expect([line, parseIngredient(line).qty, staysAsWritten(parseIngredient(line))]).toEqual([line, undefined, false]);
  });
  it.each([
    ['1½ hours', 5400], ['1/2 hour', 1800], ['2 1/2 hours', 9000], ['2-1/2 hours', 9000], ['1 1\u20442 hours', 5400], ['6½ minutes', 390], ['¾ hour', 2700], ['1.5 hours', 5400], ['forty-five minutes', 2700], ['twenty-five minutes', 1500], ['an hour and a half', 5400], ['one and a half hours', 5400],
    ['three quarters of an hour', 2700], ['half an hour', 1800], ['1 to 1½ hours', 3600], ['1 1/2 to 2 hours', 5400], ['45 minutes to 1 hour', 2700], ['90 seconds', 90], ['2 minutes 30 seconds', 150]
  ])('a timer for "%s"', (said, seconds) => {
    expect(stepTimers(`Cook for ${said}.`).map((t) => t.seconds)).toEqual([seconds]);
  });
  it.each(['1 hour 30', 'one hundred and twenty minutes', '1 / 2 hours', '20 minutes per pound', '20 minutes per 500 g', 'a second pan', '48 hours'])('no timer for "%s": a wrong one is worse than none', (said) => {
    expect(stepTimers(`Cook ${said} over it.`)).toEqual([]);
  });
  it('says the time it really runs', () => {
    expect(['90 seconds', '6½ minutes', '1½ hours'].map((t) => stepTimers(t)[0].label)).toEqual(['1 min 30 sec', '6 min 30 sec', '1 hr 30 min']);
    expect(stepTimers('Bake 20 to 25 minutes')[0].most).toBe(1500);
  });
  it('shops only for what is missing', () => {
    const recipe = { id: 'r', title: 'Dal', tags: [], steps: [], ingredients: ['200 g red lentils', '2 onions', 'Salt', '1 onion, sliced'].map(parseIngredient) };
    const k = { ...blankData('kitchen'), shopping: [{ id: 's', item: 'Onion', aisle: 'Produce', done: false }] };
    expect(missingFor(recipe, k)).toEqual([{ item: 'Red lentils', qty: '200 g', aisle: 'Pantry', fromRecipeId: 'r' }]);
    expect(parseShopLine('2 lemons')).toEqual({ item: 'Lemons', qty: '2', aisle: 'Produce' });
  });
});

describe('study', () => {
  it('spaces cards out as they are known and brings missed ones back today', () => {
    let c = newCard('c', 'a', 'b', today);
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) { c = gradeCard(c, 'good', c.due); gaps.push(c.intervalDays); }
    expect(gaps).toEqual([1, 6, 15, 38]);
    const missed = gradeCard(c, 'again', today);
    expect(missed).toMatchObject({ due: today, intervalDays: 0, reps: 0, lapses: 1 });
    expect(missed.ease).toBeLessThan(c.ease);
    expect(dueCards([{ id: 'd', title: 'D', cards: [newCard('new', 'x', 'y', today), missed, c] }], today).map((x) => x.card.id)).toEqual(['c', 'new']);
  });
  it('puts what is due in two days first, then cards, then the rest', () => {
    const s = { ...blankData('study'), deadlines: [{ id: '1', title: 'Essay', due: '2027-01-20', done: false }, { id: '2', title: 'Lab', due: '2026-12-29', done: false }, { id: '3', title: 'Old', due: '2026-12-01', done: true }], decks: [{ id: 'd', title: 'D', cards: [newCard('n', 'x', 'y', today)] }] };
    expect(nextUp(s, today).map((x) => (x.kind === 'deadline' ? x.deadline.title : x.kind))).toEqual(['Lab', 'cards', 'Essay']);
    const w = studyWeek([{ id: 'a', date: '2026-12-27', minutes: 30 }, { id: 'b', date: '2026-12-26', minutes: 20 }, { id: 'c', date: today, minutes: 15 }], today);
    expect([w.total, w.streak]).toEqual([15, 3]);
  });
});

describe('trip, habits, holdings, countdown', () => {
  const trip: TripData = { ...blankData('trip'), start: '2026-12-27', end: '2026-12-30', budget: 1000, stops: [
    { id: 'h', date: '2026-12-27', endDate: '2026-12-29', title: 'Hotel', kind: 'stay', cost: 300, currency: 'USD' }, { id: 'm', date: today, time: '09:00', title: 'Museum', kind: 'see', cost: 20, currency: 'EUR' }, { id: 'd', date: today, time: '19:00', title: 'Dinner', kind: 'food' }
  ], expenses: [{ id: 'e', date: today, label: 'Taxi', amount: 25, kind: 'Getting around' }] };
  it('knows what is next, where tonight is, and never converts another currency', () => {
    expect(nextStop(trip, today, '12:00')?.title).toBe('Dinner');
    expect(stayOn(trip, '2026-12-28')?.title).toBe('Hotel');
    expect(stayOn(trip, '2026-12-29')).toBeNull();
    expect(tripMoney(trip, today)).toMatchObject({ spent: 25, booked: 300, left: 675, other: [{ currency: 'EUR', total: 20 }] });
  });
  it('starts a trip from one line, and says which nights have no stay', () => {
    expect(parseQuickTrip('Lisbon 9 to 14 Jan', today)).toEqual({ destination: 'Lisbon', start: '2027-01-09', end: '2027-01-14' });
    expect(parseQuickTrip('trip to New York Mar 3 - Mar 12', today)).toEqual({ destination: 'New York', start: '2027-03-03', end: '2027-03-12' });
    expect(parseQuickTrip('Tokyo Mar 3-12', today)).toEqual({ destination: 'Tokyo', start: '2027-03-03', end: '2027-03-12' });
    expect([parseQuickTrip('Lisbon', today), parseQuickTrip('9 to 14 Jan', today)]).toEqual([null, null]);
    expect(parseQuickExpense('18.50 dinner yesterday', today)).toEqual({ label: 'Dinner', amount: 18.5, kind: 'Food', date: '2026-12-27' });
    expect(tripGaps(trip)).toEqual({ nights: ['2026-12-29'], emptyDays: ['2026-12-27', '2026-12-29', '2026-12-30'] });
  });
  it('counts weekly streaks by the goal, and this week only once it is met', () => {
    const days = ['2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23', today];
    const d = { ...blankData('habits'), habits: [{ id: 'g', name: 'Gym', perWeek: 2 }], ticks: days.map((date) => ({ id: tickId('g', date), habitId: 'g', date })) };
    expect(habitView(d, d.habits[0], today)).toMatchObject({ today: true, thisWeek: 1, streakWeeks: 2 });
    // The days shown under a habit are the days its count is made of.
    const v = habitView(d, d.habits[0], today);
    expect(v.week).toHaveLength(7);
    expect(v.week.filter((x) => x.done)).toHaveLength(v.thisWeek);
    expect(habitView({ ...d, ticks: [...d.ticks, { id: 'x', habitId: 'g', date: addDays(today, 1) }] }, d.habits[0], today).streakWeeks).toBe(3);
  });
  it('shows a gain only when every share has a cost', () => {
    const lots = [{ id: '1', symbol: 'AAPL', shares: 10, costPerShare: 150 }, { id: '2', symbol: 'VTI', shares: 5 }];
    const p = positions({ currency: 'USD', lots, watch: [] }, { AAPL: { price: 200, changePct: 25 }, VTI: { price: 300 } });
    expect(p.map((x) => [x.symbol, x.value, x.gain, x.dayChange])).toEqual([['AAPL', 2000, 500, 400], ['VTI', 1500, undefined, undefined]]);
    expect(positions({ currency: 'USD', lots, watch: [] }, {}).every((x) => x.value === undefined && x.gain === undefined)).toBe(true);
  });
  it('counts days, then hours, then says how long ago', () => {
    const at = (date: string, time?: string) => { const l = countdownLeft({ date, time }, new Date(`${today}T12:00:00`), today); return `${l.past ? '-' : ''}${l.big} ${l.unit}`.trim(); };
    expect([at('2027-01-28'), at('2026-12-29', '18:30'), at(today, '12:20'), at(today), at('2026-12-27')]).toEqual(['31 days', '30h 30m to go', '20 minutes', 'Today', '-1 day']);
  });
});
