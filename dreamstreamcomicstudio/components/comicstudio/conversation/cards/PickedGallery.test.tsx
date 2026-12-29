// The Picked for you Gallery demos (Settings → Gallery → Comic Studio): the Picked card at 320 and on a desktop, the
// drawings card, a question with "You decide" and "Not now", a must-ask without "You decide", a conflict, and the line each
// question leaves when it is over; no dollar anywhere.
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
    expect(figures).toHaveLength(9);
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
    for (const f of [question, mustAsk, figures.find((x) => /You both changed/.test(x.textContent ?? ''))!]) expect(within(f).getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('a question that is over is one line; a tap brings back one that was never answered', () => {
    const { container } = render(<PickedGallery />);
    const over = Array.from(container.querySelectorAll('figure')).find((f) => /^Over/.test(f.textContent ?? ''))!;
    const lines = Array.from(over.querySelectorAll('[data-settled]'));
    expect(lines.map((l) => l.textContent)).toEqual([
      'You chose The fox Who is the hero?',
      'Not now Who is the hero?',
      'You moved on Keep the rain in the last scene?',
      'Closed when the comic was published Which pages get one big picture?'
    ]);
    fireEvent.click(within(over).getByRole('button', { name: /^You moved on: Keep the rain/ }));
    expect(within(over).getByRole('button', { name: 'Clear skies' })).toBeInTheDocument();
    fireEvent.click(within(over).getByRole('button', { name: 'Not now' }));
    expect(over.querySelectorAll('[data-settled]')).toHaveLength(4);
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
