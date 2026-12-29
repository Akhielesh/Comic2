// The phone toolbar (PE-SHELL): DC-0 #10 — the buttons size to their labels (no flex-1 squeeze), so "Mark up" and
// "Lettering" read in full at 320 px (measured in Chromium by tests/e2e/editor.proshell.spec.ts); and the Pro Layers
// button (C9) exists only when the shell passes it.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EditorToolbar } from './EditorToolbar';

afterEach(cleanup);

const bar = (layers?: { open: boolean; onToggle(): void }) =>
  render(
    <EditorToolbar
      orientation="horizontal"
      area="words"
      onArea={() => undefined}
      pins={{ on: false, onToggle: () => undefined }}
      canUndo
      canRedo
      onUndo={() => undefined}
      onRedo={() => undefined}
      lettering={{ open: false, onToggle: () => undefined }}
      tools={{ open: false, onToggle: () => undefined }}
      layers={layers}
    />
  );

describe('EditorToolbar labels (DC-0 #10)', () => {
  it('every bar button takes its label’s width (flex-auto), never an equal flex-1 share', () => {
    bar();
    for (const name of ['Point & say', 'Undo', 'Redo', 'Lettering', 'Page tools']) {
      const b = screen.getByRole('button', { name });
      expect(b.className).toMatch(/\bflex-auto\b/);
      expect(b.className).not.toMatch(/\bflex-1\b/);
      expect(b.className).toMatch(/min-w-\[44px\]/);
    }
    // The modes have their own row above, a quarter of it each.
    const modes = screen.getByRole('radiogroup', { name: 'Editing mode' });
    expect([...modes.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Layout', 'Pictures', 'Words', 'Effects']);
  });
});

describe('the Pro Layers button (C9)', () => {
  it('is absent without the prop and toggles the sheet with it', () => {
    bar();
    expect(screen.queryByTestId('toolbar-layers')).toBeNull();
    cleanup();
    const onToggle = vi.fn();
    bar({ open: false, onToggle });
    const b = screen.getByRole('button', { name: 'Layers' });
    expect(b).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(b);
    expect(onToggle).toHaveBeenCalled();
  });
});
