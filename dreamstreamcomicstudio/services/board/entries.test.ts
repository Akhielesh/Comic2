// @vitest-environment jsdom
// Words that write something down in the person's own data: the whole of it lands on this device, the receipt
// names it, and none of it is sent anywhere.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, BoardTile } from '../../shared/board/types';
import type { DatasetKind, DatasetShapes } from '../../shared/board/data/types';
import { addDays, dayOf, findDate } from '../../shared/board/data/dates';
import { personalTile } from '../../shared/board/tileKinds';

const planDashboard = vi.fn();
vi.mock('../chatApi', () => ({ planDashboard: (...a: unknown[]) => planDashboard(...a) }));

import { createDashboard, getDashboard, listDashboards, updateDashboard } from '../customDashboards';
import { undoChange, boardHistory } from './commit';
import { createDataset, listDatasets, loadDatasets, patchDataset, resetDatasetsForTests, settleDatasets } from './datasets';
import { memoryStorage } from './datasetStorage';
import { runCommand, runOption, type CommandResult } from './runCommand';
import { plantBoard } from './seeds';

const today = dayOf(new Date());
const news: BoardTile = { id: 'news', tool: 'get_news', args: { topic: 'top' }, label: 'Top headlines', density: 'compact' };
const desk = (...own: ReturnType<typeof personalTile>[]): Board => createDashboard('Desk', '⚡', [news, ...own.map((t, i) => ({ ...t, id: `own${i}` }))]);
const now = (b: Board) => getDashboard(b.id)!;
const run = (text: string, b: Board | null) => runCommand(text, { board: b, summaries: {} });
const data = <K extends DatasetKind>(kind: K): DatasetShapes[K] | undefined => listDatasets(kind)[0]?.data as DatasetShapes[K] | undefined;
const mine = (b: Board) => now(b).tiles.filter((t) => t.tool.startsWith('my_')).map((t) => [t.tool, t.view, t.args, t.label]);
const receipt = (r: CommandResult) => ('receipt' in r ? r.receipt : JSON.stringify(r));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  planDashboard.mockReset();
  resetDatasetsForTests();
  await loadDatasets();
});

describe('a row said to the board bar', () => {
  it('a holding keeps its shares and its price', async () => {
    const b = desk();
    expect(receipt(await run('add 10 AAPL at 150 to my holdings', b))).toBe('Added 10 AAPL at 150 to My holdings');
    expect(data('holdings')!.lots).toMatchObject([{ symbol: 'AAPL', shares: 10, costPerShare: 150 }]);
    expect(mine(b)).toEqual([['my_holdings', 'summary', {}, 'My holdings']]);
    // Said again with another symbol, it goes in the same tile.
    expect(receipt(await run('bought 5 shares of Microsoft at $402.50 and 2 NVDA', b))).toBe('Added 5 MSFT at 402.5 and 2 NVDA to My holdings');
    expect(data('holdings')!.lots.map((l) => [l.symbol, l.shares, l.costPerShare])).toEqual([['AAPL', 10, 150], ['MSFT', 5, 402.5], ['NVDA', 2, undefined]]);
    expect(mine(b)).toHaveLength(1);
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('spending keeps its amount, place, day and currency', async () => {
    const b = desk();
    expect(receipt(await run('add 42 euros at the clinic to my spending', b))).toBe('Added Clinic, €42.00 to Spending this month');
    expect(data('ledger')).toMatchObject({ currency: 'EUR', tx: [{ amount: -42, payee: 'Clinic', category: 'Health', date: today }] });
    await run('spent 12.50 on coffee yesterday', b);
    expect(data('ledger')!.tx[0]).toMatchObject({ amount: -12.5, payee: 'Coffee', date: addDays(today, -1) });
    await run('add 2500 salary to my income', b);
    expect(data('ledger')!.tx[0]).toMatchObject({ amount: 2500, category: 'Income' });
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('a bill keeps its name, amount and date', async () => {
    const b = desk();
    const next = findDate('3 March', { today })!.day;
    expect(receipt(await run('add a dentist bill of 90 euros on 3 March', b))).toMatch(/^Added Dentist, €90.00 monthly, next .*3.* to Upcoming bills$/);
    expect(data('ledger')!.bills).toMatchObject([{ payee: 'Dentist', amount: 90, every: 'month', next }]);
    await run('add Netflix 15.49 yearly to my subscriptions', b);
    expect(data('ledger')!.bills[1]).toMatchObject({ payee: 'Netflix', amount: 15.49, every: 'year' });
    expect(mine(b).map((t) => t[1])).toEqual(['upcoming']);
  });

  it('a date said after the list still counts', async () => {
    await run('add dentist 90 euros to my bills on 3 March', desk());
    expect(data('ledger')!.bills).toMatchObject([{ payee: 'Dentist', amount: 90, next: findDate('3 March', { today })!.day }]);
  });

  it('a limit for the month is the limit', async () => {
    const b = desk();
    expect(receipt(await run('set my monthly budget to 2000 euros', b))).toBe('Set the monthly limit to €2,000 on Spending this month');
    expect(data('ledger')).toMatchObject({ currency: 'EUR', budgets: [{ category: '*', limit: 2000 }] });
  });

  it.each<[string, DatasetKind, unknown, string]>([
    ['add eggs and 2 lemons to my shopping list', 'kitchen', { shopping: [{ item: 'Eggs' }, { item: 'Lemons', qty: '2' }] }, 'Added Eggs and 2 Lemons to Shopping list'],
    ['add milk to the shopping list on this board', 'kitchen', { shopping: [{ item: 'Milk' }] }, 'Added Milk to Shopping list'],
    ['add gym 29.99 a month', 'ledger', { bills: [{ payee: 'Gym', amount: 29.99, every: 'month' }] }, 'Added Gym, $29.99 monthly, next today to Upcoming bills'],
    ['add my grocery budget of 300', 'ledger', { budgets: [{ category: 'Groceries', limit: 300 }] }, 'Set the monthly limit for Groceries to $300.00 on Spending by category'],
    ['put milk on the shopping list', 'kitchen', { shopping: [{ item: 'Milk' }] }, 'Added Milk to Shopping list'],
    ['add a shopping list with eggs, milk and bread', 'kitchen', { shopping: [{ item: 'Eggs' }, { item: 'Milk' }, { item: 'Bread' }] }, 'Added Eggs, Milk and Bread to Shopping list'],
    ['add tacos tomorrow to my meal plan', 'kitchen', { plan: [{ text: 'Tacos', meal: 'dinner', date: addDays(today, 1) }] }, 'Added Tacos, dinner tomorrow to Meals this week'],
    ['add call the plumber tomorrow to my checklist', 'pad', { checklist: [{ text: 'Call the plumber', due: addDays(today, 1), done: false }] }, 'Added Call the plumber, tomorrow to Checklist'],
    ['add a task: call Ana and pay rent', 'pad', { checklist: [{ text: 'Call Ana and pay rent' }] }, 'Added Call Ana and pay rent to Checklist'],
    ['add a gym habit 3x a week', 'habits', { habits: [{ name: 'Gym', perWeek: 3 }] }, 'Added Gym, 3 times a week to Habits today'],
    ['log my weight 81.5 kg', 'habits', { measures: [{ name: 'Weight', unit: 'kg' }], points: [{ value: 81.5, date: today }] }, 'Added Weight 81.5 kg to Measure'],
    ['add a deadline: Bio essay tomorrow 20%', 'study', { deadlines: [{ title: 'Bio essay', due: addDays(today, 1), weight: 20 }] }, 'Added Bio essay, due tomorrow, 20% to Deadlines'],
    ['add a flashcard: mitosis = cell division', 'study', { decks: [{ cards: [{ front: 'mitosis', back: 'cell division' }] }] }, 'Added a card, mitosis to Flashcards'],
    ['add sunscreen to my packing list', 'trip', { packing: [{ text: 'Sunscreen', group: 'Toiletries' }] }, 'Added Sunscreen to Packing list']
  ])('%s', async (text, kind, want, said) => {
    const b = desk();
    const res = await run(text, b);
    expect(data(kind)).toMatchObject(want as object);
    expect(receipt(res)).toBe(said);
    expect(mine(b)).toHaveLength(1);
    expect(mine(b)[0][2]).toEqual({});
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('a countdown needs a day, and keeps its time', async () => {
    const b = desk();
    await run('add a countdown to my exam on March 14 at 9am', b);
    expect(data('pad')!.countdowns).toMatchObject([{ title: 'My exam', date: expect.stringMatching(/-03-14$/), time: '09:00' }]);
    await run('countdown to Christmas', b);
    expect(data('pad')!.countdowns[1]).toMatchObject({ title: 'Christmas', date: expect.stringMatching(/-12-25$/) });
  });

  it('a note is every word of it', async () => {
    const b = desk();
    const long = `call Ana, remove gold and add wine; then unlock it. ${'and more '.repeat(70)}Thanks!`;
    const res = await run(`Please add a note: ${long}`, b);
    expect(data('pad')!.notes.map((n) => n.text)).toEqual([long]);
    expect(mine(b)).toEqual([['my_pad', 'note', {}, 'Note']]);
    const tile = now(b).tiles[1].id;
    expect(res).toMatchObject({ kind: 'applied', touchedTileIds: [tile], notes: { [tile]: data('pad')!.notes[0].id } });
    // The tile holds pages, so the next one goes in the same place and is the one it opens on.
    expect(await run('write down: the wifi is on the fridge', b)).toMatchObject({ kind: 'applied', touchedTileIds: [tile], notes: { [tile]: data('pad')!.notes[1].id } });
    expect(data('pad')!.notes[1].text).toBe('the wifi is on the fridge');
    expect(mine(b)).toHaveLength(1);
  });

  it.each([
    ['add note buy milk', 'buy milk'],
    ['add a note my doctor said to rest', 'my doctor said to rest'],
    ['leave me a sticky note milk', 'milk']
  ])('a note needs no colon: %s', async (text, words) => {
    const b = desk();
    expect(receipt(await run(text, b))).toBe(`Added \u201c${words}\u201d to Note`);
    expect(data('pad')!.notes.map((n) => n.text)).toEqual([words]);
    expect(planDashboard).not.toHaveBeenCalled();
  });
  it.each(['add a note here', 'add a note tile', 'add a note below gold', 'add a note pad'])('an empty note is still an empty note: %s', async (text) => {
    expect(receipt(await run(text, desk()))).toBe('Added Note');
    expect(data('pad')).toBeUndefined();
  });

  it.each([
    ['bought 3 books for 45', { amount: -45, payee: '3 books' }, 'Added 3 books, $45.00 to Spending this month'],
    ['bought 2 coffees for 8 dollars', { amount: -8, payee: '2 coffees' }, 'Added 2 coffees, $8.00 to Spending this month'],
    ['dinner was 42.50', { amount: -42.5, payee: 'Dinner' }, 'Added Dinner, $42.50 to Spending this month'],
    ['spent 1200.50 on rent', { amount: -1200.5, payee: 'Rent' }, 'Added Rent, $1,200.50 to Spending this month']
  ])('the amount saved and said is the price: %s', async (text, want, said) => {
    expect(receipt(await run(text, desk()))).toBe(said);
    expect(data('ledger')!.tx).toMatchObject([want]);
  });

  it.each(['I earn 2500 a month', 'we save 500 euros a month', 'my savings are 5000 euros', 'my salary is $81000'])('what somebody has or earns is not spending or a bill: %s', async (text) => {
    expect(await run(text, desk())).toMatchObject({ kind: 'clarify' });
    expect(listDatasets()).toEqual([]);
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('says so when it is there already', async () => {
    const b = desk();
    await run('add eggs to my shopping list', b);
    expect(await run('add eggs to my shopping list', b)).toMatchObject({ kind: 'answer', text: 'Eggs is already on Shopping list.' });
    expect(receipt(await run('add eggs and milk to my shopping list', b))).toBe('Added Milk to Shopping list. Eggs is already there');
    expect(data('kitchen')!.shopping).toHaveLength(2);
  });

  it('does the rest of the sentence too, with one Undo for all of it', async () => {
    const b = desk();
    expect(receipt(await run('add gold, add 10 AAPL at 150 to my holdings and add a note: sell in May and go away', b))).toBe('Added Gold. Added 10 AAPL at 150 to My holdings. Added “sell in May and go away” to Note');
    expect(now(b).tiles.map((t) => t.label)).toEqual(['Top headlines', 'Gold', 'My holdings', 'Note']);
    expect(boardHistory(b.id)).toHaveLength(1);
    expect(receipt(await run('undo', b))).toMatch(/^Undid: Added Gold/);
    expect(now(b).tiles.map((t) => t.label)).toEqual(['Top headlines']);
    expect([data('holdings')!.lots, data('pad')!.notes]).toEqual([[], []]);
  });

  it('sends each thing to the list it was said for', async () => {
    const b = desk();
    await run('add eggs and milk to my shopping list and sunscreen to my packing list', b);
    expect(data('kitchen')!.shopping.map((s) => s.item)).toEqual(['Eggs', 'Milk']);
    expect(data('trip')!.packing.map((s) => s.text)).toEqual(['Sunscreen']);
  });

  it('names what it did not understand and keeps it on the device', async () => {
    const b = desk();
    const res = await run('add 10 AAPL at 150 to my holdings and make it all sparkle', b);
    expect(res).toMatchObject({ kind: 'applied', dropped: [{ label: 'make it all sparkle' }] });
    expect(data('holdings')!.lots).toHaveLength(1);
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('starts the first board, and the board is not named after what was said', async () => {
    const res = await run('add a note: my salary is 81000', null);
    if (res.kind !== 'created') throw new Error(JSON.stringify(res));
    expect(getDashboard(res.boardId)).toMatchObject({ name: 'Note', tiles: [{ tool: 'my_pad', label: 'Note', args: {} }] });
    expect(data('pad')!.notes[0].text).toBe('my salary is 81000');
    expect(res.notes).toEqual({ [getDashboard(res.boardId)!.tiles[0].id]: data('pad')!.notes[0].id });
  });

  it('is never written a second time when the board is next opened', async () => {
    const b = desk();
    await run('add a note: buy milk', b);
    plantBoard(now(b));
    expect(data('pad')!.notes).toHaveLength(1);
  });

  it('goes in the trip it names', async () => {
    const b = desk();
    const { dataset } = createDataset('trip', { title: 'Lisbon' });
    patchDataset<'trip'>(dataset.id, (d) => ({ ...d, destination: 'Lisbon', start: addDays(today, 5), end: addDays(today, 9) }), 'x');
    await run('add sunscreen to my packing list for Tokyo', b);
    const trips = listDatasets('trip');
    expect(trips.map((t) => [t.data.destination, t.data.packing.map((p) => p.text)])).toEqual([['Lisbon', []], ['Tokyo', ['Sunscreen']]]);
    expect(now(b).tiles[1].datasetId).toBe(trips[1].id);
  });
});

describe('taking it back', () => {
  it('leaves everything else, also after a reload', async () => {
    const saved = memoryStorage();
    resetDatasetsForTests(saved);
    await loadDatasets();
    const b = desk(personalTile('my_kitchen', 'week'));
    await run('add pasta tomorrow to my meal plan', b);
    const res = await run('add tacos tomorrow to my meal plan', b);
    expect(receipt(res)).toBe('Added Tacos, dinner tomorrow in place of Pasta to Meals this week');
    await run('add 42 clinic to my spending', b);
    await settleDatasets();
    resetDatasetsForTests(saved);
    await loadDatasets();
    if (res.kind !== 'applied') throw new Error(res.kind);
    expect(undoChange(b.id, res.entryId)).toMatchObject({ ok: true });
    expect(data('kitchen')!.plan.map((p) => p.text)).toEqual(['Pasta']);
    expect(data('ledger')!.tx).toHaveLength(1);
  });

  it('keeps a row the person has worked on since, and says so', async () => {
    const b = desk();
    const res = await run('add a note: buy milk', b);
    await new Promise((r) => setTimeout(r, 5));
    patchDataset<'pad'>(listDatasets('pad')[0].id, (d) => ({ ...d, notes: d.notes.map((n) => ({ ...n, text: `${n.text}, and a page more` })) }), 'x');
    if (res.kind !== 'applied') throw new Error(res.kind);
    expect(undoChange(b.id, res.entryId)).toMatchObject({ ok: true, receipt: expect.stringContaining('What you changed since is kept') });
    expect(data('pad')!.notes[0].text).toBe('buy milk, and a page more');
  });
});

describe('a locked board', () => {
  it('takes a row in a tile it has, and asks before it adds a tile', async () => {
    const b = desk(personalTile('my_holdings', 'summary'));
    updateDashboard(b.id, { locked: true });
    expect(receipt(await run('add 10 AAPL at 150 to my holdings', now(b)))).toBe('Added 10 AAPL at 150 to My holdings');
    const ask = await run('add a note: buy milk', now(b));
    expect(ask).toMatchObject({ kind: 'clarify', question: 'This board is locked.' });
    expect(data('pad')).toBeUndefined();
    if (ask.kind === 'clarify') await runOption(ask.options[0], { board: now(b), summaries: {} });
    expect(data('pad')!.notes[0].text).toBe('buy milk');
  });
});

describe('what the tile cannot read', () => {
  it.each<[string, string, string, RegExp]>([
    ['add NVDA to my holdings', 'my_holdings', 'NVDA', /shares and the symbol/],
    ['add 10 AAPL for 1500 to my holdings', 'my_holdings', '10 AAPL for 1500', /shares and the symbol/],
    ['add lunch to my spending', 'my_money', 'lunch', /amount/],
    ['add a phone bill', 'my_money', 'phone', /amount/],
    ['add a rent bill of 900 every 2 weeks', 'my_money', 'rent 900 every 2 weeks', /week, month or year/],
    ['add a countdown to the wedding', 'my_pad', 'the wedding', /date/],
    ['add a deadline for Bio essay', 'my_study', 'Bio essay', /when/],
    ['add a flashcard about mitosis', 'my_study', 'mitosis', /=/]
  ])('%s: the tile is there with the words in its field', async (text, tool, words, hint) => {
    const b = desk();
    const res = await run(text, b);
    const tile = now(b).tiles[1];
    expect(tile).toMatchObject({ tool, args: {} });
    expect(res).toMatchObject({ kind: 'applied', open: { tileId: tile.id, words }, receipt: expect.stringMatching(hint) });
    expect(receipt(res)).toContain('not added yet');
    expect(listDatasets().every((d) => Object.values(d.data as object).every((v) => !Array.isArray(v) || !v.length))).toBe(true);
    // Again, now that the tile is there: nothing changes, and it still says so.
    expect(await run(text, b)).toMatchObject({ kind: 'answer', open: { tileId: tile.id, words } });
    expect(now(b).tiles).toHaveLength(2);
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('never counts one currency as another', async () => {
    const b = desk();
    await run('add 12 dollars lunch to my spending', b);
    const res = await run('add 42 euros at the clinic to my spending', b);
    expect(res).toMatchObject({ kind: 'answer', text: expect.stringContaining('counts in USD'), open: { words: '42 euros at the clinic' } });
    expect(data('ledger')).toMatchObject({ currency: 'USD', tx: [{ amount: -12 }] });
  });

  it('keeps words the tile has no place for', async () => {
    const b = desk();
    expect(await run('add a checklist for moving house', b)).toMatchObject({ kind: 'applied', receipt: 'Added Checklist · Moving house' });
    expect(await run('add my weekly shopping list for 6 people', desk())).toMatchObject({ kind: 'applied' });
  });
});

describe('what is not a row', () => {
  it.each(['add a note', 'add a checklist', 'track my spending', 'add my holdings', 'add upcoming bills', 'add a packing list for Lisbon', 'add a note to the top', 'add my habits', 'add flashcards', 'add 100 usd to eur', 'add a countdown to my trip'])('%s', async (text) => {
    const b = desk();
    const res = await run(text, b);
    expect(res).toMatchObject({ kind: 'applied', receipt: expect.stringMatching(/^Added /) });
    expect(res).not.toHaveProperty('open');
    expect(listDatasets()).toHaveLength(0);
  });
  it.each(['check off milk on my shopping list', 'add a study plan for my bio exam on 3 March', 'read 3 times a week'])('writes nothing for %s', async (text) => {
    planDashboard.mockResolvedValue({ plan: { kind: 'answer', text: 'ok', refs: [] } });
    await run(text, desk());
    expect(listDatasets()).toEqual([]);
  });

  it('a request for public things still goes to the planner', async () => {
    planDashboard.mockResolvedValue({ plan: { kind: 'answer', text: 'ok', refs: [] } });
    for (const text of ['show me companies worth over 200 billion dollars', 'freshen this up', 'what moved most in the last 5 days']) await run(text, desk());
    expect(planDashboard).toHaveBeenCalledTimes(3);
  });
  it('a board with the section it names keeps its tiles in it', async () => {
    const b = createDashboard('Desk', '⚡', [news], { sections: [{ id: 's1', title: 'Shopping list' }] });
    await run('add gold to the shopping list section', b);
    expect(now(b).tiles.map((t) => [t.label, t.sectionId])).toEqual([['Top headlines', undefined], ['Gold', 's1']]);
    expect(listDashboards()).toHaveLength(1);
  });
});
