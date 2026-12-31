// @vitest-environment node
// plan_trip as a recipe or the agent team gets it: the same engine and the same board, with no model to lend it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { TripRun, TripRunDeps } from '../trip/contract.js';

const engine = vi.hoisted(() => ({ runTrip: vi.fn() }));
vi.mock('../trip/engine.js', () => engine);
import { resolveTools } from './registry.js';

const [tool] = resolveTools(['plan_trip'], { timezone: 'America/Chicago', location: { city: 'Chicago', country: 'US' }, savesBoards: true });

describe('plan_trip outside a chat turn', () => {
  beforeEach(() => engine.runTrip.mockReset());

  it('researches the trip and gives one trip board, never a hand-written itinerary or a second live board', async () => {
    const board = sampleTripBoard();
    engine.runTrip.mockResolvedValue({ ok: true, board, digest: 'Fares from $500 [f1].' } satisfies TripRun);
    const out = await tool.execute({ stops: ['Lisbon, Portugal'] });
    expect(out.artifacts?.map((a) => a.type)).toEqual(['trip_board']);
    expect(out.artifacts![0].data).toBe(board);
    expect(out.content).toContain('Fares from $500 [f1].');
    expect(out.usage).toBeUndefined();
  });

  it('starts from where they are, and has no model to copy facts out of pages', async () => {
    let deps!: TripRunDeps;
    engine.runTrip.mockImplementation(async (_args: unknown, given: TripRunDeps) => {
      deps = given;
      return { ok: false, say: 'Where to?' };
    });
    expect(await tool.execute({ stops: [] })).toMatchObject({ content: 'Where to?', failure: 'input' });
    expect(deps.home).toMatchObject({ city: 'Chicago', country: 'US', timezone: 'America/Chicago' });
    expect(deps.base).toBeUndefined();
    expect(await deps.ask('system', 'user', 100)).toBeNull();
  });
});
