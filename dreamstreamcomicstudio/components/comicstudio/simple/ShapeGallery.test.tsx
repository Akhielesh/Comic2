// The right book Gallery demos (Settings → Gallery → Comic Studio): Shape tiles at 320 (88 px), sideways (compact), a
// tablet (128 px) and a desktop (160 px), and the picture starters as a swipe row and three across; no dollar anywhere,
// and a tap in one demo moves only its own check.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ShapeGallery } from './ShapeGallery';

afterEach(cleanup);

const figure = (container: HTMLElement, re: RegExp) => Array.from(container.querySelectorAll('figure')).find((f) => re.test(f.textContent ?? ''))!;

describe('ShapeGallery', () => {
  it('shows every demo at its size, in words, with no dollar', () => {
    const { container } = render(<ShapeGallery />);
    expect(container.querySelectorAll('figure')).toHaveLength(6);
    expect(container.textContent).not.toMatch(/\$\s?\d/);
    expect(figure(container, /a phone at 320/).querySelector('[data-shape-tiles]')).toHaveAttribute('data-tile-px', '88');
    expect(figure(container, /held sideways/).querySelector('[data-shape-tiles]')).toHaveAttribute('data-compact', 'true');
    expect(figure(container, /a tablet \(128/).querySelector('[data-shape-tiles]')).toHaveAttribute('data-tile-px', '128');
    expect(figure(container, /a desktop \(160/).querySelector('[data-shape-tiles]')).toHaveAttribute('data-tile-px', '160');
    expect(figure(container, /Picture starters · a phone/).querySelector('[data-story-seeds]')).toHaveAttribute('data-story-seeds', 'swipe');
    expect(figure(container, /Picture starters · a tablet/).querySelector('[data-story-seeds]')).toHaveAttribute('data-story-seeds', 'grid');
  });

  it('a tap moves its own demo’s check only; a starter shows the words it would send', () => {
    const { container } = render(<ShapeGallery />);
    const phone = figure(container, /a phone at 320/);
    const desk = figure(container, /a desktop \(160/);
    fireEvent.click(within(within(phone).getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: /^8 pages/ }));
    expect(within(within(phone).getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^8 pages/);
    expect(within(within(desk).getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^8 pages/);
    fireEvent.click(within(within(desk).getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { name: /^Comic/ }));
    expect(within(within(desk).getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Comic/);
    expect(within(within(phone).getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Picture book/);
    const seeds = figure(container, /Picture starters · a phone/);
    fireEvent.click(within(seeds).getByRole('button', { name: 'The paper boat' }));
    expect(within(seeds).getByRole('status')).toHaveTextContent(/Would send: .*paper boat/);
    expect(screen.getAllByRole('status').filter((s) => s.textContent)).toHaveLength(1);
  });
});
