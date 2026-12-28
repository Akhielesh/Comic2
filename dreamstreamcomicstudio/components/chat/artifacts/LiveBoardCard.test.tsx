import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LiveBoardCard } from './LiveBoardCard';
import { CalendarAgenda } from './CalendarAgenda';
import { OPEN_DASHBOARD_EVENT, findDashboardByKey, listDashboards } from '../../../services/customDashboards';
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

beforeEach(() => window.localStorage.clear());

describe('LiveBoardCard', () => {
  it('saves the board on arrival and opens it on request', () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_DASHBOARD_EVENT, opened);
    render(<LiveBoardCard data={board} />);
    expect(findDashboardByKey('chips-watch')?.tiles).toHaveLength(2);
    expect(screen.getByText('Saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /open dashboard/i }));
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_DASHBOARD_EVENT, opened);
  });

  it('Undo removes it, and the card offers to save it again', () => {
    render(<LiveBoardCard data={board} />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /undo/i }));
    });
    expect(findDashboardByKey('chips-watch')).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /save to dashboards/i }));
    expect(findDashboardByKey('chips-watch')).toBeTruthy();
  });

  it('the Gallery preview never touches the viewer’s dashboards', () => {
    render(<LiveBoardCard data={board} preview />);
    expect(listDashboards()).toHaveLength(0);
    expect(screen.getByText('Chips watch')).toBeTruthy();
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
    const chip = screen.getByTitle(/tap to book/i);
    fireEvent.click(chip);
    expect(screen.getByText('New event')).toBeTruthy();
  });
});
