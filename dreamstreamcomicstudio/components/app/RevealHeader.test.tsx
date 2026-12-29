import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RevealHeader } from './RevealHeader';

afterEach(cleanup);

const strip = (root: HTMLElement) => root.querySelector('[aria-hidden="true"]')!;
const header = () => screen.getByText('Notifications').parentElement!;

describe('the site header over Chat', () => {
  it('is out of reach until a mouse meets the top edge; a touch never opens it', () => {
    const { container } = render(<RevealHeader><button>Notifications</button></RevealHeader>);
    expect(header()).toHaveAttribute('inert');
    fireEvent.pointerEnter(strip(container), { pointerType: 'touch' });
    expect(header()).toHaveAttribute('inert');
    fireEvent.pointerEnter(strip(container), { pointerType: 'mouse' });
    expect(header()).not.toHaveAttribute('inert');
    fireEvent.pointerLeave(container.querySelector('[data-slot="reveal-header"]')!, { pointerType: 'mouse' });
    expect(header()).toHaveAttribute('inert');
  });

  it('a keyboard opens it from a button that shows on focus, and Escape puts it away', () => {
    render(<RevealHeader><button>Notifications</button></RevealHeader>);
    const show = screen.getByRole('button', { name: 'Show the site menu' });
    fireEvent.click(show);
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(header()).toHaveAttribute('inert');
    expect(show).toHaveFocus();
  });
});
