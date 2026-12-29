// The `start-comic` QA scene: one <main>; New comic with its one box, the chips, Make my comic as a recorded client op,
// and every state the page can be in. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { START_COMIC_STATES, sceneTrayDeps } from './start-comic';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=start-comic${search}`);
const ops = () => (window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? [];

afterEach(() => {
  cleanup();
  clearQaOps();
  at('');
});

describe('start-comic QA scene', () => {
  it('empty: one <main>, the one question, every chip undecided, and Make my comic waits', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('start-comic');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    for (const chip of ['Format', 'Length', 'Feel', 'Look']) expect(screen.getByRole('button', { name: `${chip}: You decide` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Make my comic/ })).toBeDisabled();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
  });

  it('words: the chips fill in from them', () => {
    at('&state=words');
    render(<scene.Scene />);
    for (const name of ['Format: Manga, from your words', 'Length: 12 pages, from your words', 'Feel: Funny, from your words']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('drawings: two ready and one that could not be opened; Make my comic records the words and the ready two', async () => {
    at('&state=drawings');
    render(<scene.Scene />);
    await waitFor(() => expect(document.querySelectorAll('[data-drawing-state="ready"]')).toHaveLength(2));
    expect(screen.getByRole('button', { name: 'Try again, drawing 3' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Look: Your drawings' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    expect(ops()).toEqual([
      expect.objectContaining({ kind: 'client', payload: expect.objectContaining({ action: 'make_my_comic', drawings: ['pip.png', 'door.png'] }) })
    ]);
  });

  it('every state renders', () => {
    for (const s of START_COMIC_STATES) {
      at(`&state=${s}`);
      const { unmount } = render(<scene.Scene />);
      expect(screen.getByRole('textbox', { name: 'Your story' })).toBeInTheDocument();
      expect(sceneTrayDeps(s).initial?.length ?? 0).toBe(s === 'drawings' ? 3 : 0);
      unmount();
    }
  });
});
