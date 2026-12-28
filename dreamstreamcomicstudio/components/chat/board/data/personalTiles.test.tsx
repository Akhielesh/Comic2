import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createDataset, listDatasets, loadDatasets, resetDatasetsForTests } from '../../../../services/board/datasets';
import { blankData } from '../../../../shared/board/data/shapes';
import { addDays, dayOf } from '../../../../shared/board/data/dates';
import { newCard } from '../../../../shared/board/data/study';
import type { TileSize } from '../../../../shared/board/types';
import { ToastHost } from '../../../ds';
import { PersonalTile } from './PersonalTile';
import { addMinute, leftWords, resetTimersForTests, startTimer, stopTimer, useTimers } from './timers';
import { MailPreviewContext } from './MailTile';
import { sampleMails } from '../boardSamples';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const fetchConnections = vi.hoisted(() => vi.fn());
const connect = vi.hoisted(() => vi.fn());
vi.mock('../../../../services/connectorsApi', () => ({ fetchConnections, connectGoogleServices: connect }));

const today = dayOf(new Date());
const show = (tool: string, view: string, size: TileSize = 'l', onImport = vi.fn()) => {
  render(<><PersonalTile tile={{ id: 't1', tool, args: { view }, density: 'compact' }} size={size} density="compact" onImport={onImport} /><ToastHost /></>);
  return onImport;
};
const addText = async (label: string, text: string) => {
  const box = await screen.findByLabelText(label, {}, { timeout: 8000 });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest('form')!);
};

describe('tiles that hold the person\u2019s own data', () => {
  beforeEach(async () => { localStorage.clear(); resetDatasetsForTests(); resetTimersForTests(); fetchConnections.mockReset(); await loadDatasets(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('turns "12.50 coffee" into an amount and a category before it is added, and undoes it', async () => {
    show('my_money', 'month');
    const box = await screen.findByLabelText('Add spending', {}, { timeout: 8000 });
    fireEvent.change(box, { target: { value: '12.50 coffee' } });
    expect(screen.getByText(/Eating out/)).toBeTruthy();
    expect(listDatasets('ledger')).toHaveLength(0);
    fireEvent.submit(box.closest('form')!);
    expect(listDatasets('ledger')[0].data.tx[0]).toMatchObject({ amount: -12.5, category: 'Eating out', date: today });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(listDatasets('ledger').flatMap((d) => d.data.tx)).toHaveLength(0));
  });

  it('hands a paste of many lines to the add sheet instead of making one row of it', async () => {
    const onImport = show('my_money', 'month');
    const box = await screen.findByLabelText('Add spending', {}, { timeout: 8000 });
    fireEvent.paste(box, { clipboardData: { getData: () => 'Date,Amount\n1/2/2026,3.00' } });
    expect(onImport).toHaveBeenCalledWith('ledger', 'Date,Amount\n1/2/2026,3.00');
  });

  it('starts a trip from one line and says what is still missing', async () => {
    show('my_trip', 'today');
    const [y, m, d] = addDays(today, 40).split('-').map(Number);
    await addText('Start a trip', `Lisbon ${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')} to ${addDays(today, 43)}`);
    const trip = listDatasets('trip')[0];
    expect(trip).toMatchObject({ title: 'Lisbon', data: { destination: 'Lisbon', start: addDays(today, 40), end: addDays(today, 43) } });
    expect(await screen.findByText('40 days')).toBeTruthy();
    expect(screen.getByText(/No place to stay/)).toBeTruthy();
  });

  it('adds only what is missing from a recipe to the shopping list', async () => {
    createDataset('kitchen', { data: { ...blankData('kitchen'), recipes: [{ id: 'r', title: 'Soup', servings: 2, tags: [], ingredients: [{ item: 'onions', qty: 2, raw: '2 onions' }, { item: 'leeks', qty: 1, raw: '1 leek' }], steps: ['Fry the onions for 8 minutes.'] }], shopping: [{ id: 's', item: 'Onion', aisle: 'Produce', done: false }] } });
    show('my_kitchen', 'recipe');
    fireEvent.click(await screen.findByRole('button', { name: 'Add to list' }, { timeout: 8000 }));
    expect(listDatasets('kitchen')[0].data.shopping.map((s) => s.item.toLowerCase())).toEqual(['onion', 'leeks']);
  });

  it('cooks a recipe one step at a time with a timer for the time in the step', async () => {
    createDataset('kitchen', { data: { ...blankData('kitchen'), recipes: [{ id: 'r', title: 'Soup', servings: 2, tags: [], ingredients: [{ item: 'onions', qty: 2, raw: '2 onions' }], steps: ['Fry the onions for 8 minutes.', 'Blend.'] }] } });
    show('my_kitchen', 'recipe');
    fireEvent.click(await screen.findByRole('button', { name: 'Cook' }, { timeout: 8000 }));
    const cook = await screen.findByRole('dialog', {}, { timeout: 8000 });
    fireEvent.click(within(cook).getByRole('button', { name: /Start 8 min/ }));
    expect(within(cook).getByRole('timer').textContent).toMatch(/^(8:00|7:59)$/);
    fireEvent.click(within(cook).getByRole('button', { name: 'Next step' }));
    expect(within(cook).getByText('Blend.')).toBeTruthy();
    expect(within(cook).getByRole('timer')).toBeTruthy();
  });

  it('brings a missed card back in the same sitting and lets a known one go', async () => {
    createDataset('study', { data: { ...blankData('study'), decks: [{ id: 'k', title: 'Bio', cards: [newCard('c1', 'Osmosis', 'Water moves', today), newCard('c2', 'Mitosis', 'Cell division', today)] }] } });
    show('my_study', 'cards');
    fireEvent.click(await screen.findByRole('button', { name: 'Show the answer' }, { timeout: 8000 }));
    fireEvent.click(screen.getByRole('button', { name: /^Again/ }));
    expect(await screen.findByText('Mitosis')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show the answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good/ }));
    expect(await screen.findByText('Osmosis')).toBeTruthy();
    const [c1, c2] = listDatasets('study')[0].data.decks[0].cards;
    expect(c1.due).toBe(today);
    expect(c2.due > today).toBe(true);
  });

  it('keeps a note as it is written, without a save button', async () => {
    show('my_pad', 'note', 'm');
    const page = await screen.findByLabelText('Note', { selector: 'textarea' }, { timeout: 8000 });
    fireEvent.change(page, { target: { value: 'Ask Tom about the tiles' } });
    fireEvent.blur(page);
    await waitFor(() => expect(listDatasets('pad')[0]?.data.notes[0]?.text).toBe('Ask Tom about the tiles'));
  });

  it('offers to connect when there is no inbox, and never invents mail', async () => {
    fetchConnections.mockResolvedValue([]);
    show('important_mail', 'list');
    expect(await screen.findByRole('button', { name: 'Connect Gmail' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('says why each email is there, and keeps only an id when one is snoozed', async () => {
    render(<MailPreviewContext.Provider value={sampleMails(new Date())}><PersonalTile tile={{ id: 't1', tool: 'important_mail', args: {}, density: 'compact' }} size="l" density="compact" onImport={vi.fn()} /></MailPreviewContext.Provider>);
    expect(await screen.findByText('Has a deadline', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText(/30% off/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Done with Slides/ }));
    expect(screen.queryByText('Slides for tomorrow?')).toBeNull();
    const kept = localStorage.getItem('ds.board.mailSnooze.v1')!;
    expect(kept).not.toMatch(/Slides|Priya/);
  });
});

describe('kitchen timers', () => {
  const Left: React.FC = () => <>{useTimers().map((t) => <i key={t.id}>{t.done ? 'done' : leftWords(t, Date.now())}</i>)}</>;
  beforeEach(() => { localStorage.clear(); resetTimersForTests(); vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('ends on time after the page was closed, can be given a minute more, and stops', () => {
    const first = render(<Left />);
    act(() => startTimer('Step 1', 120));
    first.unmount();
    vi.advanceTimersByTime(60_000);
    resetTimersForTests();
    const again = render(<Left />);
    expect(again.container.textContent).toBe('1:00');
    act(() => { vi.advanceTimersByTime(61_000); });
    expect(again.container.textContent).toBe('done');
    const id = (JSON.parse(localStorage.getItem('ds.board.timers.v1')!) as { id: string }[])[0].id;
    act(() => addMinute(id));
    expect(again.container.textContent).toBe('1:00');
    act(() => stopTimer(id));
    expect(again.container.textContent).toBe('');
  });
});
