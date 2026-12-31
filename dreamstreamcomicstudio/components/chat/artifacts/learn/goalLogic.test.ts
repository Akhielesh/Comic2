// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { GoalTrackerArtifact } from '../../../../apiTypes';
import { actualOf, amount, dayNumber, daysText, isMoney, loadGoal, NO_ENTRY, paceOf, planAt, planDay, planOf, saveGoal, withReading, withTold } from './goalLogic';

const n = (iso: string) => dayNumber(iso)!;
const run: GoalTrackerArtifact = {
  id: 'run', title: 'Run', startDate: '2027-01-01', targetDate: '2027-04-11', metric: { label: 'Longest run', start: 2, target: 10, unit: 'km' },
  milestones: [{ id: 'a', title: 'Four', due: '2027-02-20', value: 4 }, { id: 'b', title: 'Sign up', due: '2027-02-25' }, { id: 'c', title: 'Race', due: '2027-04-11', value: 10 }]
};
const log = (...r: [string, number][]) => ({ ...NO_ENTRY, log: r.map(([day, value]) => ({ day, value })) });
beforeEach(() => localStorage.clear());

describe('the plan', () => {
  it('runs through the milestones that have a value, not straight to the goal', () => {
    const plan = planOf(run)!;
    expect(plan.points.map((p) => p.value)).toEqual([2, 4, 10]);
    expect(planAt(plan, n('2027-01-26'))).toBe(3);
    expect(planDay(plan, 3)).toBe(n('2027-01-26'));
    expect(planDay(plan, 1)).toBe(plan.first);
    expect(planDay(plan, 12)).toBe(plan.last);
  });
  it('works downwards too', () => {
    const plan = planOf({ ...run, milestones: [], metric: { label: 'Minutes', start: 70, target: 60 } })!;
    expect(planAt(plan, n('2027-02-20'))).toBe(65);
    expect(paceOf(plan, log(['2027-02-10', 64]), n('2027-02-10'))).toMatchObject({ state: 'ahead', days: 20 });
  });
  it('is not drawn without dates, and leaves out a point that would turn it round', () => {
    expect(planOf({ ...run, startDate: undefined })).toBeNull();
    expect(planOf({ ...run, targetDate: '2026-01-01', milestones: [] })).toBeNull();
    expect(planOf({ ...run, milestones: [{ id: 'x', title: 'Odd', due: '2027-02-01', value: 40 }] })!.points).toHaveLength(2);
  });
});

describe('where one is', () => {
  it('says nothing before anything is written down', () => expect(paceOf(planOf(run)!, NO_ENTRY, n('2027-02-01'))).toBeNull());
  it('counts the distance in days, and the day it is reached at this pace', () => {
    const plan = planOf(run)!;
    expect(paceOf(plan, log(['2027-01-26', 4]), n('2027-01-26'))).toMatchObject({ state: 'ahead', days: 25, planned: 3, reach: n('2027-01-26') + 75 });
    expect(paceOf(plan, log(['2027-02-20', 3]), n('2027-02-20'))).toMatchObject({ state: 'behind', days: -25 });
    expect(paceOf(plan, log(['2027-01-26', 3]), n('2027-01-26'))!.state).toBe('on');
    expect(paceOf(plan, log(['2027-01-26', 10.2]), n('2027-01-26'))).toMatchObject({ state: 'there', reach: null });
  });
  it('makes no forecast from less than a week, or from standing still', () => {
    const plan = planOf(run)!;
    expect(paceOf(plan, log(['2027-01-04', 3]), n('2027-01-04'))!.reach).toBeNull();
    expect(paceOf(plan, log(['2027-02-04', 2]), n('2027-02-04'))!.reach).toBeNull();
  });
  it('counts steps where there is no metric', () => {
    const plan = planOf({ ...run, metric: undefined })!;
    expect(plan).toMatchObject({ by: 'steps', target: 3 });
    const today = n('2027-03-01');
    expect(paceOf(plan, { done: { a: Date.UTC(2027, 0, 30, 12) }, log: [] }, today)).toMatchObject({ value: 1, planned: 2, state: 'behind' });
    // One was ticked before the day was kept: only today's count is drawn.
    expect(actualOf(plan, { done: { a: 0 }, log: [] }, today)).toEqual([{ day: plan.first, value: 0 }, { day: today, value: 1 }]);
  });
});

describe('what is kept', () => {
  it('reads the list older cards kept, and survives rubbish', () => {
    localStorage.setItem('ds.goal.v1', JSON.stringify({ run: ['a'], odd: { log: [{ day: 'x', value: 1 }, { day: '2027-01-02', value: 3 }] } }));
    expect(loadGoal('run').done).toEqual({ a: 0 });
    expect(loadGoal('odd').log).toHaveLength(1);
    saveGoal('new', log(['2027-01-02', 3]));
    expect(loadGoal('run').done).toEqual({ a: 0 });
    localStorage.setItem('ds.goal.v1', '{');
    expect(loadGoal('run')).toEqual(NO_ENTRY);
  });
  it('keeps one reading a day, and takes in once what was told in the chat', () => {
    expect(withReading([{ day: '2027-01-02', value: 3 }], { day: '2027-01-02', value: 4 })).toEqual([{ day: '2027-01-02', value: 4 }]);
    const told = { ...run, readings: [{ day: '2027-01-05', value: 3 }] };
    const first = withTold(NO_ENTRY, told);
    expect(first.log).toHaveLength(1);
    expect(withTold({ ...first, log: [] }, told).log).toHaveLength(0);
  });
});

it('writes amounts and spans as one says them', () => {
  expect(amount(5.25, 'km')).toBe('5.3 km');
  expect(amount(1200, '$')).toBe('$1,200');
  expect(amount(45, '%')).toBe('45%');
  expect([daysText(1), daysText(-9), daysText(21), daysText(90)]).toEqual(['1 day', '9 days', '3 weeks', '3 months']);
  expect([isMoney('$'), isMoney('EUR'), isMoney('km'), isMoney(undefined)]).toEqual([true, true, false, false]);
});
