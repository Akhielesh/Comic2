// A chat code block on touch and with a keyboard (fx-chatcompose): Show more, Copy and Save are 44 px tall under a
// coarse pointer, like the view tabs beside them, and the sideways-scrolling code takes focus (and has a name) so a
// keyboard can scroll it (axe scrollable-region-focusable).
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./ReactPlayground', () => ({ default: () => null }));

import { CodeBlock } from './CodeBlock';

const TOUCH = 'coarse:min-h-[var(--ds-density-touch)]';
const LONG = Array.from({ length: 30 }, (_, i) => `const line${i} = ${'x'.repeat(120)};`).join('\n');

describe('CodeBlock', () => {
  it('Show more, Copy and Save are 44 px tall on touch', () => {
    render(<CodeBlock code={LONG} lang="ts" />);
    for (const title of ['Show more', 'Copy code', 'Download file']) {
      expect(screen.getByTitle(title).className, title).toContain(TOUCH);
      expect(screen.getByTitle(title).getAttribute('type'), title).toBe('button');
    }
  });

  it('the code scroller is in the tab order with a name and an inset focus outline', () => {
    render(<CodeBlock code={LONG} lang="ts" />);
    const code = screen.getByRole('group', { name: 'ts code' });
    expect(code.tagName).toBe('PRE');
    expect(code.tabIndex).toBe(0);
    expect(code.className).toContain('overflow-x-auto');
    expect(code.className).toContain('focus-visible:-outline-offset-2');
    expect(code.className).not.toContain('focus-visible:outline-offset-2');
  });

  it('a block with no language is named "Code"', () => {
    render(<CodeBlock code="echo hi" lang="" />);
    expect(screen.getByRole('group', { name: 'Code' }).textContent).toBe('echo hi');
  });
});
