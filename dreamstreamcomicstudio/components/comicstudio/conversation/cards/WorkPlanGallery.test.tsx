// The plan of work's Gallery demos (Settings → Gallery → Comic Studio): offered on an own key and on the allowance,
// running with the run under the ActivityLine (stepper and bar), the fresh card a checkpoint posts, paused, and closed.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { resetUsageStatus } from '../testing/fixtures';
import { WorkPlanGallery } from './WorkPlanGallery';

afterEach(() => {
  cleanup();
  resetUsageStatus();
});

describe('WorkPlanGallery', () => {
  it('shows every state, and the allowance demo carries no dollar', () => {
    const { container } = render(<WorkPlanGallery />);
    const figures = Array.from(container.querySelectorAll('figure'));
    expect(figures).toHaveLength(7);
    const allowance = figures.find((f) => /DreamStream’s allowance/.test(f.textContent ?? ''))!;
    expect(allowance.textContent).not.toMatch(/\$\s?\d/);
    expect(within(allowance).getByTestId('work-plan-left').textContent).toBe('63% of your usage left');
    expect(screen.getAllByRole('button', { name: /^Approve the plan of work/ })).toHaveLength(3);
    expect(container.querySelector('[data-plan-run="bar"]')).not.toBeNull();
    expect(container.querySelector('[data-plan-run="stepper"]')).not.toBeNull();
    expect(screen.getByText('Your checkpoint')).toBeInTheDocument();
    expect(screen.getByText('Replaced by a fresh plan with the rest, priced now.')).toBeInTheDocument();
    expect(screen.getByText('Done: every step of this plan ran.')).toBeInTheDocument();
  });
});
