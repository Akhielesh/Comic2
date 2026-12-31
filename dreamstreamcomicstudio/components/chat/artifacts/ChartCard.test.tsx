// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChartArtifact } from '../../../apiTypes';
import { ChartCard } from './ChartCard';
import { bottomMarks, scaleOf, spreadApart } from './data/chart/axis';
import { bySize, factsOf, gapsOf, readChart, rebase, tellChart } from './data/chart/model';
import { partsOf } from './data/chart/Parts';
import { DensityProvider } from './kit';

afterEach(cleanup);

const INKS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const line = (names: Record<string, (number | null)[]>, xs: (string | number)[], more: Partial<ChartArtifact> = {}): ChartArtifact => ({
  variant: 'line',
  series: Object.entries(names).map(([name, ys]) => ({ name, points: xs.flatMap((x, i) => (ys[i] === null ? [] : [{ x, y: ys[i] as number }])) })),
  labels: xs,
  ...more
});
const say = (data: ChartArtifact) => tellChart(readChart(data, INKS)!);
const Q = ['Q1', 'Q2', 'Q3', 'Q4'];

describe('the sentence of a chart', () => {
  it('says how far one line went and where it peaked', () => {
    expect(say(line({ Sales: [10, 30, 25, 20] }, Q, { unit: '€' }))).toBe('Up 100%, from €10 (Q1) to €20 (Q4). Highest: €30, Q2.');
    expect(say(line({ Rate: [4, 5, 3, 3.5] }, Q, { unit: '%' }))).toBe('Down 0.5 points, from 4% (Q1) to 3.5% (Q4). Highest: 5%, Q2.');
  });

  it('names the low when the line went below zero', () => {
    expect(say(line({ Balance: [240, -60, 310, 390] }, Q, { unit: '€' }))).toContain('Lowest: -€60, Q2.');
  });

  it('says who passed whom, and who fell', () => {
    expect(say(line({ Web: [31, 36, 58, 72], Shop: [42, 43, 49, 30] }, Q))).toBe('Web passed Shop in Q3 and ends highest, at 72. It also grew the most, up 132%, and Shop went down 29%.');
  });

  it('does not call the days of a week a trend', () => {
    expect(say(line({ Steps: [6000, 8000, 4000] }, ['Mon', 'Tue', 'Wed'], { variant: 'bar' }))).toBe('Highest: Tue, 8,000. Lowest: Wed, 4,000. The average is about 6,000.');
  });

  it('gives the share of the largest part, and of two together', () => {
    expect(say(line({ Spent: [50, 25, 15, 10] }, ['Rent', 'Food', 'Travel', 'Books'], { variant: 'donut' }))).toBe('Rent is the largest part, 50%. With Food it makes 75%.');
  });

  it('compares names by highest and lowest, and two series by their widest gap', () => {
    expect(say(line({ Price: [30, 12, 20] }, ['Oslo', 'Rome', 'Paris'], { variant: 'bar', unit: '€' }))).toBe('Highest: Oslo, €30, 2.5 times the lowest. Lowest: Rome, €12.');
    expect(say(line({ Now: [9, 4, 7], Before: [5, 6, 6] }, ['Oslo', 'Rome', 'Paris'], { variant: 'bar' }))).toBe('Now is ahead in 2 of 3. Widest gap: Oslo, 9 and 5.');
  });

  it('reads a cloud of points only when there are enough of them', () => {
    const dots = (n: number): ChartArtifact => ({ variant: 'scatter', xLabel: 'Size (m²)', yLabel: 'Rent', series: [{ name: 'Flats', points: Array.from({ length: n }, (_, i) => ({ x: i, y: i * 2 })) }] });
    expect(say(dots(8))).toBe('8 points. Mostly, the higher the size, the higher the rent.');
    expect(say(dots(3))).toBe('3 points. Too few to read a pattern from.');
  });

  it('says so when every figure is the same, and when there is one', () => {
    expect(say(line({ A: [5, 5, 5, 5] }, Q))).toBe('Every figure is the same, 5.');
    expect(say(line({ A: [5] }, ['Q1']))).toBe('One figure: Q1, 5.');
  });
});

describe('the maths behind it', () => {
  it('leaves a missing figure open and names its place', () => {
    const chart = readChart(line({ A: [1, null, 3, 4] }, Q), INKS)!;
    expect(chart.series[0].values[1]).toBeNaN();
    expect(gapsOf(chart, chart.series)).toBe('No figure in Q2');
    // The largest step is between neighbours, never across the gap.
    expect(factsOf(readChart(line({ A: [1, null, 9, 10, 12] }, [...Q, 'Q5']), INKS)!, readChart(line({ A: [1, null, 9, 10, 12] }, [...Q, 'Q5']), INKS)!.series).find((f) => f.id === 'step')?.value).toBe('+2');
  });

  it('sets dates at their true distances', () => {
    const chart = readChart(line({ A: [1, 2, 3] }, ['2026-01-01', '2026-01-02', '2026-01-11']), INKS)!;
    expect(chart.axis).toBe('time');
    expect(chart.at[1]).toBeCloseTo(0.1, 2);
  });

  it('stands bars on zero, cuts a line that is far from it, and ends on a round step', () => {
    expect(scaleOf([30, 72], true, 4)).toEqual({ min: 0, max: 80, ticks: [0, 20, 40, 60, 80] });
    expect(scaleOf([92, 98], false, 4).min).toBeGreaterThan(80);
    expect(scaleOf([5], false, 4).min).toBeLessThan(5);
  });

  it('shows change since the first place that every line has', () => {
    const moved = rebase(readChart(line({ A: [null, 10, 15, 20], B: [4, 5, 5, 4] }, Q), INKS)!)!;
    expect(moved.series.map((s) => Math.round(s.values[3]))).toEqual([100, -20]);
    expect(moved.series[1].values[0]).toBeNaN();
    expect(rebase(readChart(line({ A: [1, 2] }, ['Q1', 'Q2']), INKS)!)).toBeNull();
  });

  it('folds the smallest parts into one, and the shares still make a whole', () => {
    const parts = partsOf(readChart(line({ A: [40, 20, 10, 9, 8, 5, 4, 3, 1] }, 'abcdefghi'.split(''), { variant: 'pie' }), INKS)!, INKS);
    expect(parts).toHaveLength(7);
    expect(parts[6].name).toBe('3 smaller ones');
    expect(parts.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 6);
  });

  it('offers stacking only where the figures can be added', () => {
    expect(readChart(line({ A: [1, 2, 3, 4], B: [1, 2, 3, 4] }, Q, { unit: 'orders' }), INKS)!.views).toContain('stacked');
    expect(readChart(line({ A: [1, 2, 3, 4], B: [1, 2, 3, 4] }, Q, { unit: '%' }), INKS)!.views).not.toContain('stacked');
  });

  it('orders names by size with the empty ones last', () => {
    const chart = readChart(line({ A: [3, 9, 5] }, ['x', 'y', 'z'], { variant: 'bar' }), INKS)!;
    expect(bySize(chart, chart.series)).toEqual([1, 2, 0]);
  });

  it('keeps words apart along the bottom and at the ends of the lines', () => {
    const marks = bottomMarks([0, 20, 40, 60, 80, 100], ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], 100);
    expect(marks[marks.length - 1].text).toBe('Jun');
    expect(marks.length).toBeLessThan(6);
    expect(spreadApart([50, 52, 51], 20, 0, 100)).toEqual([50, 90, 70]);
  });
});

describe('ChartCard', () => {
  const sales = line({ Web: [31, 36, 58, 72], Shop: [42, 43, 49, 54] }, Q, { title: 'Sales', source: { name: 'Shop records', url: 'https://example.com/a', asOf: '2026-01-05' } });

  it('answers in a glance: the sentence, one drawing and where it comes from', () => {
    render(<DensityProvider value="compact"><ChartCard data={sales} /></DensityProvider>);
    expect(screen.getByText(/^Web passed Shop in Q3/)).toBeTruthy();
    expect(screen.getAllByRole('slider')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Shop records' }).getAttribute('href')).toBe('https://example.com/a');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('says that no source was named instead of leaving it out', () => {
    render(<ChartCard data={{ ...sales, source: undefined }} />);
    expect(screen.getByText(/No source was named for these figures/)).toBeTruthy();
  });

  it('changes the drawing, and has a table of the same figures', () => {
    render(<ChartCard data={sales} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Change' }));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End' });
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('Q4. Web +132%, Shop +29%');
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }));
    expect(screen.getByRole('table').textContent).toContain('Q3');
    expect(screen.getByRole('table').textContent).toContain('58');
  });

  it('holds the other names against the one that is pressed', () => {
    render(<ChartCard data={line({ Price: [30, 12, 20] }, ['Oslo', 'Rome', 'Paris'], { title: 'Prices', variant: 'bar' })} />);
    fireEvent.click(screen.getByRole('button', { name: /Rome/ }));
    expect(screen.getByText('Held against Rome')).toBeTruthy();
    expect(screen.getByText('2.5 times as much')).toBeTruthy();
    expect(screen.getByText('67% more')).toBeTruthy();
  });

  it('follows no unsafe link', () => {
    render(<ChartCard data={{ ...sales, source: { name: 'Somewhere', url: 'javascript:alert(1)' } }} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/Somewhere/)).toBeTruthy();
  });
});
