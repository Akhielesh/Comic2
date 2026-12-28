// @vitest-environment jsdom
// The older entry point maps the board bar's results onto "created", "updated" and "nothing changed".
import { beforeEach, describe, expect, it, vi } from 'vitest';

const planDashboard = vi.fn();
vi.mock('./chatApi', () => ({ planDashboard: (...a: unknown[]) => planDashboard(...a) }));

import { ApiError } from './apiClient';
import { createDashboard, getDashboard, listDashboards } from './customDashboards';
import { runDashboardCommand } from './dashboardAi';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  planDashboard.mockReset().mockRejectedValue(new ApiError('No model is set up.', 503));
});

describe('runDashboardCommand', () => {
  it('changes the open board', async () => {
    const b = createDashboard('Desk', '⚡', [{ id: 'wx', tool: 'get_weather', args: { location: 'Paris' }, label: 'Weather · Paris', density: 'compact' }]);
    expect(await runDashboardCommand('change weather to Tokyo', b)).toEqual({ kind: 'updated', dashboardId: b.id, changedTileIds: ['wx'], message: 'Swapped Weather · Paris for Weather · Tokyo.' });
    expect(getDashboard(b.id)?.tiles[0].args).toEqual({ location: 'Tokyo' });
  });
  it('builds a board only when one is asked for, and never from a sentence it did not understand', async () => {
    const b = createDashboard('Desk', '⚡', []);
    expect((await runDashboardCommand('remove the weather', b)).kind).toBe('error');
    expect((await runDashboardCommand('quantum computing', b)).kind).toBe('error');
    expect((await runDashboardCommand('   ', b)).kind).toBe('error');
    expect(listDashboards()).toHaveLength(1);
    expect((await runDashboardCommand('plan a trip to Lisbon', b)).kind).toBe('created');
  });
});
