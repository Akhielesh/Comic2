// The `shape-tiles` QA scene (KID-3): one <main>; the Format panel opens as two radiogroups (Length, Kind) whose tiles
// carry their reading minutes; a pick is a recorded free patch; More options opens the full panel; a young creator's
// kids book offers 4 · 6 · 8; right to left the arrow keys mirror. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { SHAPE_TILES_STATES, shapeTilesSceneDoc } from './shape-tiles';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=shape-tiles${search}`);
const ops = () => ((window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? []);

afterEach(() => {
  cleanup();
  clearQaOps();
  localStorage.clear();
  at('');
});

describe('shape-tiles QA scene', () => {
  it('a simple comic: Length and Kind tiles with their minutes; a pick is a recorded patch; More options opens the full panel', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('shape-tiles');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const length = screen.getByRole('radiogroup', { name: 'Length' });
    expect(within(length).getAllByRole('radio').map((t) => t.getAttribute('aria-label'))).toEqual([
      '4 pages · about 3 minutes',
      '6 pages · about 4 minutes',
      '12 pages · about 8 minutes'
    ]);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { name: /^Picture book/ }));
    expect(JSON.stringify(ops())).toContain('"pageAspect":"3:4"');
    expect(within(screen.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Picture book/);
    expect(screen.queryByRole('radiogroup', { name: 'Comic kind' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByRole('radiogroup', { name: 'Comic kind' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
  });

  it('a young creator’s kids book: 4 · 6 · 8 with the 4-page picture book checked', () => {
    at('&state=young');
    render(<scene.Scene />);
    const length = screen.getByRole('radiogroup', { name: 'Length' });
    expect(within(length).getAllByRole('radio').map((t) => t.getAttribute('aria-label')!.split(' · ')[0])).toEqual(['4 pages', '6 pages', '8 pages']);
    expect(within(length).getByRole('radio', { checked: true })).toHaveAccessibleName(/^4 pages/);
    expect(within(screen.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Picture book/);
  });

  it('right to left, the arrow keys mirror', () => {
    at('&dir=rtl');
    render(<scene.Scene />);
    const tiles = within(screen.getByRole('radiogroup', { name: 'Kind' })).getAllByRole('radio');
    tiles[1].focus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowLeft' });
    expect(tiles[2]).toHaveFocus();
  });

  it('every state builds its comic', () => {
    for (const s of SHAPE_TILES_STATES) expect(shapeTilesSceneDoc(s).format.pageCount).toBeGreaterThan(0);
  });
});
