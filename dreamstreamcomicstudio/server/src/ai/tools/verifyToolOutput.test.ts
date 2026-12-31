import { describe, it, expect } from 'vitest';
import { verifyToolOutput } from './verifyToolOutput.js';
import type { ToolExecResult } from './types.js';

// Build a render_chart result the way registry.ts does: points with a non-numeric y or
// an empty x are left out, empty series dropped. We pass RAW args + the RENDERED artifact so the verifier
// can diff them.
const chartResult = (renderedSeries: unknown[]): ToolExecResult => ({
  content: 'Rendered a bar chart.',
  artifacts: [{ type: 'chart', data: { variant: 'bar', series: renderedSeries } }]
});

describe('verifyToolOutput — render_chart', () => {
  it('does not fire on a clean chart (all finite y, all x kept)', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: 10 }, { x: 'Q2', y: 20 }] }] };
    const out = chartResult([{ points: [{ x: 'Q1', y: 10 }, { x: 'Q2', y: 20 }] }]);
    expect(verifyToolOutput('render_chart', args, out)).toBeNull();
  });

  it('does not fire on genuine zero values (0 is finite, not a coercion)', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: 0 }, { x: 'Q2', y: 0 }] }] };
    const out = chartResult([{ points: [{ x: 'Q1', y: 0 }, { x: 'Q2', y: 0 }] }]);
    expect(verifyToolOutput('render_chart', args, out)).toBeNull();
  });

  it('does not fire on a "0" string (finite via Number())', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: '0' }] }] };
    const out = chartResult([{ points: [{ x: 'Q1', y: 0 }] }]);
    expect(verifyToolOutput('render_chart', args, out)).toBeNull();
  });

  it('fires when a point was left out because its y was not a number', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: 'N/A' }, { x: 'Q2', y: 20 }] }] };
    const out = chartResult([{ points: [{ x: 'Q2', y: 20 }] }]);
    const v = verifyToolOutput('render_chart', args, out);
    expect(v?.level).toBe('warn');
    expect(v?.message).toBe('The chart leaves out 1 point without a usable number, so it does not show everything. Ask for the missing values.');
  });

  it('counts every one of them, and not a gap the model meant', () => {
    const args = { series: [{ points: [{ x: 'a', y: null }, { x: 'b', y: 'x' }, { x: 'c', y: NaN }, { x: 'd', y: 4 }] }] };
    const out = chartResult([{ points: [{ x: 'd', y: 4 }] }]);
    // null is a gap (not counted, and not blamed on its label); 'x' and NaN are not numbers.
    const message = verifyToolOutput('render_chart', args, out)?.message;
    expect(message).toMatch(/leaves out 2 points without a usable number/);
    expect(message).not.toMatch(/without a name/);
  });

  it('fires when points were dropped for an empty x-label', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: 1 }, { x: '', y: 2 }, { x: 'Q3', y: 3 }] }] };
    const out = chartResult([{ points: [{ x: 'Q1', y: 1 }, { x: 'Q3', y: 3 }] }]);
    const v = verifyToolOutput('render_chart', args, out);
    expect(v?.message).toMatch(/leaves out 1 point without a name/);
  });

  it('does not fire when there is no artifact (tool returned "no usable data")', () => {
    const args = { series: [{ points: [{ x: '', y: 'bad' }] }] };
    const out: ToolExecResult = { content: 'No usable chart data was provided.' };
    expect(verifyToolOutput('render_chart', args, out)).toBeNull();
  });

  it('does not fire when the tool already set a notice', () => {
    const args = { series: [{ points: [{ x: 'Q1', y: 'N/A' }] }] };
    const out = { ...chartResult([{ points: [{ x: 'Q1', y: 0 }] }]), notice: { level: 'warn' as const, message: 'tool said so' } };
    expect(verifyToolOutput('render_chart', args, out)).toBeNull();
  });
});

describe('verifyToolOutput — run_python', () => {
  // A script may only prepare something for the next one, and the model reads in the result that nothing was printed
  // (runPython.files.test.ts). Neither is news for the person.
  it('says nothing to the person about a script that printed nothing', () => {
    expect(verifyToolOutput('run_python', {}, { content: 'The code ran but printed nothing and produced no /output files.' })).toBeNull();
    expect(verifyToolOutput('run_python', {}, { content: '0\n' })).toBeNull();
  });
});

describe('verifyToolOutput — other tools', () => {
  it('returns null for any unhandled tool', () => {
    expect(verifyToolOutput('get_weather', {}, { content: 'sunny' })).toBeNull();
  });
});
