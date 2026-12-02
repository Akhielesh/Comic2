// ux-studio-story-tab-unbounded-width: on a 2560 px screen the Story board is ~1500 px wide and its cards ran edge to
// edge (the rating control, the note field and the script; Genre, Tone and Audience 500 px apart). The cards stop at
// 60rem, left-aligned, and the Brief takes two columns once its own body is wide enough. The browser check at
// 1920x1080 and 2560x1440 is in tests/e2e/layout.smoke.spec.ts ("board: the Story cards keep a readable width").

import React, { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { STORY_BRIEF_TWO_COLUMN_PX, StoryTab } from './StoryTab';
import { SAMPLE_NOW, makeStudio } from './__fixtures__/sampleDoc';

const rect = (width: number): DOMRect =>
  ({ width, height: 400, top: 0, left: 0, right: width, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

/** Give the Brief's body a measured width (jsdom lays nothing out: everything else stays 0). */
const briefBodyWidth = (width: number) =>
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rect(this.hasAttribute('data-brief-layout') ? width : 0);
  });

/** The Brief's fields in DOM (tab and reading) order. */
const fieldOrder = () =>
  within(screen.getByRole('region', { name: 'Brief' }))
    .getAllByRole('textbox')
    .map((el) => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || el.getAttribute('placeholder'));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StoryTab width', () => {
  it('every Story card sits in one left-aligned column that stops at 60rem', () => {
    const studio = makeStudio();
    const { container } = render(<StoryTab studio={studio} doc={studio.doc!} />);
    const root = container.querySelector<HTMLElement>('[data-story-board]')!;
    expect(root).not.toBeNull();
    expect(root.className).toMatch(/(^|\s)max-w-\[60rem\](\s|$)/);
    expect(root.className).toMatch(/(^|\s)w-full(\s|$)/);
    // Left-aligned in the board: never centred.
    expect(root.className).not.toMatch(/(^|\s)mx-auto(\s|$)/);
    for (const name of ['Brief', 'Notes', 'Format', 'Spend']) expect(root.contains(screen.getByRole('region', { name }))).toBe(true);
  });

  it('a narrow Brief keeps its single column (Genre · Tone · Audience in a row from sm)', () => {
    briefBodyWidth(STORY_BRIEF_TWO_COLUMN_PX - 1);
    const studio = makeStudio();
    const { container } = render(<StoryTab studio={studio} doc={studio.doc!} />);
    const body = container.querySelector<HTMLElement>('[data-brief-layout]')!;
    expect(body).toHaveAttribute('data-brief-layout', 'stacked');
    expect(body.className).not.toMatch(/(^|\s)grid(\s|$)/);
    const meta = container.querySelector('[data-brief-details] > div')!;
    expect(meta.className).toMatch(/(^|\s)sm:grid-cols-3(\s|$)/);
  });

  it('a wide Brief takes two columns: the words, and Genre · Tone · Audience with the rating beside them', () => {
    briefBodyWidth(STORY_BRIEF_TWO_COLUMN_PX);
    const studio = makeStudio();
    const { container } = render(<StoryTab studio={studio} doc={studio.doc!} />);
    const body = container.querySelector<HTMLElement>('[data-brief-layout]')!;
    expect(body).toHaveAttribute('data-brief-layout', 'two-column');
    expect(body.className).toMatch(/(^|\s)grid-cols-\[minmax\(0,1fr\)_17rem\](\s|$)/);
    const details = container.querySelector<HTMLElement>('[data-brief-details]')!;
    expect(details.className).toMatch(/(^|\s)col-start-2(\s|$)/);
    expect(details.className).toMatch(/(^|\s)row-span-2(\s|$)/);
    // Stacked inside its 17rem column: no three-across row there.
    expect(details.querySelector(':scope > div')!.className).not.toMatch(/grid-cols-3/);
    expect(within(details).getByLabelText('Genre')).toBeInTheDocument();
    expect(within(details).getByLabelText('Audience')).toBeInTheDocument();
    expect(within(details).getByTestId('rating-picker')).toBeInTheDocument();
  });

  it('follows the Brief as it resizes, and re-renders the tab only when the layout flips', () => {
    // The Brief grows taller as a field wraps, and its width moves with every split drag: neither should re-render the
    // whole Story tab (every field, the script and the spend list) unless the layout changes.
    const size = { width: STORY_BRIEF_TWO_COLUMN_PX - 100, height: 300 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-brief-layout')
        ? ({ ...rect(size.width), height: size.height, bottom: size.height } as DOMRect)
        : rect(0);
    });
    const observed: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private entry: { callback: ResizeObserverCallback; targets: Element[] };
        constructor(callback: ResizeObserverCallback) {
          this.entry = { callback, targets: [] };
          observed.push(this.entry);
        }
        observe(el: Element) {
          this.entry.targets.push(el);
        }
        unobserve() {}
        disconnect() {
          this.entry.targets = [];
        }
      }
    );
    const resize = (next: Partial<typeof size>) => {
      Object.assign(size, next);
      act(() => {
        for (const o of observed) if (o.targets.some((t) => t.hasAttribute('data-brief-layout'))) o.callback([], {} as ResizeObserver);
      });
    };
    const studio = makeStudio();
    let commits = 0;
    const { container } = render(
      <Profiler id="story" onRender={() => void (commits += 1)}>
        <StoryTab studio={studio} doc={studio.doc!} />
      </Profiler>
    );
    const body = container.querySelector<HTMLElement>('[data-brief-layout]')!;
    expect(body).toHaveAttribute('data-brief-layout', 'stacked');
    const settled = commits;
    resize({ height: 520 });
    resize({ width: STORY_BRIEF_TWO_COLUMN_PX - 40 });
    expect(commits).toBe(settled);
    resize({ width: STORY_BRIEF_TWO_COLUMN_PX + 40 });
    expect(body).toHaveAttribute('data-brief-layout', 'two-column');
    expect(commits).toBeGreaterThan(settled);
    const flipped = commits;
    resize({ height: 260 });
    resize({ width: STORY_BRIEF_TWO_COLUMN_PX + 400 });
    expect(commits).toBe(flipped);
  });

  it('the fields keep one DOM order in both layouts, so tab and reading order never change with the width', () => {
    briefBodyWidth(STORY_BRIEF_TWO_COLUMN_PX - 1);
    const studio = makeStudio();
    const narrow = render(<StoryTab studio={studio} doc={studio.doc!} />);
    const stacked = fieldOrder();
    narrow.unmount();
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
    briefBodyWidth(STORY_BRIEF_TWO_COLUMN_PX + 200);
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    expect(fieldOrder()).toEqual(stacked);
    expect(stacked.slice(0, 5)).toEqual(['Title', 'Logline', 'Genre', 'Tone', 'Audience']);
  });
});
