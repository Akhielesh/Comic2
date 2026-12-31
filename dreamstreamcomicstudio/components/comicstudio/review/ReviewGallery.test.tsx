// The Gallery's review demos: the card in the chat in each of its states, on an invented comic, with every button safe to
// press (the panel's fixes and the whole review open on the demo's copy; nothing reaches a server).
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ReviewGallery from './ReviewGallery';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-gallery' } }) }));

beforeAll(async () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduced-motion'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })) as never;
  await import('../layout/direct/PanelSheet');
  await import('./ReviewScreen');
});
afterEach(cleanup);

const demo = (title: RegExp): HTMLElement => screen.getByText(title).closest('figure') as HTMLElement;
const lines = (root: HTMLElement) => within(root).getAllByTestId('review-line').map((l) => l.querySelector('p')!.textContent);

describe('ReviewGallery', () => {
  it('shows the card in the chat: short, long and with nothing noted, and never a dollar', () => {
    render(<ReviewGallery />);
    const short = demo(/in the chat: each fault/);
    expect(lines(short)).toEqual(['Panel 2: Mara’s coat is blue here; on her sheet it is yellow', 'The harbour wall is on the other side', 'Changed since it was drawn: panel 1 (what happens).']);
    expect(within(short).getAllByRole('button').map((b) => b.textContent)).toEqual(['Fix panel 2', 'Open page 2', 'Open page 3', 'See the whole review']);
    const long = demo(/A long book in the chat/);
    expect(lines(long)).toHaveLength(5);
    fireEvent.click(within(long).getByRole('button', { name: 'Show all 8' }));
    expect(lines(long)).toHaveLength(8);
    expect(within(demo(/Nothing noted on the page/)).getByRole('button', { name: 'Look closer at page 1' })).toBeInTheDocument();
    for (const root of [short, long]) expect(root.textContent).not.toMatch(/\$/);
  });

  it('"Fix panel" and "See the whole review" open on the demo’s copy', async () => {
    render(<ReviewGallery />);
    const short = demo(/in the chat: each fault/);
    await act(async () => void fireEvent.click(within(short).getByRole('button', { name: /^Fix panel 2/ })));
    expect(await screen.findByTestId('panel-sheet')).toBeInTheDocument();
    cleanup();
    render(<ReviewGallery />);
    await act(async () => void fireEvent.click(within(demo(/in the chat: each fault/)).getByRole('button', { name: 'See the whole review' })));
    expect(await screen.findByRole('dialog', { name: 'Review my comic' })).toBeInTheDocument();
  });
});
