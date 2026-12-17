// The `review` QA scene (dr-eye): one <main>; the review open with the Director's notes from the synthetic comic's
// stored checks and the reader in three device frames (one swipeable row at phone width); Set aside records a free
// patch, Look closer records a message for the Director, Escape closes. Nothing reaches the network or spends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { clearQaOps, qaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { reviewSceneDoc } from './review';
import { directorNotes } from '../../../shared/comic/directorNotes';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-scene' } }) }));

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=review${search}`);
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  clearQaOps();
});

describe('QA scene review', () => {
  it('the synthetic comic has a major page check and a cast contradiction', () => {
    const notes = directorNotes(reviewSceneDoc(), { device: false });
    expect(notes[0]).toMatchObject({ source: 'page_check', severity: 'major' });
    expect(notes.some((n) => n.source === 'look' && n.severity === 'major')).toBe(true);
  });

  it('opens on the review: one main, the notes, three frames in a swipeable row', async () => {
    at('');
    const { Scene } = scene;
    render(<Scene />);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    const dialog = await screen.findByRole('dialog', { name: 'Review my comic' });
    expect(within(dialog).getByTestId('director-notes')).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Screens' })).toBeInTheDocument();
    expect(dialog.querySelectorAll('[data-device]')).toHaveLength(3);
    expect(dialog.textContent).not.toMatch(/\$\s?\d|¢/);
  });

  it('Set aside records a free patch; Look closer records a message and closes; Escape closes', async () => {
    at('');
    const { Scene } = scene;
    render(<Scene />);
    const dialog = await screen.findByRole('dialog', { name: 'Review my comic' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Set aside' })[0]);
    await waitFor(() => expect(qaOps().some((o) => o.kind === 'patch')).toBe(true));
    const look = within(dialog).getAllByRole('button', { name: /^Look closer at page \d+$/ })[0];
    fireEvent.click(look);
    await waitFor(() => expect(qaOps().some((o) => o.kind === 'send' && /Look closer at page \d+/.test(String((o.payload as { text?: string })?.text)))).toBe(true));
    expect(screen.queryByRole('dialog', { name: 'Review my comic' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Review/ }));
    await screen.findByRole('dialog', { name: 'Review my comic' });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Review my comic' })).toBeNull());
  });
});
