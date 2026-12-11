// A popover anchored with `strategy="fixed"` is measured off screen before its first paint, then placed. While it is
// measured it is hidden by opacity, never `visibility` (inherited, so flipping it started a transition on every control
// inside that animates `all`, even under reduced motion), and it is never inert (content that focuses itself as it
// mounts, like the Panel sheet's selected tab, must keep that focus).
import React, { useEffect, useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PopSheet } from './PopSheet';

afterEach(cleanup);

const SelfFocus: React.FC = () => {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <>
      <button type="button">First</button>
      <button type="button" ref={ref}>
        Chosen
      </button>
    </>
  );
};

const Host: React.FC<{ withAnchor: boolean }> = ({ withAnchor }) => {
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div>
      {withAnchor ? (
        <button type="button" ref={anchor}>
          Anchor
        </button>
      ) : null}
      <PopSheet open onClose={() => undefined} label="Panel 2" anchorRef={anchor} strategy="fixed">
        <SelfFocus />
      </PopSheet>
    </div>
  );
};

describe('PopSheet (fixed): measured, then placed', () => {
  it('a child that focuses itself on mount keeps the focus, and the placed sheet is visible and never inert', () => {
    render(<Host withAnchor />);
    const sheet = screen.getByRole('dialog', { name: 'Panel 2' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Chosen' }));
    expect(sheet.hasAttribute('inert')).toBe(false);
    expect(sheet.style.visibility).toBe('');
    expect(sheet.style.opacity).toBe('');
  });

  it('while it cannot be placed it is hidden by opacity and takes no taps, never by visibility', () => {
    render(<Host withAnchor={false} />);
    const sheet = screen.getByRole('dialog', { name: 'Panel 2' });
    expect(sheet.style.visibility).toBe('');
    expect(sheet.style.opacity).toBe('0');
    expect(sheet.style.pointerEvents).toBe('none');
  });
});
