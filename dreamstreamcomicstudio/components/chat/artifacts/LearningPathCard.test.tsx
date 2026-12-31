// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LearningPathArtifact } from '../../../apiTypes';
import { DensityProvider } from './kit';
import { finishDay, loadDone, minutesText, pathState, stepsOf, whyNext } from './learn/pathLogic';
import { LearningPathCard } from './LearningPathCard';

const path: LearningPathArtifact = {
  id: 'p1', title: 'Spanish',
  modules: [
    { id: 'a', title: 'Sounds', steps: [{ id: 'a1', kind: 'read', title: 'Vowels', content: 'Five of them.', estMinutes: 10 }, { id: 'a2', kind: 'quiz', title: 'Check', prompt: 'Quiz me on vowels.', estMinutes: 20 }] },
    { id: 'b', title: 'Food', estMinutes: 50, steps: [{ id: 'b1', kind: 'practice', title: 'Order', prompt: 'Play a waiter.', estMinutes: 20, why: 'It uses it all.' }, { id: 'b2', kind: 'practice', title: 'Pay' }] }
  ]
};
const show = (data: LearningPathArtifact, compact = false) => render(<DensityProvider value={compact ? 'compact' : 'detailed'}><LearningPathCard data={data} /></DensityProvider>);

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the plan', () => {
  it('shares what is left of a part among the steps nobody timed', () => {
    expect(stepsOf(path.modules).map((s) => s.minutes)).toEqual([10, 20, 20, 30]);
    expect(stepsOf([{ id: 'x', title: 'X', steps: [{ id: '1', kind: 'read', title: 'One' }] }])[0].minutes).toBeNull();
  });
  it('knows what is next, what is left and why', () => {
    const s = pathState(path.modules, { a1: 0 });
    expect([s.next?.id, s.doneCount, s.minutesLeft]).toEqual(['a2', 1, 70]);
    expect(whyNext(s.next!, s)).toBe('It is the last step of “Sounds”.');
    const t = pathState(path.modules, { a1: 0, a2: 0 });
    expect(whyNext(t.next!, t)).toBe('It uses it all.');
  });
  it('counts today when it says the day it is done', () => {
    const now = new Date(2027, 0, 30, 20).getTime();
    expect(finishDay(70, 30, now)).toEqual({ days: 3, at: '2027-02-01' });
    expect(finishDay(5, 30, now)).toEqual({ days: 1, at: '2027-01-30' });
    expect([minutesText(45), minutesText(120), minutesText(135)]).toEqual(['45 min', '2 h', '2 h 15 min']);
  });
});

describe('LearningPathCard', () => {
  it('the glance opens the lesson in place, and moves on when it is read', () => {
    show(path, true);
    expect(screen.queryByText('Five of them.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the lesson' }));
    expect(screen.getByText('Five of them.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I have read it' }));
    expect(screen.getByText('Check')).toBeTruthy();
    expect(Object.keys(loadDone('p1'))).toEqual(['a1']);
    expect(loadDone('p1').a1).toBeGreaterThan(0);
  });

  it('a step the chat makes is asked for in the chat', () => {
    const asked = vi.fn();
    const hear = (e: Event) => asked((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:send', hear);
    window.localStorage.setItem('ds.learning.progress.v1', JSON.stringify({ p1: ['a1'] }));
    show(path, true);
    fireEvent.click(screen.getByRole('button', { name: 'Start the quiz' }));
    window.removeEventListener('dreamstream:send', hear);
    expect(asked).toHaveBeenCalledWith('Quiz me on vowels.');
  });

  it('ticks a step off, and takes it back', () => {
    show(path);
    const box = screen.getByRole('checkbox', { name: 'Check, done' });
    fireEvent.click(box);
    expect(box.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box);
    expect(loadDone('p1')).toEqual({});
  });

  it('more minutes a day bring the end closer', () => {
    show(path);
    expect(screen.getByText('That is 3 days of study, today included.')).toBeTruthy();
    fireEvent.change(screen.getByRole('slider', { name: 'Minutes a day' }), { target: { value: '80' } });
    expect(screen.getByText('That is one sitting.')).toBeTruthy();
  });

  it('says so when everything is done, and shows nothing for an empty plan', () => {
    window.localStorage.setItem('ds.learning.progress.v1', JSON.stringify({ p1: { a1: true, a2: true, b1: true, b2: true } }));
    show(path, true);
    expect(screen.getByText('All 4 steps done. That was Spanish.')).toBeTruthy();
    cleanup();
    expect(show({ ...path, modules: [] }).container.textContent).toBe('');
  });
});
