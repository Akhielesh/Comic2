import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NumberRoll } from './NumberRoll';

const show = (value: number, roll = true) => <NumberRoll value={value} roll={roll} format={(n) => n.toFixed(2)} />;

describe('NumberRoll', () => {
  it('moves from the number before it, never from zero, and lands on the new one', async () => {
    const view = render(show(200));
    view.rerender(show(222));
    expect(view.container.textContent).toBe('200.00');
    await waitFor(() => expect(view.container.textContent).toBe('222.00'));
  });

  it('says the right number at once when a finger lands on the chart in the middle of a roll', () => {
    const view = render(show(200));
    view.rerender(show(222));
    view.rerender(show(222, false));
    expect(view.container.textContent).toBe('222.00');
  });
});
