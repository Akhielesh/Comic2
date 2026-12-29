// The `book-strip` QA scene: one <main> with the page family row and the book's strip; an older comic starts at Design
// these pages and gets its strip once laid out. Nothing is sent anywhere; edits are recorded in window.__qaOps.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps, qaOps } from '../../../components/comicstudio/testing/qaController';
import scene from './book-strip';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-book-strip-scene' } }) }));

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=book-strip${search}`);
const { Scene } = scene;
/** The strip loads on first use. */
const LAZY = { timeout: 15000 };

beforeEach(() => clearQaOps());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  at('');
});

describe('the book strip scene', () => {
  it('shows twelve pages, and Re-pace the book is one free edit after its preview', async () => {
    at('&cells=1');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const strip = await screen.findByTestId('rhythm-strip', undefined, LAZY);
    expect(within(strip).getAllByRole('button', { name: /^Page \d+\./ })).toHaveLength(12);
    fireEvent.click(within(strip).getByTestId('rhythm-repace'));
    expect(qaOps()).toHaveLength(0);
    fireEvent.click(within(strip).getByTestId('rhythm-use'));
    expect(qaOps()).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 20000);

  it('an older comic is offered Design these pages and has no strip yet', () => {
    at('&state=older');
    render(<Scene />);
    expect(screen.getByRole('button', { name: 'Design these pages' })).toBeTruthy();
    expect(screen.queryByTestId('rhythm-strip')).toBeNull();
  });

  it('while the plan is still arriving, says how many pages are to come', async () => {
    at('&state=planning');
    render(<Scene />);
    expect(await screen.findByText('7 more pages are being planned', undefined, LAZY)).toBeTruthy();
  }, 20000);
});
