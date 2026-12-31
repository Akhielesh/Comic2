// @vitest-environment jsdom
// The code and the SQL exercise as someone uses them: the first look, a wrong try, a right one.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeExerciseArtifact, SqlExerciseArtifact } from '../../../apiTypes';

const js = vi.hoisted(() => ({ next: { error: undefined as string | undefined, readings: '' } }));
vi.mock('../../../services/jsRunner', () => ({
  runJavaScript: vi.fn(async (code: string) => ({ logs: js.next.readings ? [{ level: 'log', text: `${/@@checks-\w+@@/.exec(code)![0]}${js.next.readings}` }] : [], error: js.next.error }))
}));
vi.mock('../../../services/pyRunner', () => ({ runPython: vi.fn(), isPythonRuntimeLoaded: () => true }));
const sql = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../services/learnApi', () => ({ runSqlExercise: sql.run }));

import { CodePlayground } from './CodePlayground';
import { DensityProvider } from './kit';
import { SqlPlayground } from './SqlPlayground';

const code: CodeExerciseArtifact = { title: 'Filter', task: 'Make `names`.', starterCode: 'const names = [];', tests: [{ say: 'Two are left', expr: 'names.length', equals: 2 }], hints: ['First hint', 'Second hint'], solution: 'const names = [1, 2];' };
const query: SqlExerciseArtifact = { title: 'Sort', task: 'All names.', schema: 'CREATE TABLE people (id INTEGER, name TEXT);', solution: 'SELECT name FROM people' };
const wrap = (node: React.ReactNode, compact = false) => render(<DensityProvider value={compact ? 'compact' : 'detailed'}>{node}</DensityProvider>);
const run = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Run/ }));
  });
};
const rows = (...names: string[]) => ({ columns: ['name'], rows: names.map((n) => [n]), rowCount: names.length, truncated: false });

beforeEach(() => {
  window.localStorage.clear();
  sql.run.mockReset();
  js.next = { error: undefined, readings: '' };
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CodePlayground', () => {
  it('hints come one at a time, the solution only after a try', async () => {
    wrap(<CodePlayground data={code} />);
    expect(screen.queryByText('First hint')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Give me a hint' }));
    expect(screen.getByText('First hint')).toBeTruthy();
    expect(screen.queryByText('Second hint')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compare with a solution' })).toBeNull();
    js.next.readings = '[{"v":0,"t":false}]';
    await run();
    expect(screen.getByText('It is 0, and should be 2.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Compare with a solution' }));
    expect(screen.getByText(/minus is yours, plus is the solution/)).toBeTruthy();
  });

  it('the glance says it is solved, and on which try, also when it is opened again', async () => {
    const view = wrap(<CodePlayground data={code} />, true);
    js.next.readings = '[{"v":1,"t":true}]';
    await run();
    expect(screen.getByRole('status').textContent).toBe('Not yet.');
    js.next.readings = '[{"v":2,"t":true}]';
    await run();
    expect(screen.getByRole('status').textContent).toBe('Solved on the second try.');
    view.unmount();
    wrap(<CodePlayground data={code} />, true);
    expect(screen.getByRole('status').textContent).toBe('Solved on the second try.');
  });

  it('says what an error means and where', async () => {
    js.next.error = 'ReferenceError: nmaes is not defined\n at x (<anonymous>:3:1)';
    wrap(<CodePlayground data={code} />);
    await run();
    expect(screen.getByRole('status').textContent).toContain('Line 1. Nothing is called nmaes at that point.');
  });

  it('shows a language it cannot run, and says so', () => {
    wrap(<CodePlayground data={{ language: 'rust', starterCode: 'fn main() {}' }} />);
    expect(screen.queryByRole('button', { name: /Run/ })).toBeNull();
    expect(screen.getByText('rust cannot run here. The code is shown to read and copy.')).toBeTruthy();
  });
});

describe('SqlPlayground', () => {
  it('compares the rows with the answer and marks what was not asked for', async () => {
    sql.run.mockImplementation(async (_schema: string, q: string) => (q === query.solution ? rows('Ann', 'Bo') : rows('Ann', 'Cy')));
    wrap(<SqlPlayground data={query} />);
    await run();
    expect(screen.getByRole('status').textContent).toBe('One row should not be there, and one row is missing.');
    expect(screen.getByText('not asked for').closest('tr')?.textContent).toContain('Cy');
    sql.run.mockImplementation(async () => rows('Bo', 'Ann'));
    await run();
    expect(screen.getByRole('status').textContent).toBe('These are the right rows. Solved on the second try.');
    // The answer is worked out once.
    expect(sql.run.mock.calls.filter(([, q]) => q === query.solution)).toHaveLength(1);
  });

  it('a column goes into the query with a press, and a table can be looked into', async () => {
    sql.run.mockResolvedValue(rows('Ann'));
    wrap(<SqlPlayground data={query} />);
    fireEvent.click(screen.getByRole('button', { name: 'name' }));
    expect((screen.getByRole('textbox', { name: 'Your query' }) as HTMLTextAreaElement).value).toContain('SELECT name');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Look inside' }));
    });
    expect(sql.run).toHaveBeenCalledWith(query.schema, 'SELECT * FROM "people" LIMIT 20');
    expect(screen.getByText('Ann')).toBeTruthy();
  });

  it('without a solution it shows the rows and judges nothing', async () => {
    sql.run.mockResolvedValue(rows());
    wrap(<SqlPlayground data={{ ...query, solution: undefined }} />, true);
    await run();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
