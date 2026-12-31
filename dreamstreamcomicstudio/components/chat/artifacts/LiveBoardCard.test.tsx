import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { LiveBoardCard } from './LiveBoardCard';
import { CalendarAgenda } from './CalendarAgenda';
import { OPEN_DASHBOARD_EVENT, findDashboardByKey, getDashboard, listDashboards, removeDashboard, updateDashboard } from '../../../services/customDashboards';
import { boardsArrived, resetArrivedForTests } from '../../../services/board/arrived';
import { commitOps } from '../../../services/board/commit';
import { setBoardSessionUser } from '../../../services/board/owner';
import type { CalendarAgendaArtifact, LiveBoardArtifact } from '../../../apiTypes';

const board: LiveBoardArtifact = {
  key: 'chips-watch',
  name: 'Chips watch',
  icon: '📈',
  reason: 'NVDA and AMD with chip news, kept live.',
  tiles: [
    { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVDA', density: 'compact' },
    { tool: 'get_news', args: { query: 'chips' }, label: 'Chip news', density: 'compact' }
  ]
};

const arrive = () => boardsArrived([{ type: 'live_board', data: board }]);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  setBoardSessionUser(null);
  resetArrivedForTests();
});
afterEach(() => vi.restoreAllMocks());

describe('LiveBoardCard', () => {
  it('saves the board on arrival and opens it on request', () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_DASHBOARD_EVENT, opened);
    arrive();
    render(<LiveBoardCard data={board} />);
    expect(findDashboardByKey('chips-watch')?.tiles).toHaveLength(2);
    expect(screen.getByText('Saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /open dashboard/i }));
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_DASHBOARD_EVENT, opened);
  });

  it('Undo removes it, and the card offers to save it again', () => {
    arrive();
    render(<LiveBoardCard data={board} />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /undo/i }));
    });
    expect(findDashboardByKey('chips-watch')).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /save to dashboards/i }));
    expect(findDashboardByKey('chips-watch')).toBeTruthy();
  });

  it('saves nothing when a saved chat is opened: it offers to, and shows the board that is already here', () => {
    const first = render(<LiveBoardCard data={board} />);
    expect(listDashboards()).toHaveLength(0);
    expect(screen.getByText('Not in your dashboards')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save to dashboards/i }));
    expect(findDashboardByKey('chips-watch')).toBeTruthy();
    first.unmount();
    render(<LiveBoardCard data={{ ...board, tiles: board.tiles.slice(0, 1) }} />);
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(findDashboardByKey('chips-watch')?.tiles).toHaveLength(2);
  });

  it('the Gallery preview never touches the viewer’s dashboards', () => {
    render(<LiveBoardCard data={board} preview />);
    expect(listDashboards()).toHaveLength(0);
    expect(screen.getByText('Chips watch')).toBeTruthy();
  });
});

const button = (name: RegExp) => screen.queryByRole('button', { name });
const press = (name: RegExp) => act(() => void fireEvent.click(button(name)!));
const again = (more: Partial<LiveBoardArtifact> = {}): LiveBoardArtifact => JSON.parse(JSON.stringify({ ...board, ...more }));
/** Another answer brings this board and its card is drawn. */
const answer = (data: LiveBoardArtifact) => {
  cleanup();
  boardsArrived([{ type: 'live_board', data }]);
  return render(<LiveBoardCard data={data} />);
};
const saved = () => findDashboardByKey('chips-watch')!;
const what = () => {
  const { rev: _rev, editedAt: _at, ...rest } = saved();
  return rest;
};

describe('the same board asked for again', () => {
  it('comes back after it was removed, now and on a later visit', () => {
    answer(board);
    press(/undo/i);
    expect(listDashboards()).toHaveLength(0);
    answer(again());
    expect(listDashboards()).toHaveLength(1);
    removeDashboard(saved().id);
    resetArrivedForTests();
    answer(again());
    expect(listDashboards()).toHaveLength(1);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('is saved for a second account that never had it', () => {
    setBoardSessionUser('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    answer(board);
    cleanup();
    setBoardSessionUser('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    render(<LiveBoardCard data={again()} />);
    expect(screen.getByText('Not in your dashboards')).toBeTruthy();
    answer(again());
    expect(listDashboards()).toHaveLength(1);
  });

  it('counts once although one answer names it early and again at the end', () => {
    const one = {};
    boardsArrived([{ type: 'live_board', data: board }], one);
    render(<LiveBoardCard data={board} />);
    press(/undo/i);
    boardsArrived([{ type: 'live_board', data: again() }], one);
    cleanup();
    render(<LiveBoardCard data={again()} />);
    expect(listDashboards()).toHaveLength(0);
    expect(screen.getByText('Removed from Dashboards')).toBeTruthy();
  });

  it('is saved once however often its card is drawn, and Undo is still there', () => {
    boardsArrived([{ type: 'live_board', data: board }]);
    const { id } = render(<React.StrictMode><LiveBoardCard data={board} /></React.StrictMode>) && saved();
    cleanup();
    render(<LiveBoardCard data={again()} />);
    expect(listDashboards().map((d) => d.id)).toEqual([id]);
    press(/undo/i);
    expect(listDashboards()).toHaveLength(0);
  });
});

describe('Undo', () => {
  const longer = again({ tiles: [...board.tiles, { tool: 'get_flight_status', args: { flightNumber: 'TP202' }, label: 'Flight TP202', density: 'compact' }], reason: 'With the flight.' });
  const buildOn = () => {
    const { id } = saved();
    act(() => {
      expect(
        commitOps(id, [
          { op: 'section_add', id: 's1', title: 'My things' },
          { op: 'add', tile: { tool: 'get_stock', args: { symbol: 'GOLD' }, label: 'Mine', density: 'compact' }, sectionId: 's1' },
          { op: 'add', tile: { tool: 'pinned_artifact', args: {}, label: 'Hotel card', density: 'compact', snapshot: { type: 'chart', data: { a: 1 } } } },
          { op: 'size', tileId: getDashboard(id)!.tiles[0].id, size: 'xl' }
        ], { by: 'you' }).ok
      ).toBe(true);
    });
    return id;
  };

  it('on a board that was here before takes back that answer and nothing else', () => {
    answer(board);
    const id = buildOn();
    const before = what();
    answer(longer);
    expect(saved().tiles.map((t) => t.label)).toContain('Flight TP202');
    press(/undo/i);
    expect(saved().id).toBe(id);
    expect(what()).toEqual(before);
    expect(screen.getByText('Change undone')).toBeTruthy();
    expect(button(/undo/i)).toBeNull();
    // The way forward again is one press too.
    press(/save to dashboards/i);
    expect(saved().tiles.map((t) => t.label)).toEqual(expect.arrayContaining(['Flight TP202', 'Mine', 'Hotel card']));
    press(/undo/i);
    expect(what()).toEqual(before);
  });

  it('keeps what the person did after the answer', () => {
    answer(board);
    answer(longer);
    buildOn();
    press(/undo/i);
    expect(saved().tiles.map((t) => t.label)).toEqual(['NVDA', 'Chip news', 'Mine', 'Hotel card']);
    expect(saved().sections).toHaveLength(1);
  });

  it('is not offered for a board that has been built on since it was made', () => {
    answer(board);
    expect(button(/undo/i)).toBeTruthy();
    buildOn();
    expect(button(/undo/i)).toBeNull();
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('does not remove a board another tab changed a moment ago', () => {
    answer(board);
    // Another tab writes without this page hearing about it.
    const raw = JSON.parse(window.localStorage.getItem('ds.dashboards.v2')!) as { boards: { name: string }[] };
    raw.boards[0].name = 'Mine now';
    window.localStorage.setItem('ds.dashboards.v2', JSON.stringify(raw));
    press(/undo/i);
    expect(saved().name).toBe('Mine now');
    expect(screen.getByText('This board has changed since, so it was not removed.')).toBeTruthy();
  });

  it('puts the very same board back when it is saved again', () => {
    answer(board);
    const before = what();
    press(/undo/i);
    press(/save to dashboards/i);
    expect(what()).toEqual(before);
    press(/undo/i);
    expect(listDashboards()).toHaveLength(0);
  });

  it('is not offered in a chat that is opened again', () => {
    answer(board);
    buildOn();
    cleanup();
    resetArrivedForTests();
    render(<LiveBoardCard data={again()} />);
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(button(/undo/i)).toBeNull();
  });

  it('says so when the board was locked in the meantime', () => {
    answer(board);
    answer(longer);
    act(() => updateDashboard(saved().id, { locked: true }));
    press(/undo/i);
    expect(saved().tiles).toHaveLength(3);
    expect(screen.getByText('Chips watch is locked, so this was not undone.')).toBeTruthy();
  });
});

describe('when nothing could be saved', () => {
  const full = () =>
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

  it('says so instead of Saved, and Try again works once there is room', () => {
    full();
    answer(board);
    expect(listDashboards()).toHaveLength(0);
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.getByText('Not saved: this browser’s storage is full. Nothing changed.')).toBeTruthy();
    press(/try again/i);
    expect(screen.queryByText('Saved')).toBeNull();
    vi.restoreAllMocks();
    press(/try again/i);
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(listDashboards()).toHaveLength(1);
  });

  it('says so for the Save button in a chat that is opened again', () => {
    render(<LiveBoardCard data={board} />);
    full();
    press(/save to dashboards/i);
    expect(screen.queryByText('Saved')).toBeNull();
    expect(button(/try again/i)).toBeTruthy();
  });

  it('leaves a locked board as it is, and works once it is unlocked', () => {
    answer(board);
    act(() => updateDashboard(saved().id, { locked: true }));
    const before = saved();
    answer(again({ tiles: board.tiles.slice(0, 1) }));
    expect(saved()).toEqual(before);
    expect(screen.getByText('Chips watch is locked, so nothing changed. Unlock it, then try again.')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();
    act(() => updateDashboard(saved().id, { locked: false }));
    press(/try again/i);
    expect(saved().tiles).toHaveLength(1);
    expect(screen.getByText('Saved')).toBeTruthy();
  });
});

describe('CalendarAgenda free time', () => {
  it('draws the AI’s free slots on the week and opens a pre-filled event from one', () => {
    const start = new Date(Date.now() + 2 * 3_600_000);
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3_600_000);
    const data: CalendarAgendaArtifact = {
      connectionId: 'c1',
      canWrite: true,
      timezone: 'UTC',
      events: [],
      freeSlots: [{ start: start.toISOString(), end: end.toISOString() }],
      view: 'week'
    };
    render(<CalendarAgenda data={data} />);
    const chip = screen.getByTitle('Book something in this free time');
    fireEvent.click(chip);
    expect(screen.getByPlaceholderText('Event title')).toBeTruthy();
  });
});
