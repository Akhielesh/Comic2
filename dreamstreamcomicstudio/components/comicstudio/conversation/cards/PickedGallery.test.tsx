// The Picked for you Gallery demos (Settings → Gallery → Comic Studio): the Picked card at 320 and on a desktop, the
// drawings card, a v2 question with "You decide", a must-ask without it, and the settled row; no dollar anywhere.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ToastHost, resetToastsForTests } from '../../../ds/Toast';
import { PickedGallery } from './PickedGallery';

afterEach(() => {
  act(() => resetToastsForTests());
  cleanup();
});

describe('PickedGallery', () => {
  it('shows every demo with its sizes and words, and no dollar', () => {
    const { container } = render(<PickedGallery />);
    const figures = Array.from(container.querySelectorAll('figure'));
    expect(figures).toHaveLength(6);
    expect(container.textContent).not.toMatch(/\$\s?\d/);
    const phone = figures.find((f) => /a phone at 320/.test(f.textContent ?? ''))!;
    for (const t of within(phone).getAllByRole('radio')) expect(t).toHaveAttribute('data-tile-px', '88');
    const desk = figures.find((f) => /a desktop/.test(f.textContent ?? ''))!;
    for (const t of within(desk).getAllByRole('radio')) expect(t).toHaveAttribute('data-tile-px', '160');
    const drawing = figures.find((f) => /A drawing/.test(f.textContent ?? ''))!;
    expect(within(drawing).getByRole('radio', { checked: true })).toHaveAccessibleName(/Draw like this.*Picked/);
    expect(drawing.querySelectorAll('img[data-visual="drawing"]')).toHaveLength(2);
    const question = figures.find((f) => /One clear question/.test(f.textContent ?? ''))!;
    expect(within(question).getByRole('button', { name: 'You decide' })).toBeInTheDocument();
    expect(within(question).getByText('Recommended')).toBeInTheDocument();
    const mustAsk = figures.find((f) => /Only you can answer/.test(f.textContent ?? ''))!;
    expect(within(mustAsk).queryByRole('button', { name: 'You decide' })).toBeNull();
    const settled = figures.find((f) => /Settled/.test(f.textContent ?? ''))!;
    expect(settled.querySelector('[data-settled-detail]')!.textContent).toBe(' · Page 1 opens in the woods · Recommended');
  });

  it('a tap in a demo moves its own check (and offers Undo) without touching another demo', async () => {
    render(
      <>
        <PickedGallery />
        <ToastHost />
      </>
    );
    const [phoneGroup, deskGroup] = screen.getAllByRole('radiogroup');
    fireEvent.click(within(phoneGroup).getByRole('radio', { name: /8 pages/ }));
    expect(within(phoneGroup).getByRole('radio', { name: /8 pages/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(deskGroup).getByRole('radio', { name: /6 pages/ })).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });
});
