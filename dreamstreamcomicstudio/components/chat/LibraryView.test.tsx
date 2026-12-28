// @vitest-environment jsdom
// The Library as the person uses it: open anything, use a file again, find things, and start from nothing.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import { takeChatSeeds } from '../../services/chatStorage';
import { CHAT_COMIC_EVENT } from '../../services/chatComicLink';
import type { Project } from '../../types';
import { LibraryView } from './LibraryView';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const sessions = [
  {
    id: 's1',
    title: 'Harbour festival',
    updatedAt: 2,
    turns: [
      { id: 't1', role: 'user', content: '', createdAt: 1, attachments: [{ id: 'a1', name: 'budget.csv', mimeType: 'text/csv', kind: 'document', dataUrl: `data:text/csv;base64,${btoa('shop,amount\nGrocer,42')}` }] },
      { id: 't2', role: 'assistant', content: '', createdAt: 2, images: [{ url: PNG, title: 'Poster one', source: 'generated' }, { url: `${PNG}#2`, title: 'Poster two', source: 'generated' }] }
    ]
  }
] as unknown as ChatSession[];
const comics = [{ id: 'c1', name: 'Lighthouse', createdAt: 1, updatedAt: 3, isPublic: false, state: { panels: [] } }] as unknown as Project[];

const setup = (props: Partial<React.ComponentProps<typeof LibraryView>> = {}) => {
  const onOpenSource = vi.fn();
  const onUseInChat = vi.fn();
  render(<LibraryView sessions={sessions} comics={comics} onOpenSource={onOpenSource} onUseInChat={onUseInChat} {...props} />);
  return { onOpenSource, onUseInChat };
};

beforeEach(() => {
  window.localStorage.clear();
  takeChatSeeds();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('the Library asks the server for nothing'))));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  vi.unstubAllGlobals();
});

describe('LibraryView', () => {
  it('opens a picture large, moves to the next, and uses it in a chat', () => {
    const { onUseInChat, onOpenSource } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Poster one/ }));
    const viewer = screen.getByRole('dialog', { name: 'Poster one' });
    fireEvent.click(within(viewer).getByRole('button', { name: 'Next picture' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use in a new chat' }));
    expect(onUseInChat).toHaveBeenCalledWith(expect.objectContaining({ name: 'Poster two' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Poster one/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Open the chat' }));
    expect(onOpenSource).toHaveBeenCalledWith('s1');
  });

  it('shows what is inside a spreadsheet file instead of doing nothing', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /^budget\.csv/ }));
    expect(within(screen.getByRole('dialog')).getByLabelText('budget.csv').textContent).toContain('Grocer,42');
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Download' }).getAttribute('download')).toBe('budget.csv');
  });

  it('a comic opens in Comic Studio', () => {
    const asked = vi.fn();
    window.addEventListener(CHAT_COMIC_EVENT, asked);
    setup();
    fireEvent.click(screen.getByRole('button', { name: /^Lighthouse/ }));
    window.removeEventListener(CHAT_COMIC_EVENT, asked);
    expect((asked.mock.calls[0][0] as CustomEvent).detail).toEqual({ kind: 'open', id: 'c1' });
  });

  it('a search with no match says so and gives the way back', () => {
    setup();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search your library' }), { target: { value: 'zebra' } });
    expect(screen.getByRole('heading', { name: 'Nothing matches' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
    expect(screen.getByRole('button', { name: /^Poster one/ })).toBeTruthy();
  });

  it('a kind with nothing in it offers its own first step, and only fills the box', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: /^Boards/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Build a board' }));
    expect(takeChatSeeds()).toEqual(['Build me a live board for ']);
  });

  it('with nothing at all, a file can be added and goes to a new chat', async () => {
    const { onUseInChat } = setup({ sessions: [], comics: [] });
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.change(screen.getByLabelText('Add a file'), { target: { files: [new File(['a,b'], 'new.csv', { type: 'text/csv' })] } });
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledWith(expect.objectContaining({ name: 'new.csv', kind: 'file', mimeType: 'text/csv' })));
  });

  it('a file too large for a message says so instead of opening a chat', async () => {
    const { onUseInChat } = setup({ sessions: [], comics: [] });
    const big = new File(['x'], 'film.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 50_000_000 });
    fireEvent.change(screen.getByLabelText('Add a file'), { target: { files: [big] } });
    expect(await screen.findByText(/^film\.png exceeds/)).toBeTruthy();
    expect(onUseInChat).not.toHaveBeenCalled();
  });

  it('keeps the chosen layout', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'List' }));
    cleanup();
    setup();
    expect(screen.getByRole('radio', { name: 'List' }).getAttribute('aria-checked')).toBe('true');
  });
});
