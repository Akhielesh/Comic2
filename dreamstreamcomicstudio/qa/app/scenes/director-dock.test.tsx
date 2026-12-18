// The `director-dock` QA scene (dr-dock): one <main>; the Director Dock in its four states and the rail pill; `?open=`
// opens a frame's ask sheet. Nothing reaches the network and the dock never shows a price.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetBackStack } from '../../../components/comicstudio/mobile/backStack';
import scene, { DOCK_SCENE_STATES } from './director-dock';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=director-dock${search}`);
const frame = (state: string) => document.querySelector(`[data-dock-frame="${state}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  clearQaOps();
  resetBackStack();
  at('');
});

describe('director-dock QA scene', () => {
  it('one <main>, a frame per state with its dock, and the rail pill; nothing reaches the network', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('director-dock');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    for (const state of DOCK_SCENE_STATES) {
      const dock = frame(state).querySelector('[data-director-dock="bar"]') as HTMLElement;
      expect(dock, state).not.toBeNull();
      expect(dock).toHaveAttribute('data-dock-state', state === 'queued' ? 'working' : state);
    }
    expect(frame('held')).toHaveTextContent('Waiting for your OK');
    expect(frame('held').querySelector('[data-director-dock]')!.textContent).not.toMatch(/[$€£]\s?\d|%|Approve/);
    expect(frame('queued').querySelector('[data-dock-queue]')).toHaveTextContent(/^Up next · \d+$/);
    expect(frame('idle')).toHaveTextContent('Want me to letter his song on page 1?');
    expect(frame('rail').querySelectorAll('[data-director-dock="rail"]')).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('a tap on a dock opens its ask sheet at half; `?open=held` opens on the approval card', async () => {
    at('');
    render(<scene.Scene />);
    fireEvent.click(within(frame('idle').querySelector('[data-director-dock]') as HTMLElement).getByRole('button'));
    expect(screen.getByRole('dialog', { name: 'Ask the Director' })).toHaveAttribute('data-detent', 'half');
    cleanup();
    resetBackStack();
    at('&open=held');
    render(<scene.Scene />);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    const card = sheet.querySelector('[data-approval-open]') as HTMLElement;
    expect(card).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(card));
  });
});
