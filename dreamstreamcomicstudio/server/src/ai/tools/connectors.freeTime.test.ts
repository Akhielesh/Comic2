import { describe, it, expect, vi } from 'vitest';

// calendar_find_free_time never advertises availability over events it did not read: the agenda
// returns at most 50 events with no paging, so a full page limits the window to the last event seen.
vi.mock('../../connectors/index.js', () => ({ connectorRegistry: { get: vi.fn() } }));
vi.mock('../../connectors/store.js', () => ({
  getActiveConnection: vi.fn(),
  toConnectionRef: (r: any) => ({ id: r.id, userId: r.user_id, connectorId: r.connector_id, accountIdentifier: r.account_identifier, grantedScopes: [], metadata: {} })
}));
vi.mock('../../connectors/credentials.js', () => ({ getValidAccessToken: vi.fn(async () => 'tok') }));
vi.mock('../../connectors/retrieval.js', () => ({ retrieveItems: vi.fn() }));

import { buildConnectorTool } from './connectors.js';
import { connectorRegistry } from '../../connectors/index.js';
import * as store from '../../connectors/store.js';

const row = { id: 'c1', user_id: 'u1', connector_id: 'google_calendar', status: 'connected', account_identifier: 'a@b.com', granted_scopes: [], metadata: {} };
const HOUR = 3_600_000;

const withAgenda = (events: { start: string; end: string; title: string }[]) => {
  vi.mocked(store.getActiveConnection).mockResolvedValue(row as never);
  vi.mocked(connectorRegistry.get).mockReturnValue({
    metadata: { capabilities: {} },
    fetch: vi.fn(async () => ({ events, timezone: 'UTC', window: { timeMin: new Date().toISOString(), timeMax: new Date(Date.now() + 7 * 24 * HOUR).toISOString() } }))
  } as never);
};

describe('calendar_find_free_time', () => {
  it('a full page of events: free time stops at the last event read, and the model is told', async () => {
    const base = Date.now() + 24 * HOUR;
    const events = Array.from({ length: 50 }, (_, i) => ({
      start: new Date(base + i * 20 * 60_000).toISOString(),
      end: new Date(base + i * 20 * 60_000 + 10 * 60_000).toISOString(),
      title: `Busy ${i}`
    }));
    withAgenda(events);
    const out = await buildConnectorTool('calendar_find_free_time', { userId: 'u1', timezone: 'UTC' })!.execute({ days: 7, includeWeekends: true });
    const data = out.artifacts?.[0]?.data as { freeSlots: { start: string; end: string }[]; window: { timeMax: string } };
    const lastStart = Date.parse(events[49].start);
    for (const s of data.freeSlots) expect(Date.parse(s.end)).toBeLessThanOrEqual(lastStart);
    expect(Date.parse(data.window.timeMax)).toBe(lastStart);
    expect(out.content).toMatch(/only the first 50 events were read/);
  });

  it('a partial page searches the whole window', async () => {
    withAgenda([{ start: new Date(Date.now() + 26 * HOUR).toISOString(), end: new Date(Date.now() + 27 * HOUR).toISOString(), title: 'One' }]);
    const out = await buildConnectorTool('calendar_find_free_time', { userId: 'u1', timezone: 'UTC' })!.execute({ days: 7, includeWeekends: true });
    expect(out.content).not.toMatch(/only the first/);
    const data = out.artifacts?.[0]?.data as { freeSlots: unknown[] };
    expect(data.freeSlots.length).toBeGreaterThan(5);
  });
});
