// The board pages' shared layout: a wall of large pictures leaves no near-empty last row, and what belongs under the
// subject is read after the facts when there is one column.

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BoardSplit, pageRanges, wallColumns } from './boardLayout';

describe('wallColumns', () => {
  it('stands seven pictures as four and three on a wide board, not as six and one', () => {
    expect(wallColumns(1952, 7, 290)).toBe(4);
  });

  it('fills the rows it can and keeps every column at least as wide as asked', () => {
    expect(wallColumns(1392, 8, 290)).toBe(4);
    expect(wallColumns(1392, 6, 290)).toBe(3);
    for (const width of [360, 668, 1052, 1392, 1952]) {
      for (let count = 1; count <= 14; count += 1) {
        const cols = wallColumns(width, count, 290);
        expect(cols).toBeGreaterThanOrEqual(1);
        if (cols > 1) expect((width - 16 * (cols - 1)) / cols).toBeGreaterThanOrEqual(290);
      }
    }
  });

  it('is one column on a phone, and leaves the browser to it until the wall is measured', () => {
    expect(wallColumns(358, 7, 290)).toBe(1);
    expect(wallColumns(0, 7, 290)).toBe(0);
  });
});

describe('BoardSplit', () => {
  it('reads the subject, then what is known about it, then what goes under it', () => {
    render(
      <BoardSplit asideLabel="About Mina" aside={<p>Facts</p>} below={<p>Photos</p>}>
        <p>Sheet</p>
      </BoardSplit>
    );
    const split = screen.getByRole('complementary', { name: 'About Mina' }).parentElement!;
    expect(split.textContent).toBe('SheetFactsPhotos');
  });

  it('has one grid rule per width, so none depends on the order of the stylesheet', () => {
    const { container } = render(
      <>
        <BoardSplit asideLabel="A" aside="a">
          x
        </BoardSplit>
        <BoardSplit asideLabel="B" aside="b" reading>
          y
        </BoardSplit>
      </>
    );
    for (const split of Array.from(container.children)) {
      const rules = split.className.split(/\s+/).filter((c) => c.startsWith('[@container') && c.includes(':grid-cols-'));
      expect(rules).toHaveLength(2);
      expect(rules.filter((c) => !c.includes('max-width'))).toHaveLength(1);
    }
  });
});

describe('pageRanges', () => {
  it('joins runs of three or more', () => {
    expect(pageRanges([1, 2, 4, 5, 6, 9])).toBe('1, 2, 4–6, 9');
  });
});
