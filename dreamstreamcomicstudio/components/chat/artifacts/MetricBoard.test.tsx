// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MetricBoardArtifact, MetricTile } from '../../../apiTypes';
import { readMetrics, tellMetrics } from './data/metricModel';
import { DensityProvider } from './kit';
import { MetricBoard } from './MetricBoard';

afterEach(cleanup);
const say = (...tiles: MetricTile[]) => tellMetrics(readMetrics({ tiles }));

describe('what a board of numbers says', () => {
  it('names what needs a look before what went well', () => {
    expect(say({ label: 'Visitors', value: 9, deltaPercent: 6, goodWhen: 'up' }, { label: 'Errors', value: 12, deltaPercent: 50, goodWhen: 'down' })).toBe('Worth a look: errors, up 50%. Visitors got better, up 6%.');
    expect(say({ label: 'A', value: 1, deltaPercent: 6, goodWhen: 'up' }, { label: 'B', value: 1, deltaPercent: -9, goodWhen: 'down' })).toBe('Both got better. B moved the most, down 9%.');
  });

  it('takes no side when nobody said which way is good', () => {
    expect(say({ label: 'A', value: 1, deltaPercent: 6 }, { label: 'B', value: 1, deltaPercent: -9 }, { label: 'C', value: 1 })).toBe('1 went up and 1 went down. B moved the most, down 9%.');
    expect(say({ label: 'A', value: 1, delta: 3 }, { label: 'C', value: 1 })).toBe('A went up 3.');
    expect(say({ label: 'A', value: 1, delta: 0 })).toBe('Nothing changed.');
  });

  it('compares goals, and says nothing about plain facts', () => {
    expect(say({ label: 'Books', value: 18, progress: { value: 18, max: 24 } }, { label: 'Walks', value: 1, progress: { value: 1, max: 10 } })).toBe('Furthest along: books, 75%. Least: walks, 10%.');
    expect(say({ label: 'Licence', value: 'MIT' }, { label: 'Version', value: '3.25.4' })).toBe('');
  });

  it('tells a figure from a name, and a missing one from both', () => {
    const [figure, name, none, money] = readMetrics({ tiles: [{ label: 'a', value: 1234567 }, { label: 'b', value: 'MIT' }, { label: 'c', value: '—' }, { label: 'd', value: 72, unit: '€' }] });
    expect([figure.value, figure.counts]).toEqual(['1.2M', true]);
    expect(name.counts).toBe(false);
    expect([none.value, none.missing]).toEqual(['Not given', true]);
    expect(money.value).toBe('€72');
  });
});

describe('MetricBoard', () => {
  const board: MetricBoardArtifact = {
    title: 'Site',
    tiles: [
      { label: 'Visitors', value: 84230, delta: 5120, deltaPercent: 6.5, goodWhen: 'up', spark: [60, 62, 65, 78] },
      { label: 'Errors', value: 12, deltaPercent: 50, goodWhen: 'down' }
    ]
  };

  it('answers in a glance and admits what was not said', () => {
    render(<DensityProvider value="compact"><MetricBoard data={board} /></DensityProvider>);
    expect(screen.getByText(/^Worth a look: errors/)).toBeTruthy();
    expect(screen.getByText('84,230')).toBeTruthy();
    expect(screen.getByText(/What the changes are measured against was not said\. No source was named/)).toBeTruthy();
  });

  it('names what the changes are measured against', () => {
    render(<MetricBoard data={{ ...board, comparedWith: 'the 30 days before', source: { name: 'Site log' } }} />);
    expect(screen.getByText(/Changes are against the 30 days before\. Source: Site log/)).toBeTruthy();
  });

  it('opens the trail of one number and puts the changes on one scale', () => {
    render(<MetricBoard data={board} />);
    const row = screen.getByRole('button', { name: /Visitors/ });
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const plot = screen.getByRole('slider', { name: 'Visitors' });
    fireEvent.keyDown(plot, { key: 'End' });
    expect(plot.getAttribute('aria-valuetext')).toBe('latest. 78');
    fireEvent.click(screen.getByRole('radio', { name: 'Changes' }));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ErrorsThe wrong way+50%', 'VisitorsThe right way+6.5%']);
  });
});
