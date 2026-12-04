// The `picked-card` QA scene (kids-talk KID-2): one <main>; a Picked card is a radiogroup whose picked tile says
// "Picked", a tap is a free pick_option with Undo, the drawings card shows the drawing, a question offers You decide
// and a must-ask does not. Nothing reaches the network: every pick and answer is a recorded op.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetToastsForTests } from '../../../components/ds/Toast';
import scene, { PICKED_CARD_STATES, pickedCardSceneDoc } from './picked-card';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=picked-card${search}`);
const ops = () => ((window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? []);

afterEach(() => {
  act(() => resetToastsForTests());
  cleanup();
  clearQaOps();
  localStorage.clear();
  at('');
});

describe('picked-card QA scene', () => {
  it('Picked: one main, a radiogroup with the picked tile checked and saying Picked; a tap picks free with Undo', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('picked-card');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const group = screen.getByRole('radiogroup', { name: 'I made it 6 pages.' });
    const checked = within(group).getByRole('radio', { checked: true });
    expect(within(checked).getByText('Picked')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('radio', { name: /8 pages/ }));
    expect(within(group).getByRole('radio', { name: /8 pages/ })).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(JSON.stringify(ops())).toContain('"pick_option"');
  });

  it('right to left, the arrow keys mirror', () => {
    at('&dir=rtl');
    render(<scene.Scene />);
    const tiles = screen.getAllByRole('radio');
    tiles[1].focus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowLeft' });
    expect(tiles[2]).toHaveFocus();
  });

  it('a drawing shows the drawing itself on its look tiles', () => {
    at('&state=drawing');
    const { container } = render(<scene.Scene />);
    expect(container.querySelectorAll('img[data-visual="drawing"]')).toHaveLength(2);
    expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName(/Draw like this.*Picked/);
  });

  it('a question offers You decide and Recommended; a must-ask offers no You decide', () => {
    at('&state=question');
    const first = render(<scene.Scene />);
    expect(screen.getByRole('button', { name: 'You decide' })).toBeInTheDocument();
    expect(screen.getByText('Recommended')).toBeInTheDocument();
    first.unmount();
    at('&state=must-ask');
    render(<scene.Scene />);
    expect(screen.getByText('Who is in this photo?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'You decide' })).toBeNull();
  });

  it('every state builds a comic whose last reply carries one card', () => {
    for (const s of PICKED_CARD_STATES) {
      const doc = pickedCardSceneDoc(s);
      expect(doc.conversation[doc.conversation.length - 1].cards).toHaveLength(1);
    }
  });
});
