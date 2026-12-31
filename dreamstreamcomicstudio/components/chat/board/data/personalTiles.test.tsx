import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createDataset, listDatasets, loadDatasets, removeDataset, resetDatasetsForTests } from '../../../../services/board/datasets';
import { clearLocalOwner, setLocalOwner } from '../../../../services/localOwner';
import { tellSignInReturned } from '../../../../services/signInReturns';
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
const completeSignIn = vi.hoisted(() => vi.fn());
vi.mock('../../../../services/connectorsApi', () => ({ fetchConnections, connectGoogleServices: connect, completeSignIn }));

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
  beforeEach(async () => { localStorage.clear(); clearLocalOwner(); resetDatasetsForTests(); resetTimersForTests(); fetchConnections.mockReset(); await loadDatasets(); });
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

  it('takes the first currency it is given, and does not count another one as that', async () => {
    show('my_money', 'month');
    await addText('Add spending', '42 euros at the clinic');
    expect(listDatasets('ledger')[0].data).toMatchObject({ currency: 'EUR', tx: [{ amount: -42 }] });
    await addText('Add spending', '$5 coffee');
    expect(screen.getByRole('alert')).toHaveTextContent('This list counts in EUR, not USD. Give the amount in EUR');
    expect(listDatasets('ledger')[0].data.tx).toHaveLength(1);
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

  it('the kinds a short trip budget lists add up to what is used', async () => {
    const spend = (kinds: [string, number][]) => createDataset('trip', { data: { ...blankData('trip'), destination: 'Lisbon', start: today, end: addDays(today, 3), budget: 1800, expenses: kinds.map(([kind, amount], i) => ({ id: `e${i}`, label: kind, amount, date: today, kind })) } });
    spend([['Stays', 612], ['Flights', 540], ['Food', 42], ['Things to do', 12], ['Shopping', 10]]);
    show('my_trip', 'budget', 'm');
    expect(await screen.findByText('$584', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Stays$612', 'Flights$540', 'Food$42', 'Everything else$22']);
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

  it('keeps the page under the cursor when the first words of a note are saved', async () => {
    show('my_pad', 'note', 'm');
    const page = (await screen.findByLabelText('Note', { selector: 'textarea' }, { timeout: 8000 })) as HTMLTextAreaElement;
    page.focus();
    fireEvent.change(page, { target: { value: 'Buy' } });
    await waitFor(() => expect(listDatasets('pad')[0]?.data.notes).toHaveLength(1), { timeout: 3000 });
    expect(document.activeElement).toBe(page);
    fireEvent.change(page, { target: { value: 'Buy milk' } });
    fireEvent.blur(page);
    expect(listDatasets('pad')[0].data.notes.map((n) => n.text)).toEqual(['Buy milk']);
  });

  it('says when a tile\u2019s money is kept on another device, and not once this one has had its own', async () => {
    const tile = { id: 't1', tool: 'my_money', args: {}, view: 'month', density: 'compact' as const, hasRows: true as const };
    const money = () => render(<PersonalTile tile={tile} size="l" density="compact" onImport={vi.fn()} />);
    const first = money();
    expect(await screen.findByText('These rows stay on the device where you added them.', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a bank file' })).toBeTruthy();
    first.unmount();
    // Made here before signing in: it is on this device, and is offered.
    const { id } = createDataset('ledger').dataset;
    setLocalOwner('11111111-1111-4111-8111-111111111111');
    const second = money();
    expect(await screen.findByRole('button', { name: 'Use what you made before signing in' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText('Not on this device')).toBeNull();
    second.unmount();
    clearLocalOwner();
    removeDataset(id);
    money();
    expect(await screen.findByText('See where your money goes', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText('Not on this device')).toBeNull();
  });

  it('offers to connect when there is no inbox, and never invents mail', async () => {
    fetchConnections.mockResolvedValue([]);
    show('important_mail', 'list');
    expect(await screen.findByRole('button', { name: 'Connect Gmail' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('connects Gmail in its own window, finishes the sign-in and looks again', async () => {
    fetchConnections.mockResolvedValue([]);
    connect.mockResolvedValue({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' });
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    const answer = async (reply: object) => {
      popup.location.href = '';
      completeSignIn.mockResolvedValue(reply);
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }, { timeout: 8000 }));
      await waitFor(() => expect(popup.location.href).toBe('https://accounts.google.com/o/oauth2/v2/auth'));
      expect(screen.getByRole('button', { name: 'Waiting for Google' })).toBeDisabled();
      const reads = fetchConnections.mock.calls.length;
      await act(async () => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: 'g'.repeat(43) }, source: popup as unknown as Window })));
      await waitFor(() => expect(fetchConnections).toHaveBeenCalledTimes(reads + 1));
    };
    show('important_mail', 'list');
    await answer({ ok: true, connected: ['gmail'] });
    expect(connect).toHaveBeenCalledWith(['gmail'], { browserChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect(completeSignIn).toHaveBeenCalledWith('g'.repeat(43), expect.any(String));
    expect(screen.queryByText('Gmail was not connected')).toBeNull();
    await answer({ ok: false, connected: [], error: 'missing_permissions' });
    expect(await screen.findByText('Gmail was not connected')).toBeTruthy();
    open.mockRestore();
  });

  it('stops waiting for Google after three minutes, says that the window can still be finished and leaves it open', async () => {
    fetchConnections.mockResolvedValue([]);
    connect.mockResolvedValue({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' });
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    show('important_mail', 'list');
    const button = await screen.findByRole('button', { name: 'Connect Gmail' }, { timeout: 8000 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      fireEvent.click(button);
      await waitFor(() => expect(popup.location.href).toContain('accounts.google.com'));
      await act(async () => void (await vi.advanceTimersByTimeAsync(3 * 60_000)));
      expect(await screen.findByText(/You can still finish in the window that opened/)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Connect Gmail' })).toBeEnabled();
      // The words go once the account is there. A GitHub sign-in that ends meanwhile says nothing about Google's window.
      act(() => tellSignInReturned({ provider: 'github', linked: true }));
      expect(screen.getByText(/You can still finish in the window that opened/)).toBeTruthy();
      act(() => tellSignInReturned({ provider: 'google', linked: true }));
      await waitFor(() => expect(screen.queryByText(/You can still finish in the window that opened/)).toBeNull());
      popup.location.href = '';
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }));
      await waitFor(() => expect(popup.location.href).toContain('accounts.google.com'));
      cleanup();
      expect(popup.close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      open.mockRestore();
    }
  });

  it('reads who is connected again when a sign-in it no longer waited for has linked an account', async () => {
    fetchConnections.mockResolvedValue([]);
    show('important_mail', 'list');
    await screen.findByRole('button', { name: 'Connect Gmail' }, { timeout: 8000 });
    const reads = fetchConnections.mock.calls.length;
    act(() => tellSignInReturned({ provider: 'google', linked: true }));
    await waitFor(() => expect(fetchConnections.mock.calls.length).toBe(reads + 1));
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
