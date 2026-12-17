// PresetTile / PresetGrid `wrapLabel`: a small tile whose words must stay whole wraps its label (hyphenated, a long
// word broken only as a last resort) instead of cutting it with an ellipsis, and fills its grid row so the row's
// tiles stay one height. Without it the label is one line and truncates, as before.

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PresetGrid } from './PresetGrid';
import { PresetTile } from './PresetTile';

const labelOf = (name: string) => screen.getByRole('radio', { name }).querySelector('[data-slot="preset-label"]')!;

describe('PresetTile wrapLabel', () => {
  it('wraps the label instead of cutting it, and the tile fills its row', () => {
    render(<PresetTile label="Over the shoulder" art={<span />} selected={false} onSelect={vi.fn()} wrapLabel />);
    const label = labelOf('Over the shoulder');
    expect(label.textContent).toBe('Over the shoulder');
    expect(label.className).not.toMatch(/\btruncate\b/);
    expect(label.className).toContain('[overflow-wrap:anywhere]');
    expect(label.className).toContain('hyphens-auto');
    expect(screen.getByRole('radio', { name: 'Over the shoulder' }).className).toMatch(/\bh-full\b/);
  });

  it('without it the label stays one line and truncates, exactly as before', () => {
    render(<PresetTile label="Noir" art={<span />} selected={false} onSelect={vi.fn()} />);
    const tile = screen.getByRole('radio', { name: 'Noir' });
    expect(tile.querySelector('[data-slot="preset-label"]')).toBeNull();
    expect(tile.querySelector('.truncate')?.textContent).toBe('Noir');
    expect(tile.className).not.toMatch(/\bh-full\b/);
  });

  it('PresetGrid wrapLabels reaches every tile', () => {
    render(
      <PresetGrid
        label="Shot"
        value={null}
        onChange={vi.fn()}
        wrapLabels
        options={[
          { value: 'a', label: 'Whole body', art: <span /> },
          { value: 'b', label: 'Through their eyes', art: <span /> }
        ]}
      />
    );
    for (const name of ['Whole body', 'Through their eyes']) expect(labelOf(name).className).not.toMatch(/\btruncate\b/);
  });
});
