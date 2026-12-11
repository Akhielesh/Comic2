// The Series Gallery demo (Settings → Gallery → Comic Studio): the next-issue card in both modes, a series' stacked card
// beside a lone comic's, and issue 2's title and Previously… pages; no dollar anywhere and nothing sent.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import SeriesGallery from './SeriesGallery';

afterEach(cleanup);

describe('SeriesGallery', () => {
  it('shows the card, the stack and the first pages, in words, with no dollar', () => {
    const { container } = render(<SeriesGallery />);
    expect(container.textContent).not.toMatch(/\$\s?\d/);
    expect(container.querySelectorAll('[data-card="next_issue"]')).toHaveLength(2);
    expect(container.textContent).toContain('Start issue 2');
    expect(container.textContent).toContain('Make this a series');
    const stack = container.querySelector('[data-slot="my-comic-card"][data-series="3"]');
    expect((stack?.textContent ?? '').replace(/\u00a0/g, ' ')).toContain('3 issues · Issue 3 drawing');
    const plates = Array.from(container.querySelectorAll('svg[aria-label]')).map((s) => s.getAttribute('aria-label') ?? '');
    expect(plates.some((label) => label.startsWith('Title page: Issue 2 of Mira and the Lantern Market'))).toBe(true);
    expect(plates.some((label) => label.startsWith('Previously: Mira found the lantern'))).toBe(true);
  });
});
