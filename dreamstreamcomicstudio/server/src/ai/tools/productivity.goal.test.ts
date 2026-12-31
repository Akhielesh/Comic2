// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { GoalTrackerArtifact } from '../../../../apiTypes.js';
import { goalTrackerTool } from './productivity.js';

const make = async (args: Record<string, unknown>) => {
  const r = await goalTrackerTool.execute({ title: 'Run', milestones: [{ title: 'Start' }], ...args } as never, undefined as never);
  return (r as { artifacts?: { data: GoalTrackerArtifact }[] }).artifacts?.[0]?.data;
};
describe('create_goal_tracker', () => {
  it('starts today when no day is given, and keeps the points of the plan', async () => {
    const g = await make({ targetDate: '2027-05-01T10:00:00Z', milestones: [{ title: 'Six', due: '2027-03-01', value: 6, doneOn: 'yesterday' }] });
    expect(g?.startDate).toBe(new Date().toISOString().slice(0, 10));
    expect(g?.targetDate).toBe('2027-05-01');
    expect(g?.milestones[0]).toMatchObject({ due: '2027-03-01', value: 6 });
    expect(g?.milestones[0].doneOn).toBeUndefined();
  });
  it('leaves out dates and readings that are none', async () => {
    const g = await make({ targetDate: 'next spring', readings: [{ day: '2027-02-31', value: 3 }, { day: '2027-02-01', value: 'much' }, { day: '2027-02-01', value: 4 }] });
    expect(g?.targetDate).toBeUndefined();
    expect(g?.readings).toEqual([{ day: '2027-02-01', value: 4 }]);
  });
});
