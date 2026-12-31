/** A researched trip on its board: the page on top, the other tiles under it, one Undo for each thing a person does. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/chatApi', () => ({ refreshArtifact: vi.fn(async () => ({ artifacts: [], asOf: new Date().toISOString() })), sendChatMessage: vi.fn() }));
vi.mock('../../../services/apiClient', () => import('../../../services/board/testCloud'));
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));
vi.mock('../artifacts/ChatArtifacts', () => ({ renderArtifactNode: () => null }));
// The page itself is tested where it is made. Here it shows what it was given and passes on what is pressed.
vi.mock('../trip/TripBoardView', () => ({
  TripBoardView: ({ board, when, onWhen, edits, mode }: import('../trip/TripBoardView').TripBoardViewProps) => (
    <div data-testid="plan" data-mode={mode}>
      <span data-testid="when">{`${when.start} for ${when.nights}`}</span>
      <span data-testid="picked">{[...edits.picked].join(',')}</span>
      <button type="button" onClick={() => onWhen({ start: '2027-04-20', nights: when.nights })}>Later</button>
      <button type="button" disabled={!edits.pick} onClick={() => edits.pick?.(board.stays[0].key)}>Pick the stay</button>
    </div>
  )
}));

import { ToastHost, dismissToast } from '../../ds';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { addTile, getDashboard, listDashboards, updateDashboard } from '../../../services/customDashboards';
import { boardHistory, commitOps, undoChange } from '../../../services/board/commit';
import { getDataset, listDatasets, loadDatasets, patchDataset, removeDataset, resetDatasetsForTests } from '../../../services/board/datasets';
import { memoryStorage } from '../../../services/board/datasetStorage';
import { setBoardSessionUser } from '../../../services/board/owner';
import { SETTLE_MS, resetTripBoardForTests, saveTripBoard } from '../../../services/board/tripBoard';
import { researchOf, togglePick } from '../../../shared/board/data/tripBoard';
import type { TripBoardSaved, TripData } from '../../../shared/board/data/types';
import { DashboardsView } from '../DashboardsView';

// Whole boards are drawn here, with their menus and dialogs.
vi.setConfig({ testTimeout: 20_000 });
const flush = () => act(async () => {});
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
const show = async (onAsk?: React.ComponentProps<typeof DashboardsView>['onAsk']) => {
  render(
    <>
      <DashboardsView onAsk={onAsk} />
      <ToastHost />
    </>
  );
  await flush();
  await flush();
};
const saved = async (over: (b: TripBoardData) => void = () => undefined) => {
  const b = sampleTripBoard();
  over(b);
  const done = await saveTripBoard(b);
  window.localStorage.setItem('ds.dashboards.active.v1', done.board!.id);
  return { id: done.datasetId!, on: done.board!.id };
};
const rows = (id: string) => getDataset(id)!.data as TripBoardSaved;
const page = () => screen.getByRole('region', { name: 'Lisbon and Porto' });

const nativeScroll = Element.prototype.scrollIntoView;
beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  window.sessionStorage.clear();
  auth.user = null;
  setBoardSessionUser(null);
  resetDatasetsForTests(memoryStorage());
  resetTripBoardForTests();
  await loadDatasets();
  dismissToast();
  vi.stubGlobal('IntersectionObserver', undefined);
});
afterEach(() => {
  cleanup();
  setBoardSessionUser(null);
  Element.prototype.scrollIntoView = nativeScroll;
  vi.unstubAllGlobals();
});

describe('a trip on its board', () => {
  it('is the page, full width, and other widgets stand under it', async () => {
    const { on } = await saved();
    addTile(on, { tool: 'get_news', args: { query: 'Lisbon' }, label: 'Lisbon news', density: 'detailed', by: 'you' });
    await show();
    expect(await within(page()).findByTestId('plan')).toHaveAttribute('data-mode', 'page');
    const news = screen.getByRole('article', { name: 'Lisbon news' });
    expect(screen.queryByRole('article', { name: 'Lisbon and Porto' })).toBeNull();
    expect(page().compareDocumentPosition(news) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Also on this board' })).toBeInTheDocument();
  });

  it('says that no dates are chosen, and chooses the ones on show with one press', async () => {
    const { id, on } = await saved();
    await show();
    expect(page()).toHaveTextContent(/Shown for \w+ \d+ to \w+ \d+, until you choose\./);
    expect(getDashboard(on)!.purpose).not.toHaveProperty('start');
    fireEvent.click(within(page()).getByRole('button', { name: 'Use these dates' }));
    await wait(SETTLE_MS + 60);
    expect(rows(id).choices).toHaveLength(1);
    expect(getDashboard(on)!.purpose?.start).toBe(rows(id).choices[0].start);
    expect(page()).not.toHaveTextContent('until you choose');
  });

  it('moves the dates once they rest, as one step of the board', async () => {
    const { id, on } = await saved();
    await show();
    fireEvent.click(await within(page()).findByRole('button', { name: 'Later' }));
    expect(screen.getByTestId('when')).toHaveTextContent('2027-04-20');
    expect(rows(id).choices).toEqual([]);
    await wait(SETTLE_MS + 60);
    expect(rows(id).choices[0]).toMatchObject({ start: '2027-04-20' });
    expect(boardHistory(on)[0].label).toBe('Moved the dates');
    act(() => void undoChange(on));
    expect(rows(id).choices).toEqual([]);
  });

  it('saves the picks to the person\u2019s own trip once, shows it on the board, and Undo takes all of it back', async () => {
    const { id, on } = await saved((b) => { b.brief.start = '2027-04-10'; });
    await show();
    expect(await within(page()).findByRole('button', { name: 'Save this plan to my trip' })).toBeInTheDocument();
    fireEvent.click(within(page()).getByRole('button', { name: 'Pick the stay' }));
    expect(rows(id).picks).toHaveLength(1);
    fireEvent.click(within(page()).getByRole('button', { name: 'Save my picks to my trip' }));
    await flush();
    const [mine] = listDatasets('trip');
    const stops = (mine.data as TripData).stops;
    // The room that was picked, and the flights there and home, which nobody booked either.
    expect(stops.filter((s) => s.toBook).map((s) => s.kind).sort()).toEqual(['flight', 'flight', 'stay']);
    expect(stops.filter((s) => s.toBook && s.kind === 'flight').map((s) => s.title)).toEqual(['Chicago to Lisbon', 'Porto to Chicago']);
    expect(new Set(stops.map((s) => s.id)).size).toBe(stops.length);
    expect(getDashboard(on)!.tiles.filter((t) => t.tool === 'my_trip')).toHaveLength(3);
    expect(page()).toHaveTextContent('In your trip');
    expect(within(page()).queryByRole('button', { name: /to my trip/ })).toBeNull();
    const notice = screen.getByText(/^Saved to your trip: 3 to book/);
    expect(notice).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await flush();
    expect(listDatasets('trip')).toHaveLength(0);
    expect(getDashboard(on)!.tiles).toHaveLength(1);
    expect(rows(id).picks).toHaveLength(1);
  });

  it('can still be looked at when it is locked, and offers nothing that would change it', async () => {
    const { id, on } = await saved((b) => { b.brief.start = '2027-04-10'; });
    updateDashboard(on, { locked: true });
    await show();
    expect(page()).toHaveTextContent('This board is locked. You can look at other dates, but nothing is written down.');
    fireEvent.click(await within(page()).findByRole('button', { name: 'Later' }));
    expect(screen.getByTestId('when')).toHaveTextContent('2027-04-20');
    await wait(SETTLE_MS + 60);
    expect(rows(id).choices).toEqual([]);
    expect(within(page()).getByRole('button', { name: 'Pick the stay' })).toBeDisabled();
    expect(within(page()).queryByRole('button', { name: /to my trip/ })).toBeNull();
  });

  it('becomes a tile with the dates, the price and the picks when it is made smaller', async () => {
    const { on } = await saved((b) => { b.brief.start = '2027-04-10'; });
    commitOps(on, [{ op: 'size', tileId: getDashboard(on)!.tiles[0].id, size: 'm' }], { by: 'you' });
    await show();
    expect(screen.queryByRole('region', { name: 'Lisbon and Porto' })).toBeNull();
    const tile = screen.getByRole('article', { name: 'Lisbon and Porto' });
    expect(tile).toHaveTextContent('Apr 10 to Apr 16');
    expect(tile).toHaveTextContent(/So far.*\$[\d,]+ to \$[\d,]+/);
    expect(tile).toHaveTextContent('Nothing yet');
    fireEvent.click(within(tile).getByRole('button', { name: 'Open Lisbon and Porto' }));
    expect(await within(screen.getByRole('dialog')).findByTestId('plan')).toBeInTheDocument();
  });

  it('moves the dates and names the picks in a large tile', async () => {
    const { id, on } = await saved((b) => { b.brief.start = '2027-04-10'; });
    patchDataset<'tripboard'>(id, (d) => togglePick(d, researchOf(d)!, 'sight-1').data, 'Picked');
    commitOps(on, [{ op: 'size', tileId: getDashboard(on)!.tiles[0].id, size: 'l' }], { by: 'you' });
    await show();
    const tile = screen.getByRole('article', { name: 'Lisbon and Porto' });
    expect(within(tile).getByText('Apr 10 to 16')).toBeInTheDocument();
    expect(within(tile).getAllByText(/Belém Tower/).length).toBeGreaterThan(0);
    expect(tile).toHaveTextContent('from $610per person, reported');
    fireEvent.click(within(tile).getByRole('button', { name: 'A day later' }));
    expect(within(tile).getByText('Apr 11 to 17')).toBeInTheDocument();
    await wait(SETTLE_MS + 100);
    expect(rows(id).choices[0]).toMatchObject({ start: '2027-04-11', nights: 6 });
    expect(getDashboard(on)!.purpose).toMatchObject({ start: '2027-04-11', end: '2027-04-17' });
    fireEvent.click(within(tile).getAllByRole('button', { name: 'Open the whole trip' })[0]);
    expect(await within(screen.getByRole('dialog')).findByTestId('plan')).toBeInTheDocument();
  });

  it('takes its research with it when the board is deleted, and Undo brings both back', async () => {
    const { id, on } = await saved();
    await show();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Board options' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('So do the dates, picks and notes of the trip.');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await flush();
    expect([listDashboards().length, getDataset(id)]).toEqual([0, null]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await flush();
    expect(getDashboard(on)).toBeTruthy();
    expect(rows(id).research).toHaveLength(1);
    expect(await within(page()).findByTestId('plan')).toBeInTheDocument();
  });

  it('says so when the research is not here, and never shows another trip in its place', async () => {
    const { id } = await saved();
    await saveTripBoard({ ...sampleTripBoard(), tripId: 'another', runId: 'run-x', brief: { ...sampleTripBoard().brief, title: 'Oslo' } });
    removeDataset(id);
    await show();
    expect(page()).toHaveTextContent('This trip is not on this device');
    expect(screen.queryByTestId('plan')).toBeNull();
  });

  it('hands a question to the chat with the trip as it stands, on the dates and with the bed they chose', async () => {
    await saved((b) => { b.brief.start = '2027-04-10'; });
    const onAsk = vi.fn();
    await show(onAsk);
    fireEvent.click(await within(page()).findByRole('button', { name: 'Later' }));
    fireEvent.click(within(page()).getByRole('button', { name: 'Pick the stay' }));
    const bar = screen.getByRole('textbox', { name: 'Change this board, or ask about it' });
    fireEvent.change(bar, { target: { value: 'ask is a week too long' } });
    await act(async () => void fireEvent.submit((bar as HTMLInputElement).form!));
    const [text, trips, about] = onAsk.mock.calls[0];
    expect([text, trips]).toEqual(['is a week too long', [sampleTripBoard().tripId]]);
    expect(about()).toMatch(/^The trip: from Chicago to Lisbon .*Apr 20, 2027 to Apr 26, 2027/);
    expect(about()).toContain(sampleTripBoard().stays[0].name);
  });

  it('waits for a word before a trip saved while signed out goes to an account', async () => {
    const { id, on } = await saved();
    auth.user = { id: 'member-1' };
    setBoardSessionUser('member-1');
    await show();
    expect(page()).toHaveTextContent('This trip was saved before you signed in');
    expect(getDataset(id)).toBeNull();
    fireEvent.click(within(page()).getByRole('button', { name: 'Keep this trip' }));
    await flush();
    expect(getDataset(id)).toBeTruthy();
    expect(getDashboard(on)?.ownerUserId).toBe('member-1');
    expect(await within(page()).findByTestId('plan')).toBeInTheDocument();
  });

  it('names what was picked and is gone from the newest research, until it is cleared', async () => {
    const { id } = await saved((b) => { b.brief.start = '2027-04-10'; });
    await show();
    fireEvent.click(await within(page()).findByRole('button', { name: 'Pick the stay' }));
    const name = rows(id).picks[0].title;
    await act(async () => void (await saveTripBoard({ ...sampleTripBoard(), brief: { ...sampleTripBoard().brief, start: '2027-04-10' }, runId: 'run-2', asOf: '2027-06-01T00:00:00.000Z', stays: sampleTripBoard().stays.slice(1) })));
    expect(page()).toHaveTextContent(`The newest research no longer has one thing you marked: ${name}.`);
    fireEvent.click(within(page()).getByRole('button', { name: 'Clear' }));
    await flush();
    expect(rows(id).picks).toEqual([]);
    expect(page()).not.toHaveTextContent('no longer has');
  });
});
