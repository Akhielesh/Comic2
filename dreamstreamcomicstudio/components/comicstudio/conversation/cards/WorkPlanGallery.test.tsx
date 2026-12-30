// The Gallery demos of a comic's run and of the Book card (Settings → Gallery → Comic Studio): offered on an own key and on the allowance,
// running with the run under the ActivityLine (stepper and bar), the fresh card a checkpoint posts, paused (Resume and
// End plan on the card), and closed; then the Book card on an own key, moved by a reply, waiting for a look, on the
// allowance in the simple voice, and for a young creator who is short.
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
    expect(figures).toHaveLength(12);
    const allowance = figures.find((f) => /DreamStream’s allowance/.test(f.textContent ?? ''))!;
    expect(allowance.textContent).not.toMatch(/\$\s?\d/);
    expect(within(allowance).getByTestId('work-plan-left').textContent).toBe('63% of your usage left');
    expect(screen.getAllByRole('button', { name: /^Approve · .*, every step$/ })).toHaveLength(3);
    expect(container.querySelector('[data-plan-run="bar"]')).not.toBeNull();
    expect(container.querySelector('[data-plan-run="stepper"]')).not.toBeNull();
    expect(screen.getByText('You asked to look first')).toBeInTheDocument();
    expect(screen.getByText('A newer price replaced this one.')).toBeInTheDocument();
    expect(screen.getByText('Done. Every step ran.')).toBeInTheDocument();
    expect(screen.getByText('Ended. Anything it already made is kept.')).toBeInTheDocument();
    // The paused plan's card is its one home: Resume (what is left) and End plan.
    const paused = figures.find((f) => /Paused with Stop/.test(f.textContent ?? ''))!;
    expect(within(paused).getByRole('button', { name: /^Resume\b.*, what is left$/ })).toBeInTheDocument();
    expect(within(paused).getByRole('button', { name: 'End plan' })).toBeInTheDocument();
    // The writer's plan is a paid row: it reads its price (and its at-most), never Free.
    const key = figures.find((f) => /offered on an own key/.test(f.textContent ?? ''))!;
    expect(within(key).getAllByTestId('work-step-price')[0].textContent).toBe('≈ $0.03, up to $0.09');
  });

  it('the Book card: Approve in dollars on an own key, Make it! in shares on the allowance, the shorter book for a young creator', () => {
    const { container } = render(<WorkPlanGallery />);
    const figures = Array.from(container.querySelectorAll('figure'));
    const books = figures.filter((f) => /^Book card/.test(f.textContent ?? ''));
    expect(books).toHaveLength(5);
    for (const f of books) expect(within(f).getByRole('region', { name: 'Your book' })).toBeInTheDocument();
    const [onKey, moved, waiting, onAllowance, short] = books;
    expect(moved.querySelector('[data-book-moved]')).toHaveTextContent('6 pages now, so it went from ≈ $0.50 to ≈ $0.66.');
    expect(within(waiting).queryAllByRole('button')).toHaveLength(0);
    expect(waiting).toHaveTextContent('Your book waits for your look.');
    expect(within(onKey).getByRole('button', { name: /^Approve · .*, the whole book$/ })).toBeInTheDocument();
    expect(onKey.textContent).toMatch(/\$\d/);
    expect(within(onAllowance).getByRole('button', { name: /^Make it! · .*, the whole book$/ })).toBeInTheDocument();
    expect(onAllowance.textContent).not.toMatch(/\$\s?\d/);
    expect(short.querySelector('[data-book-short]')).toHaveTextContent('Ask a grown-up for more.');
    expect(short.textContent).not.toMatch(/\$\s?\d/);
    expect(within(short).queryByRole('button', { name: /get more|top up|buy/i })).toBeNull();
  });
});
