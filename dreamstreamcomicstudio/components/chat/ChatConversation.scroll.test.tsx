// Returning to a long chat lands where the person left it (fx-chatcompose, code-chat-scroll-restore-top): the saved
// reading position is restored before anything listens, a fresh scroller's 0 is never saved over it, nothing saved means
// the latest message, each chat keeps its own position, and a fling writes the store once a frame. Plus the title
// field's Enter respects an IME, and the empty chat's suggestions send only their own words.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('./ChatComposer', () => ({ ChatComposer: () => null }));
vi.mock('./ChatMessageView', () => ({ ChatMessageView: ({ turn }: { turn: { content: string } }) => <p>{turn.content}</p> }));

import { ChatConversation } from './ChatConversation';
import { CHAT_SCROLL_KEY } from './useStickToBottom';
import { createEmptySession, type ChatSession } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';

// A long thread in a short window: 5000 px of messages in a 500 px scroller (jsdom has no layout).
const SCROLL_HEIGHT = 5000;
const CLIENT_HEIGHT = 500;
const tops = new WeakMap<Element, number>();
const originals = {
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
  scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
  scrollTo: Element.prototype.scrollTo,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame
};

/** Animation frames on demand: the save waits for one, and `run` delivers it. */
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const runFrames = () => {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((cb) => cb(0)));
};

beforeEach(() => {
  window.sessionStorage.clear();
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => SCROLL_HEIGHT });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => CLIENT_HEIGHT });
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return tops.get(this) ?? 0;
    },
    set(this: Element, v: number) {
      tops.set(this, Math.max(0, Math.min(v, SCROLL_HEIGHT - CLIENT_HEIGHT)));
    }
  });
  Element.prototype.scrollTo = function (this: Element, opts?: ScrollToOptions | number) {
    if (typeof opts === 'object' && opts && typeof opts.top === 'number') this.scrollTop = opts.top;
  } as typeof Element.prototype.scrollTo;
  frames.clear();
  window.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id: number) => {
    frames.delete(id);
  };
});

afterEach(() => {
  for (const key of ['scrollHeight', 'clientHeight', 'scrollTop'] as const) {
    const d = originals[key];
    if (d) Object.defineProperty(Element.prototype, key, d);
    else delete (Element.prototype as unknown as Record<string, unknown>)[key];
  }
  Element.prototype.scrollTo = originals.scrollTo;
  window.requestAnimationFrame = originals.requestAnimationFrame;
  window.cancelAnimationFrame = originals.cancelAnimationFrame;
  vi.restoreAllMocks();
});

const longChat = (id: string, title = `Chat ${id}`): ChatSession => {
  const s = createEmptySession({ id, title });
  return {
    ...s,
    turns: Array.from({ length: 40 }, (_, i) => ({
      id: `${id}-t${i}`,
      role: i % 2 ? ('assistant' as const) : ('user' as const),
      content: `${id} message ${i}`,
      createdAt: 1_700_000_000_000 + i
    }))
  };
};

const noop = () => {};
const view = (session: ChatSession, onRenameTitle: (t: string) => void = noop, onSend: (text: string, attachments: unknown[]) => void = noop) => (
  <ChatConversation
    session={session}
    features={deriveModelFeatures(null)}
    busy={false}
    sidebarOpen={false}
    onToggleSidebar={noop}
    onOpenModelPicker={noop}
    onSend={onSend}
    onStop={noop}
    onBranch={noop}
    onRegenerate={noop}
    onEditUserMessage={noop}
    onSelectVariant={noop}
    onReasoningChange={noop}
    onDreamstreamToggle={noop}
    onToggleConnector={noop}
    mcpServers={[]}
    onToggleMcpServer={noop}
    onRenameTitle={onRenameTitle}
    suggestModels={[]}
    onStartWithModel={noop}
  />
);

const saved = () => JSON.parse(window.sessionStorage.getItem(CHAT_SCROLL_KEY) ?? '{}') as Record<string, unknown>;
const save = (store: Record<string, number | 'bottom'>) => window.sessionStorage.setItem(CHAT_SCROLL_KEY, JSON.stringify(store));
const scroller = () => document.querySelector('[data-chat-column]')!.parentElement as HTMLElement;
const BOTTOM = SCROLL_HEIGHT - CLIENT_HEIGHT;

describe('ChatConversation reading position', () => {
  it('saved "bottom": opens on the latest message, and mounting saves nothing over it', () => {
    save({ A: 'bottom' });
    render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(BOTTOM);
    expect(saved()).toEqual({ A: 'bottom' });
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  });

  it('a saved offset comes back exactly, with "Jump to latest" offered', () => {
    save({ A: 1200 });
    render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(1200);
    expect(saved()).toEqual({ A: 1200 });
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeTruthy();
  });

  it('nothing saved (a first open, a reload in a new tab): the latest message', () => {
    render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(BOTTOM);
    expect(saved()).toEqual({});
  });

  it('only a real scroll saves: reading back up is remembered, and a remount returns there', () => {
    const { unmount } = render(view(longChat('A')));
    const el = scroller();
    el.scrollTop = 800;
    act(() => {
      fireEvent.scroll(el);
    });
    runFrames();
    expect(saved()).toEqual({ A: 800 });
    unmount();
    render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(800);
    expect(saved()).toEqual({ A: 800 });
  });

  it('switching chats in place restores each chat’s own position, never the previous chat’s', () => {
    save({ A: 900, B: 'bottom' });
    const { rerender } = render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(900);
    rerender(view(longChat('B')));
    expect(scroller().scrollTop).toBe(BOTTOM);
    rerender(view(longChat('A')));
    expect(scroller().scrollTop).toBe(900);
    expect(saved()).toEqual({ A: 900, B: 'bottom' });
  });

  it('when the pane changes height (a growing draft, attachments, the keyboard), a reader at the latest message stays on it', () => {
    const callbacks: Array<() => void> = [];
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(cb: () => void) {
        callbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      render(view(longChat('A')));
      const el = scroller();
      expect(el.scrollTop).toBe(BOTTOM);
      // The composer grew: the same scrollTop now leaves the last lines under it (no scroll event fires).
      el.scrollTop = BOTTOM - 300;
      act(() => callbacks.forEach((cb) => cb()));
      expect(el.scrollTop).toBe(BOTTOM);
      // Someone reading further up is left where they are.
      el.scrollTop = 800;
      act(() => {
        fireEvent.scroll(el);
      });
      act(() => callbacks.forEach((cb) => cb()));
      expect(el.scrollTop).toBe(800);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });

  it('a fling writes the store once a frame, with the position of its last event', () => {
    render(view(longChat('A')));
    const el = scroller();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    for (const top of [700, 720, 760, 800]) {
      el.scrollTop = top;
      act(() => {
        fireEvent.scroll(el);
      });
    }
    expect(setItem).not.toHaveBeenCalled();
    runFrames();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual({ A: 800 });
    // Back at the latest message: the next frame writes 'bottom'.
    el.scrollTop = BOTTOM;
    act(() => {
      fireEvent.scroll(el);
    });
    runFrames();
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(saved()).toEqual({ A: 'bottom' });
  });

  it('a position still waiting for its frame is saved for its own chat when another chat opens or the view closes', () => {
    save({ B: 'bottom' });
    const { rerender, unmount } = render(view(longChat('A')));
    const el = scroller();
    el.scrollTop = 1100;
    act(() => {
      fireEvent.scroll(el);
    });
    // B opens before the frame: A keeps 1100 (taken at the event), never B's restored bottom.
    rerender(view(longChat('B')));
    expect(scroller().scrollTop).toBe(BOTTOM);
    expect(saved()).toEqual({ A: 1100, B: 'bottom' });
    runFrames();
    expect(saved()).toEqual({ A: 1100, B: 'bottom' });
    // Closing the view with a position waiting writes it too.
    el.scrollTop = 1500;
    act(() => {
      fireEvent.scroll(el);
    });
    unmount();
    expect(saved()).toEqual({ A: 1100, B: 1500 });
  });

  it('a corrupt store is ignored (the latest message), never a crash', () => {
    window.sessionStorage.setItem(CHAT_SCROLL_KEY, '{not json');
    render(view(longChat('A')));
    expect(scroller().scrollTop).toBe(BOTTOM);
  });
});

describe('ChatConversation title rename', () => {
  it('an IME commit picks a candidate and never renames, its Escape never cancels; a plain Enter renames', () => {
    const onRename = vi.fn();
    render(view(longChat('A', 'Trip'), onRename));
    fireEvent.click(screen.getByTitle('Rename this chat'));
    const input = screen.getByRole('textbox', { name: 'Chat title' });
    fireEvent.change(input, { target: { value: 'とうきょう' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    // The composition's Escape cancels the composition, not the rename.
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Chat title' })).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('とうきょう');
  });
});

describe('the empty chat', () => {
  it('each suggestion sends only its own words: none points at a Web switch there is not', () => {
    const onSend = vi.fn();
    render(view(createEmptySession({ id: 'E', title: 'New chat' }), noop, onSend));
    const latest = screen.getByRole('button', { name: 'Summarize the latest on a topic' });
    fireEvent.click(latest);
    expect(onSend).toHaveBeenLastCalledWith('Summarize the latest on a topic', []);
    for (const b of screen.getAllByRole('button').filter((el) => /^(Compare|Explain|Draft|Summarize)/.test(el.textContent ?? ''))) fireEvent.click(b);
    expect(onSend).toHaveBeenCalledTimes(5);
    for (const [text] of onSend.mock.calls) expect(text).not.toMatch(/turn on|\bWeb\b/i);
  });

  it('the welcome grows the column instead of spilling above it: centred on auto margins, never a fixed-height centred box', () => {
    // jsdom has no layout: the real measurement is tests/e2e/chat.responsive.spec.ts on the chat-empty scene at 320×568
    // and 852×393. This pins the rule that makes it hold (a `h-full justify-center` box pushed its top out of reach).
    render(view(createEmptySession({ id: 'E', title: 'New chat' })));
    const column = document.querySelector('[data-chat-column]') as HTMLElement;
    const welcome = document.querySelector('[data-chat-empty]') as HTMLElement;
    expect(column.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-h-full']));
    expect(column.className.split(/\s+/)).not.toContain('h-full');
    expect(welcome.className.split(/\s+/)).toContain('m-auto');
    expect(welcome.className.split(/\s+/)).not.toEqual(expect.arrayContaining(['h-full']));
    expect(welcome.className).not.toContain('justify-center');
  });

  it('the message column shares the composer’s 1440 px reading column', () => {
    render(view(longChat('A')));
    const column = document.querySelector('[data-chat-column]') as HTMLElement;
    expect(column.className).toContain('mx-auto');
    expect(column.className).toContain('[@media(min-width:1440px)]:max-w-3xl');
  });
});
