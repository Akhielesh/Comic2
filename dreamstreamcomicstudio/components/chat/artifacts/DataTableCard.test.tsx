// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DataTableArtifact } from '../../../apiTypes';
import { DataTableCard } from './DataTableCard';
import { toCsv } from './data/saveData';
import { gridOf, narrow, readTable, sortLines, tellTable, totalOf } from './data/tableModel';
import { windowOf } from './data/useRowWindow';
import { DensityProvider } from './kit';

afterEach(cleanup);

const dinners: DataTableArtifact = {
  title: 'Dinners',
  columns: [{ label: 'Dinner' }, { label: 'Protein (g)', kind: 'number' }, { label: 'Cost', kind: 'currency', currency: 'EUR' }],
  rows: [['Pasta', 16, 3.8], ['Curry', 18, 4.1], ['Salmon', 34, 9.6], ['Tacos', null, 7.2]]
};
const glance = (data: DataTableArtifact) => render(<DensityProvider value="compact"><DataTableCard data={data} /></DensityProvider>);

describe('what a table says', () => {
  it('reads its main column in words, with the row that has no figure', () => {
    const table = readTable(dinners);
    expect(tellTable(table, table.lines)).toBe('Most protein (g): Salmon, 34. Least: Pasta, 16. Tacos has no figure.');
    expect(tellTable(table, table.lines, 2)).toBe('Highest cost: Salmon, €9.60. Lowest: Pasta, €3.80.');
  });

  it('counts what went up and names both ends of a column of changes', () => {
    const table = readTable({ columns: [{ label: 'Name' }, { label: 'Change', kind: 'deltaPercent' }], rows: [['A', 4.2], ['B', -1.5], ['C', 0.3]] });
    expect(tellTable(table, table.lines)).toBe('2 of 3 are up. Up the most: A, +4.20%. Down the most: B, -1.50%.');
  });

  it('says nothing when there is nothing to say', () => {
    const words = readTable({ columns: [{ label: 'Name' }, { label: 'Where' }], rows: [['A', 'North'], ['B', 'South']] });
    expect(tellTable(words, words.lines)).toBe('');
    const level = readTable({ columns: [{ label: 'Name' }, { label: 'Cost', kind: 'number' }], rows: [['A', 3], ['B', 3]] });
    expect(tellTable(level, level.lines)).toBe('');
  });
});

describe('the maths behind it', () => {
  it('adds up only what can be added', () => {
    const table = readTable({
      columns: [{ label: 'City' }, { label: 'Visitors', kind: 'number' }, { label: 'Average age', kind: 'number' }, { label: 'Year', kind: 'number' }, { label: 'Share', kind: 'percent' }],
      rows: [['Rome', 120, 41, 2024, 30], ['Oslo', 80, 39, 2025, 20]]
    });
    expect(table.cols.map((c) => totalOf(table, table.lines, c))).toEqual([null, '200', null, null, null]);
  });

  it('does not add up prices in several kinds of money', () => {
    const table = readTable({ columns: [{ label: 'Item' }, { label: 'Cost', kind: 'currency' }], rows: [['A', { value: 5, currency: 'EUR' }], ['B', { value: 7, currency: 'JPY' }]] });
    expect(totalOf(table, table.lines, table.cols[1])).toBeNull();
  });

  it('keeps an empty cell and the total last whichever way it is sorted', () => {
    const table = readTable({ ...dinners, rows: [...dinners.rows, ['Total', 68, 24.7]] });
    for (const dir of ['asc', 'desc'] as const) {
      const names = sortLines(table, table.lines, { column: 1, dir }).map((l) => l.cells[0].text);
      expect(names.slice(-2)).toEqual(['Tacos', 'Total']);
    }
    expect(totalOf(table, table.lines, table.cols[2])).toBe('€24.70');
  });

  it('leaves the total of everything out of a part of the rows', () => {
    const table = readTable({ ...dinners, rows: [...dinners.rows, ['Total', 68, 24.7]] });
    expect(narrow(table.lines, 'a', {}).map((l) => l.cells[0].text)).toEqual(['Pasta', 'Salmon', 'Tacos']);
  });

  it('writes a file in which no cell can run as a formula', () => {
    const table = readTable({ columns: [{ label: 'Name' }, { label: 'Move', kind: 'number' }], rows: [['=1+1', -3], ['a, "b"', 2]] });
    expect(toCsv(gridOf(table, table.lines))).toBe("Name,Move\r\n'=1+1,-3\r\n\"a, \"\"b\"\"\",2");
  });

  it('draws only the rows near the screen', () => {
    const near = windowOf(-4000, 800, 40, 2400);
    expect(near.from).toBeLessThanOrEqual(100);
    expect(near.to).toBeGreaterThanOrEqual(120);
    expect(near.to - near.from).toBeLessThan(60);
  });
});

describe('DataTableCard', () => {
  it('answers in a glance with the sentence, the rows behind it and how many there are', () => {
    glance({ ...dinners, rows: Array.from({ length: 30 }, (_, i) => [`Dinner ${i + 1}`, 10 + i, 3 + i]) });
    expect(screen.getByText(/^Most protein \(g\): Dinner 30, 39/)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText(/The 4 highest of 30 rows, by protein \(g\)/)).toBeTruthy();
    expect(screen.queryByText(/show more/i)).toBeNull();
  });

  it('says that a table came empty', () => {
    render(<DataTableCard data={{ title: 'Nothing', columns: [{ label: 'Name' }], rows: [] }} />);
    expect(screen.getByText('This table came without any rows.')).toBeTruthy();
  });

  it('sorts from its header, and the sentence follows the column', () => {
    render(<DataTableCard data={dinners} />);
    fireEvent.click(screen.getByRole('button', { name: /^Cost/ }));
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1, 5);
    expect(rows.map((r) => r.textContent?.match(/^[A-Z][a-z]+/)?.[0])).toEqual(['Salmon', 'Tacos', 'Curry', 'Pasta']);
    expect(screen.getByRole('columnheader', { name: /Cost/ }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByText(/^Highest cost: Salmon/)).toBeTruthy();
  });

  it('searches a long table and says when nothing fits', () => {
    render(<DataTableCard data={{ ...dinners, rows: Array.from({ length: 20 }, (_, i) => [`Dinner ${i + 1}`, 10 + i, 3 + i]) }} />);
    expect(screen.getByRole('button', { name: /Show all 20 rows/ })).toBeTruthy();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'dinner 17' } });
    expect(within(screen.getByRole('table')).getByText('Dinner 17')).toBeTruthy();
    fireEvent.change(search, { target: { value: 'soup' } });
    expect(screen.getByText('No row fits that search.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all rows' }));
    expect(screen.getByText('Dinner 1')).toBeTruthy();
  });
});
