import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AboutPage, askChat, useAskChat } from './askChat';

const queued: string[] = [];
vi.mock('../../../services/chatStorage', async (real) => ({ ...(await real<object>()), queueChatSeed: (text: string) => void queued.push(text) }));

let stop: (() => void) | undefined;
const listen = (heard: (e: CustomEvent<{ text: string }>) => void, target: EventTarget = window, capture = false) => {
  target.addEventListener('dreamstream:send', heard as EventListener, capture);
  stop = () => target.removeEventListener('dreamstream:send', heard as EventListener, capture);
};
beforeEach(() => queued.splice(0));
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
});

describe('a request from the board to the chat', () => {
  it('is sent at once from an answer, and never kept as a draft too', () => {
    const heard = vi.fn();
    listen((e) => heard(e.detail.text));
    expect(askChat('Plan day 4', true)).toBe('sent');
    expect(heard).toHaveBeenCalledWith('Plan day 4');
    expect(queued).toEqual([]);
  });

  it('waits as a draft on a page without a message box, unless the page takes it', () => {
    expect(askChat('Plan day 4', false)).toBe('draft');
    expect(queued).toEqual(['Plan day 4']);
    listen((e) => e.preventDefault());
    expect(askChat('Plan day 5', false)).toBe('sent');
    expect(queued).toEqual(['Plan day 4']);
  });

  it('takes along what a new chat has to know, and spares a chat that knows it already', () => {
    const about = vi.fn(() => 'The trip: from Chicago to Lisbon.');
    const { result } = renderHook(() => useAskChat(), { wrapper: ({ children }) => <AboutPage.Provider value={about}>{children}</AboutPage.Provider> });
    expect(about).not.toHaveBeenCalled();
    act(() => result.current.ask('Plan day 4'));
    expect(queued).toEqual(['Plan day 4\n\nThe trip: from Chicago to Lisbon.']);
    listen((e) => e.preventDefault());
    act(() => result.current.ask('Plan day 5'));
    expect(queued).toHaveLength(1);
    expect(about).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a sample whose gallery stops it', () => {
    // The gallery listens on the window first and stops the event there.
    listen((e) => e.stopImmediatePropagation(), window, true);
    expect(askChat('Plan day 4', false)).toBe('stopped');
    expect(queued).toEqual([]);
  });

  it('says for a moment what became of it', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAskChat(), { wrapper: ({ children }) => <>{children}</> });
    expect(result.current.said).toBeNull();
    act(() => result.current.ask('Plan day 4'));
    expect(result.current.said).toBe('Waiting in your chat box');
    act(() => void vi.advanceTimersByTime(4100));
    expect(result.current.said).toBeNull();
  });
});
