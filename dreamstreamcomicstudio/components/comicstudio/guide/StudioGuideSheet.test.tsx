// The Studio guide inside the comic (fn-coach, docs/features/first-comic-coach.md): the five steps, each a way there that
// only navigates, the step the comic is on marked, the four tips, and the coach's own switches on a first comic.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StageFacts } from '../../../shared/comic/stage';
import { StudioGuideBody } from './StudioGuideSheet';

const planFacts: StageFacts = {
  v: 1, stage: 'plan', done: ['story', 'style'], pages: 4, planned: 4, drawn: 0, current: 0, outOfDate: 0,
  drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'review_plan'
};

describe('StudioGuideBody', () => {
  it('lists the five steps in one sentence each, marks where the comic is, and each step only navigates', () => {
    const onGo = vi.fn();
    render(<StudioGuideBody facts={planFacts} voice="balanced" onGo={onGo} />);
    const steps = screen.getAllByRole('button').filter((b) => b.hasAttribute('data-guide-stage'));
    expect(steps.map((b) => b.getAttribute('data-guide-stage'))).toEqual(['story', 'style', 'plan', 'draw', 'publish']);
    const here = steps.find((b) => b.getAttribute('aria-current') === 'step')!;
    expect(here).toHaveTextContent('Pages · You are here');
    expect(here).toHaveTextContent('Read your plan. Nothing is drawn yet.');
    fireEvent.click(steps[3]);
    expect(onGo).toHaveBeenCalledWith('pages');
    fireEvent.click(steps[4]);
    expect(onGo).toHaveBeenLastCalledWith('read');
  });

  it('shows the four tips, in a young creator’s words for a young creator', () => {
    render(<StudioGuideBody facts={planFacts} voice="young" onGo={vi.fn()} />);
    const tips = screen.getByRole('heading', { name: 'Tips' }).parentElement!;
    expect(within(tips).getAllByRole('listitem')).toHaveLength(4);
    expect(tips).toHaveTextContent('Fixing a picture draws only that picture again, not the page.');
  });

  it('a first comic that skipped the coach can turn it back on; one that saw tips can see them again', () => {
    const resume = vi.fn();
    const replayTips = vi.fn();
    const { rerender } = render(<StudioGuideBody facts={planFacts} voice="balanced" onGo={vi.fn()} coach={{ prefs: { off: true }, resume, replayTips }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the coach again' }));
    expect(resume).toHaveBeenCalledTimes(1);
    rerender(<StudioGuideBody facts={planFacts} voice="balanced" onGo={vi.fn()} coach={{ prefs: { seen: ['first_page'] }, resume, replayTips }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the tips again' }));
    expect(replayTips).toHaveBeenCalledTimes(1);
    // Nothing to turn back on: no switch.
    rerender(<StudioGuideBody facts={planFacts} voice="balanced" onGo={vi.fn()} coach={{ prefs: undefined, resume, replayTips }} />);
    expect(screen.queryByRole('button', { name: /Show the/ })).toBeNull();
  });
});
