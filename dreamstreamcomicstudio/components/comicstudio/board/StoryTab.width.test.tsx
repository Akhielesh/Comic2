// Story is read: on a wide board its words keep a line one can read and the pages take the space beside them, by the
// board's own width (container queries, so nothing here measures). The browser check at 1920x1080 and 2560x1440 is in
// tests/e2e/layout.smoke.spec.ts ("board: the Story words keep a readable width").

import { readFileSync } from 'node:fs';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { StoryTab } from './StoryTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('StoryTab width', () => {
  it('the words stop at 42rem on a wide board and the pages take the rest', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const aside = screen.getByRole('complementary', { name: 'Pages' });
    const split = aside.parentElement!;
    expect(split.contains(screen.getByRole('region', { name: 'Brief' }))).toBe(true);
    expect(split).toHaveClass('board-split-reading');
    const css = readFileSync('components/comicstudio/board/boardPages.css', 'utf8');
    // One column until the board is wide enough, then the words stop at 42rem.
    expect(css).toMatch(/\.board-split-reading,[^{]*\{\s*grid-template-columns: minmax\(0, 1fr\);/);
    expect(css).toMatch(/@container \(min-width: 1240px\) \{\s*\.board-split-reading \{ grid-template-columns: minmax\(0, 42rem\) minmax\(0, 1fr\); \}/);
  });

  it('the words come first, in one order at every width: title, logline, premise, then the facts', () => {
    const studio = makeStudio();
    const { container } = render(<StoryTab studio={studio} doc={studio.doc!} />);
    const order = within(container)
      .getAllByRole('textbox')
      .map((el) => el.getAttribute('aria-label') || document.querySelector(`label[for="${el.id}"]`)?.textContent);
    expect(order.slice(0, 7)).toEqual(['Title', 'Logline', 'Premise', 'Setting', 'Genre', 'Tone', 'Audience']);
  });

  it('a comic without pages says where they will land instead of leaving the space empty', () => {
    const doc = makeSampleDoc((d) => (d.pages = []));
    render(<StoryTab studio={makeStudio(doc)} doc={doc} />);
    expect(screen.getByRole('complementary', { name: 'Pages' })).toHaveTextContent('The pages land here once the story is planned');
  });
});
