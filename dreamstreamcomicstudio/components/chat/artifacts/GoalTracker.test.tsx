// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GoalTrackerArtifact } from '../../../apiTypes';
import { GoalTracker } from './GoalTracker';
import { DensityProvider } from './kit';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 20, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const goal: GoalTrackerArtifact = {
  id: 'run', title: 'Run 10 km', startDate: '2027-01-01', targetDate: '2027-04-11', metric: { label: 'Longest run', start: 2, target: 10, unit: 'km' },
  milestones: [{ id: 'a', title: 'Run a while', due: '2027-02-20', value: 6 }, { id: 'c', title: 'Race', due: '2027-04-11', value: 10 }]
};
const glance = (data: GoalTrackerArtifact) => render(<DensityProvider value="compact"><GoalTracker data={data} /></DensityProvider>);
const text = () => document.body.textContent ?? '';

describe('the goal at a glance', () => {
  it('with nothing written down says where the plan is, and takes a reading in place', () => {
    glance(goal);
    expect(text()).toContain('Nothing written down yet. The plan has 6 km by today.');
    fireEvent.click(screen.getByRole('button', { name: 'Write down where you are' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Longest run, in km' }), { target: { value: '4,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Write it down' }));
    expect(text()).toMatch(/4\.5 km, 3 weeks behind the plan|4\.5 km, \d+ (days|weeks) behind the plan/);
    expect(JSON.parse(localStorage.getItem('ds.goal.v1')!).run.log).toEqual([{ day: '2027-02-20', value: 4.5 }]);
  });
  it('keeps the day of a step on the line of the step where a row is as tall as a finger', () => {
    render(<GoalTracker data={goal} />);
    const row = screen.getByRole('checkbox', { name: 'Race' }).closest('li')!;
    expect(row.textContent).toContain('by ');
    expect(row.className).toContain('coarse:items-center');
  });
  it('without dates counts the steps, and says so when all are done', () => {
    glance({ id: 'x', title: 'Tidy up', milestones: [{ id: 'a', title: 'Kitchen' }, { id: 'b', title: 'Hall' }] });
    expect(text()).toContain('0 of 2 steps done.');
    fireEvent.click(screen.getByRole('button', { name: 'Done with it' }));
    expect(text()).toContain('Next: Hall');
    fireEvent.click(screen.getByRole('button', { name: 'Done with it' }));
    expect(text()).toContain('All steps are done.');
  });
});

describe('the whole goal', () => {
  it('ticks the steps a reading has reached, and lets one remove it again', () => {
    render(<GoalTracker data={goal} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Longest run, in km' }), { target: { value: '7' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Write it down' }).closest('form')!);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Run a while' }).checked).toBe(true);
    expect(text()).toMatch(/At this pace you reach 10 km around/);
    fireEvent.click(screen.getByRole('button', { name: 'What you wrote down, one entry' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove what you wrote down on/ }));
    expect(text()).toContain('Nothing written down yet.');
  });
  it('offers a new plan only when it is behind', () => {
    render(<GoalTracker data={{ ...goal, readings: [{ day: '2027-02-20', value: 3 }] }} />);
    const sent: string[] = [];
    const hear = (e: Event) => sent.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:send', hear);
    fireEvent.click(screen.getByRole('button', { name: 'Make a new plan from here' }));
    window.removeEventListener('dreamstream:send', hear);
    expect(sent[0]).toContain('I am at 3 km and the plan had 6 km');
    cleanup();
    localStorage.clear();
    render(<GoalTracker data={{ ...goal, readings: [{ day: '2027-02-20', value: 9 }] }} />);
    expect(screen.queryByRole('button', { name: 'Make a new plan from here' })).toBeNull();
  });
  it('refuses words where a number belongs', () => {
    render(<GoalTracker data={goal} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Longest run, in km' }), { target: { value: 'far' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Write it down' }).disabled).toBe(true);
  });
});
