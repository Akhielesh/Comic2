// The Gallery's review demos: the card in the chat in each of its states, and the line under a finished drawing, on an
// invented comic, with every button safe to press (the panel's fixes and the whole review open on the demo's copy;
// nothing reaches a server).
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

  it.each([/^A finished drawing in the chat/, /^The same drawing on a 320 px phone/])('%s: one line for the picked page, its fault first, then what changed and what is ready to read', async (title) => {
    render(<ReviewGallery />);
    const root = demo(title);
    const line = () => root.querySelector('[data-page-step] p')!.textContent;
    const step = () => within(root.querySelector<HTMLElement>('[data-page-step]')!).getAllByRole('button')[0];
    // The page that wants a look is the picked one; nobody has to go looking for it.
    expect(line()).toBe('Page 1: Mara’s coat is blue here; on her sheet it is yellow.');
    expect(step()).toHaveTextContent('Fix something');
    fireEvent.click(within(root).getByRole('radio', { name: /^Page 2\b/ }));
    expect(line()).toBe('Page 2 changed since it was drawn.');
    expect(step()).toHaveTextContent('See what changed');
    fireEvent.click(within(root).getByRole('radio', { name: /^Page 3\b/ }));
    expect(line()).toBe('Page 3 is ready to read.');
    expect(step()).toHaveTextContent('Read from here');
    // The pictures are the demo's own, and it names no price.
    expect(root.querySelectorAll('img').length).toBeGreaterThanOrEqual(3);
    expect(root.textContent).not.toMatch(/\$|%/);
    fireEvent.click(within(root).getByRole('radio', { name: /^Page 1\b/ }));
    await act(async () => void fireEvent.click(step()));
    expect(await screen.findByTestId('panel-sheet')).toBeInTheDocument();
  });
});
