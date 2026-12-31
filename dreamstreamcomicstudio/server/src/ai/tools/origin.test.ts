import { describe, expect, it } from 'vitest';
import type { ChartArtifact, MetricBoardArtifact } from '../../../../apiTypes.js';
import { originOf } from './origin.js';
import { resolveTools } from './registry.js';

const run = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const out = await resolveTools([name])[0].execute(args);
  return out.artifacts![0].data as T;
};

describe('where the figures of a card come from', () => {
  it('names nothing when nothing was named', () => {
    expect(originOf({})).toBeUndefined();
    expect(originOf(undefined)).toBeUndefined();
    expect(originOf({ source: '  ', sourceUrl: 'not an address' })).toBeUndefined();
  });

  it('keeps a real link, takes its site as the name, and drops any other kind of link', () => {
    expect(originOf({ sourceUrl: 'https://www.example.org/table' })).toEqual({ name: 'example.org', url: 'https://www.example.org/table', asOf: undefined });
    expect(originOf({ source: 'A report', sourceUrl: 'javascript:alert(1)' })).toEqual({ name: 'A report', url: undefined, asOf: undefined });
  });

  it('bounds what it was given', () => {
    expect(originOf({ source: 'x'.repeat(500), asOf: 'Q4   2025' })).toEqual({ name: 'x'.repeat(120), url: undefined, asOf: 'Q4 2025' });
  });

  it('reaches the chart, with the places that have no figure', async () => {
    const chart = await run<ChartArtifact>('render_chart', { variant: 'line', source: 'Shop records', asOf: '2026-01-31', series: [{ points: [{ x: 'Jan', y: 1 }, { x: 'Feb' }, { x: 'Mar', y: null }, { x: 'Apr', y: 0 }] }] });
    expect(chart.labels).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
    expect(chart.series[0].points).toEqual([{ x: 'Jan', y: 1 }, { x: 'Apr', y: 0 }]);
    expect(chart.source).toMatchObject({ name: 'Shop records', asOf: '2026-01-31' });
    const whole = await run<ChartArtifact>('render_chart', { variant: 'bar', series: [{ points: [{ x: 'Jan', y: 1 }] }] });
    expect(whole.labels).toBeUndefined();
    expect(whole.source).toBeUndefined();
  });

  it('reaches the board of numbers, with what the changes are measured against', async () => {
    const board = await run<MetricBoardArtifact>('show_metrics', { comparedWith: 'the 30 days before', source: 'Site log', tiles: [{ label: 'Visits', value: 10, deltaPercent: 4 }] });
    expect(board.comparedWith).toBe('the 30 days before');
    expect(board.source?.name).toBe('Site log');
  });
});
