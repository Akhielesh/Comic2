// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askInChat, showTurn } from '../../services/reader/askAbout';
import { __resetComposerDraftsForTests, readComposerDraft } from '../../services/composerDrafts';
import { waitingAsks } from '../../services/reader/waitingAsks';
import { ToastHost } from '../ds/Toast';
import { WaitingAsks } from './files/WaitingAsks';
import { useReaderDesk, type ReaderDeskChat } from './useReaderDesk';

const streams = vi.hoisted(() => ({ busy: new Set<string>(), watchers: new Set<() => void>() }));
vi.mock('../../services/chatStreams', () => ({
  isStreaming: (id: string) => streams.busy.has(id),
  subscribeChatStreams: (w: () => void) => (streams.watchers.add(w), () => void streams.watchers.delete(w))
}));

const Desk: React.FC<{ chat: ReaderDeskChat }> = ({ chat }) => {
  useReaderDesk(chat);
  return <div data-turn-id="t-1" />;
};
const chatOf = (patch: Partial<ReaderDeskChat> = {}): ReaderDeskChat => ({ owner: 'guest', chatFor: (id) => id ?? 'open', send: vi.fn(async () => true), open: vi.fn(() => true), again: vi.fn(), ...patch });

afterEach(() => {
  cleanup();
  streams.busy.clear();
  sessionStorage.clear();
});

describe('questions from the reader in the chat', () => {
  it('go to the chat that is open, each with its own turn', () => {
    const chat = chatOf();
    render(<Desk chat={chat} />);
    const place = askInChat({ text: 'Why?', attachments: [{ name: 'a', mimeType: 'text/plain', kind: 'text', dataUrl: 'data:,' }] });
    expect(place).toEqual({ chatId: 'open', turnId: expect.any(String), waiting: false });
    expect(chat.send).toHaveBeenCalledWith('Why?', [expect.objectContaining({ id: expect.any(String), name: 'a' })], { turnId: place!.turnId, chatId: 'open' });
  });

  it('wait for an answer that is still being written, and go in order', async () => {
    const chat = chatOf();
    render(<Desk chat={chat} />);
    streams.busy.add('open');
    expect(askInChat({ text: 'One', attachments: [] })?.waiting).toBe(true);
    expect(askInChat({ text: 'Two', attachments: [] })?.waiting).toBe(true);
    expect(chat.send).not.toHaveBeenCalled();
    const tell = async () => {
      await act(async () => {
        streams.watchers.forEach((w) => w());
        await new Promise((r) => setTimeout(r, 5));
      });
    };
    streams.busy.clear();
    vi.mocked(chat.send).mockImplementation(async () => (streams.busy.add('open'), true));
    await tell();
    expect(vi.mocked(chat.send).mock.calls.map(([t]) => t)).toEqual(['One']);
    await tell();
    expect(chat.send).toHaveBeenCalledTimes(1);
    streams.busy.clear();
    await tell();
    expect(vi.mocked(chat.send).mock.calls.map(([t]) => t)).toEqual(['One', 'Two']);
  });

  describe('while they wait', () => {
    const page = { name: 'Tides.pdf', mimeType: 'text/plain', kind: 'text', dataUrl: 'data:,words', file: { key: 'k', name: 'Tides.pdf', kind: 'pdf', part: 'page', label: 'Page 12' } } as const;
    const draft = (chatId = 'open') => readComposerDraft<{ name: string }>({ owner: 'guest', surface: 'chat', id: chatId });
    const waiting = () => {
      const chat = chatOf();
      const view = render(<><Desk chat={chat} /><WaitingAsks chatId="open" /><ToastHost /></>);
      streams.busy.add('open');
      act(() => void askInChat({ text: 'One', attachments: [page] }));
      act(() => void askInChat({ text: 'Two', attachments: [] }));
      return { chat, ...view };
    };

    it('stand in the chat they go to, and nowhere else', () => {
      const { unmount } = waiting();
      expect(screen.getByText('One · Page 12')).toBeInTheDocument();
      expect(screen.getByText('Two')).toBeInTheDocument();
      unmount();
      render(<WaitingAsks chatId="another" />);
      expect(screen.queryByText('Two')).toBeNull();
    });

    it('can be taken back, words and page, into the message box', async () => {
      const { chat } = waiting();
      fireEvent.click(screen.getAllByRole('button', { name: 'Put the waiting message back in the box' })[0]);
      expect(screen.queryByText('One · Page 12')).toBeNull();
      expect(draft()).toMatchObject({ text: 'One', attachments: [{ name: 'Tides.pdf', dataUrl: 'data:,words' }] });
      streams.busy.clear();
      await act(async () => {
        streams.watchers.forEach((w) => w());
        await new Promise((r) => setTimeout(r, 5));
      });
      expect(vi.mocked(chat.send).mock.calls.map(([t]) => t)).toEqual(['Two']);
    });

    it('are in the message box when the chat was left, and after a reload', () => {
      const { unmount } = waiting();
      const cut = sessionStorage.getItem('ds.reader.asks.v1.guest');
      unmount();
      expect(draft()).toMatchObject({ text: 'One\n\nTwo', attachments: [{ name: 'Tides.pdf' }] });
      expect(waitingAsks.now()).toEqual([]);
      // The page is loaded again while they wait: nothing had the time to put them back.
      __resetComposerDraftsForTests();
      sessionStorage.setItem('ds.reader.asks.v1.guest', cut!);
      const chat = chatOf();
      render(<Desk chat={chat} />);
      expect(draft()).toMatchObject({ text: 'One\n\nTwo', attachments: [{ name: 'Tides.pdf', dataUrl: 'data:,words' }] });
      expect(chat.send).not.toHaveBeenCalled();
      expect(sessionStorage.getItem('ds.reader.asks.v1.guest')).toBeNull();
    });
  });

  it('that could not be sent are in the message box, in words', async () => {
    render(<><Desk chat={chatOf({ send: async () => false })} /><ToastHost /></>);
    await act(async () => void askInChat({ text: 'Why?', attachments: [] }));
    expect(await screen.findByText('Your question was not sent')).toBeInTheDocument();
    expect(readComposerDraft({ owner: 'guest', surface: 'chat', id: 'open' }).text).toBe('Why?');
  });

  it('are refused when there is no chat for them, and when the page is gone', () => {
    const { unmount } = render(<Desk chat={chatOf({ chatFor: () => null })} />);
    expect(askInChat({ text: 'Why?', attachments: [] })).toBeNull();
    unmount();
    expect(askInChat({ text: 'Why?', attachments: [] })).toBeNull();
  });

  it('a mark brings the chat to the turn it was asked in', () => {
    const chat = chatOf();
    render(<Desk chat={chat} />);
    const row = document.querySelector<HTMLElement>('[data-turn-id="t-1"]')!;
    row.scrollIntoView = vi.fn();
    expect(showTurn({ chatId: 'c-1', turnId: 't-1' })).toBe(true);
    expect(chat.open).toHaveBeenCalledWith('c-1');
    expect(row.scrollIntoView).toHaveBeenCalled();
    cleanup();
    render(<Desk chat={chatOf({ open: () => false })} />);
    expect(showTurn({ chatId: 'gone', turnId: 't-1' })).toBe(false);
  });
});
