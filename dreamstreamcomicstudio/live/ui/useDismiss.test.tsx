// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useDismiss } from './useDismiss';

function Menu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), box);
  return (
    <>
      <div ref={box}>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>Account</button>
        {open && <div role="menu"><button role="menuitem">Security</button></div>}
      </div>
      <button>Studio menu</button>
    </>
  );
}
afterEach(cleanup);

it('closes when the keyboard moves on, so two menus are never open together', () => {
  render(<Menu />);
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
  screen.getByRole('menuitem').focus();
  expect(screen.getByRole('menu')).toBeInTheDocument();
  fireEvent.focusIn(screen.getByRole('button', { name: 'Studio menu' }));
  expect(screen.queryByRole('menu')).toBeNull();
});

it('gives the focus back to its button after Escape', () => {
  render(<Menu />);
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
  screen.getByRole('menuitem').focus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByRole('button', { name: 'Account' })).toHaveFocus();
});
