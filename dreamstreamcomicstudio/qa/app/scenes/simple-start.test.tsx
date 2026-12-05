// The `simple-start` QA scene (KID-4): one <main>; New comic's Simple start with its one question, the box, the drawings
// tray and the picture starters; Make my comic is a recorded client op with the words and the ready drawings; a drawing
// that could not be opened says so with Try again; after the tap everything waits. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { SIMPLE_START_STATES, sceneTrayDeps } from './simple-start';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=simple-start${search}`);
const ops = () => (window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? [];

afterEach(() => {
  cleanup();
  clearQaOps();
  at('');
});

describe('simple-start QA scene', () => {
  it('empty: one <main>, the one question, and Make my comic waits for words or a drawing', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('simple-start');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Make my comic/ })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Picture starters' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
  });

  it('drawings: two ready and one that could not be opened; Make my comic records the words and the ready two', async () => {
    at('&state=drawings');
    render(<scene.Scene />);
    await waitFor(() => expect(document.querySelectorAll('[data-drawing-state="ready"]')).toHaveLength(2));
    expect(document.querySelectorAll('[data-drawing-state="failed"]')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again, drawing 3' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    expect(ops()).toEqual([
      expect.objectContaining({ kind: 'client', payload: expect.objectContaining({ action: 'make_my_comic', drawings: ['pip.png', 'door.png'] }) })
    ]);
  });

  it('pending: the button says the book is being set up, and the box waits', () => {
    at('&state=pending');
    render(<scene.Scene />);
    expect(screen.getByRole('button', { name: /Getting your book ready/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your story' })).toBeDisabled();
  });

  it('every state builds its tray', () => {
    for (const s of SIMPLE_START_STATES) expect(sceneTrayDeps(s).initial?.length ?? 0).toBe(s === 'empty' ? 0 : 3);
  });
});
