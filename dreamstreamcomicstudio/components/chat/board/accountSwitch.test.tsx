// @vitest-environment jsdom
// Two people, one browser, no reload between them: what one account typed, started or set follows that account.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const planDashboard = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ planDashboard, refreshArtifact: () => new Promise(() => undefined), sendChatMessage: vi.fn() }));
vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
const fetchConnections = vi.hoisted(() => vi.fn(async () => [] as unknown[]));
vi.mock('../../../services/connectorsApi', () => ({ fetchConnections, connectGoogleServices: vi.fn() }));
vi.mock('../DictationButton', () => ({ DictationButton: () => null }));

import { createDashboard, getDashboard } from '../../../services/customDashboards';
import { boardHistory, commitOps } from '../../../services/board/commit';
import { createDataset, listDatasets, loadDatasets, patchDataset, resetDatasetsForTests } from '../../../services/board/datasets';
import { setBoardSessionUser } from '../../../services/board/owner';
import { recordSummaries, recordVisit, signalsFor } from '../../../services/board/signals';
import { clearLocalOwner, setLocalOwner } from '../../../services/localOwner';
import { ToastHost, resetToastsForTests } from '../../ds/Toast';
import { DashboardsView } from '../DashboardsView';
import { BoardAgentBar } from './agent/BoardAgentBar';
import { TimerStrip } from './data/CookMode';
import { PersonalTile } from './data/PersonalTile';
import { resetTimersForTests, startTimer } from './data/timers';

const ANA = '11111111-1111-4111-8111-111111111111';
const BO = '22222222-2222-4222-8222-222222222222';
/** The order the app does it in: the tab's session first, then whose data this browser holds. */
const signIn = (id: string) => act(() => { setBoardSessionUser(id); setLocalOwner(id); });
const signOut = () => act(() => { setBoardSessionUser(null); clearLocalOwner(); });

const STOCKS = [
  { id: 'aapl', tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' as const },
  { id: 'gold', tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' as const }
];
const box = () => screen.getByRole('textbox', { name: /Change this board|Say what a new board/ }) as HTMLInputElement;
const say = async (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => { fireEvent.submit(box().form!); });
};
const bar = (id?: string) => render(<BoardAgentBar board={id ? getDashboard(id) ?? null : null} summaries={{}} onResult={() => undefined} />);

const nativeScroll = Element.prototype.scrollIntoView;
beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  sessionStorage.clear();
  resetTimersForTests();
  resetDatasetsForTests();
  await loadDatasets();
  planDashboard.mockReset().mockRejectedValue(new Error('offline'));
});
afterEach(() => {
  cleanup();
  resetToastsForTests();
  signOut();
  Element.prototype.scrollIntoView = nativeScroll;
  vi.useRealTimers();
});

describe('the board bar after another account signs in', () => {
  it('starts with an empty list of recent commands', async () => {
    signIn(ANA);
    const first = bar(createDashboard('Desk', undefined, STOCKS).id);
    await say('remove apple');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().value).toBe('remove apple');
    first.unmount();
    signOut();
    signIn(BO);
    bar();
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().value).toBe('');
  });

  it('plans with this account’s own earlier sentences only, on a board everybody here can see', async () => {
    const shared = createDashboard('Desk', undefined, STOCKS).id;
    signIn(ANA);
    const first = bar(shared);
    await say('remove apple');
    first.unmount();
    signOut();
    signIn(BO);
    bar(shared);
    await say('what is going on today with this');
    expect(planDashboard).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(planDashboard.mock.calls)).not.toContain('remove apple');
  });

  it('opens without what was half typed', async () => {
    createDashboard('Desk', undefined, STOCKS);
    signIn(ANA);
    render(<DashboardsView />);
    await act(async () => undefined);
    fireEvent.change(box(), { target: { value: 'add my salary of' } });
    signOut();
    signIn(BO);
    await act(async () => undefined);
    expect(box().value).toBe('');
  });

  it('asks for the calendar again instead of leaving the last answer on screen', async () => {
    createDashboard('Day', undefined, [{ tool: 'calendar_agenda', args: {}, label: 'Calendar', density: 'compact', size: 'l' }]);
    signIn(ANA);
    render(<DashboardsView />);
    expect(await screen.findByText('Your calendar is not connected')).toBeTruthy();
    const asked = fetchConnections.mock.calls.length;
    signOut();
    signIn(BO);
    await act(async () => undefined);
    expect(await screen.findByText('Your calendar is not connected')).toBeTruthy();
    expect(fetchConnections.mock.calls.length).toBeGreaterThan(asked);
  });
});

describe('a board’s history after another account signs in', () => {
  it('lists each account its own changes, and still has them when that account is back', () => {
    const shared = createDashboard('Desk', undefined, STOCKS).id;
    signIn(ANA);
    commitOps(shared, [{ op: 'remove', tileId: 'gold' }], { by: 'you' });
    expect(boardHistory(shared).map((e) => e.label)).toEqual(['Removed Gold']);
    signOut();
    signIn(BO);
    expect(boardHistory(shared)).toEqual([]);
    signOut();
    signIn(ANA);
    expect(boardHistory(shared).map((e) => e.label)).toEqual(['Removed Gold']);
  });

  it('compares a number with what this account saw last time, not another', () => {
    const shared = createDashboard('Desk', undefined, [{ id: 'spend', tool: 'my_money', args: {}, view: 'month', density: 'compact' }]);
    signIn(ANA);
    recordVisit(shared);
    recordSummaries(shared, { spend: { headline: '1,240 spent', value: 1240, state: 'ok', urgency: 0 } });
    expect(signalsFor(shared.id).tiles.spend.values).toHaveLength(1);
    signOut();
    signIn(BO);
    expect(signalsFor(shared.id).tiles.spend).toBeUndefined();
    signOut();
    signIn(ANA);
    expect(signalsFor(shared.id).tiles.spend.values).toHaveLength(1);
  });
});

describe('a cooking timer after another account signs in', () => {
  it('is not shown and does not ring, and is still running when its owner is back', async () => {
    vi.useFakeTimers();
    signIn(ANA);
    render(<><ToastHost /><TimerStrip /></>);
    act(() => startTimer('Simmer the sauce', 120));
    expect(screen.getByRole('list', { name: 'Timers' }).textContent).toContain('Simmer the sauce');
    signOut();
    signIn(BO);
    expect(screen.queryByRole('list', { name: 'Timers' })).toBeNull();
    act(() => startTimer('Boil the eggs', 30));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(document.body.textContent).toContain('Boil the eggs is done');
    expect(document.body.textContent).not.toContain('Simmer');
    signOut();
    signIn(ANA);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(document.body.textContent).not.toContain('Boil the eggs');
    expect(screen.getByRole('timer').textContent).toBe('0:59');
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(document.body.textContent).toContain('Simmer the sauce is done');
  });

  it('takes its notice with it when its owner signs out', async () => {
    vi.useFakeTimers();
    signIn(ANA);
    render(<><ToastHost /><TimerStrip /></>);
    act(() => startTimer('Simmer the sauce', 60));
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
    expect(document.body.textContent).toContain('Simmer the sauce is done');
    signOut();
    signIn(BO);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(document.body.textContent).not.toContain('Simmer');
  });

  it('is the same list in two tabs', () => {
    signIn(ANA);
    render(<TimerStrip />);
    act(() => startTimer('Rice', 600));
    const [rice] = JSON.parse(localStorage.getItem('ds.board.timers.v1')!) as { id: string }[];
    localStorage.setItem('ds.board.timers.v1', JSON.stringify([rice, { ...rice, id: 'other-tab', label: 'Beans' }]));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'ds.board.timers.v1' })); });
    act(() => startTimer('Peas', 300));
    expect(screen.getByRole('list', { name: 'Timers' }).textContent).toMatch(/Rice.*Beans.*Peas/);
  });
});

describe('words typed in a note just before signing out', () => {
  const note = { id: 'n', tool: 'my_pad', args: {}, view: 'note', density: 'compact' as const };
  const tile = () => <PersonalTile tile={note} size="m" density="compact" onImport={() => undefined} />;
  const texts = () => listDatasets('pad').flatMap((d) => d.data.notes.map((n) => n.text));

  it('are saved for the person who typed them and for nobody else', async () => {
    signIn(ANA);
    render(tile());
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note' }, { timeout: 8000 }), { target: { value: 'My first words' } });
    signOut();
    signIn(BO);
    await act(async () => undefined);
    expect((screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement).value).toBe('');
    cleanup();
    expect(texts()).toEqual([]);
    signOut();
    expect(texts()).toEqual([]);
    signIn(ANA);
    expect(texts()).toEqual(['My first words']);
  });

  it('go into the note they were typed in', async () => {
    signIn(ANA);
    const { dataset } = createDataset('pad');
    patchDataset<'pad'>(dataset.id, (d) => ({ ...d, notes: [{ id: 'one', text: 'Call the bank' }] }), 'Wrote a note');
    render(tile());
    fireEvent.change(await screen.findByRole('textbox', { name: /^Note/ }, { timeout: 8000 }), { target: { value: 'Call the bank on Monday' } });
    signOut();
    signIn(BO);
    cleanup();
    expect(texts()).toEqual([]);
    signOut();
    signIn(ANA);
    expect(texts()).toEqual(['Call the bank on Monday']);
  });
});
