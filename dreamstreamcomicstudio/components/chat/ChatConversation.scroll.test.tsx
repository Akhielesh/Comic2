// Returning to a long chat lands where the person left it (fx-chatcompose, code-chat-scroll-restore-top): the saved
// reading position is restored before anything listens, a fresh scroller's 0 is never saved over it, nothing saved means
// the latest message, and each chat keeps its own position. Plus the title field's Enter respects an IME.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('./ChatComposer', () => ({ ChatComposer: () => null }));
vi.mock('./ChatMessageView', () => ({ ChatMessageView: ({ turn }: { turn: { content: string } }) => <p>{turn.content}</p> }));

import { CHAT_SCROLL_KEY, ChatConversation, webSuggestion } from './ChatConversation';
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
  scrollTo: Element.prototype.scrollTo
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
});

afterEach(() => {
  for (const key of ['scrollHeight', 'clientHeight', 'scrollTop'] as const) {
    const d = originals[key];
    if (d) Object.defineProperty(Element.prototype, key, d);
    else delete (Element.prototype as unknown as Record<string, unknown>)[key];
  }
  Element.prototype.scrollTo = originals.scrollTo;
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
const view = (session: ChatSession, onRenameTitle: (t: string) => void = noop) => (
  <ChatConversation
    session={session}
    features={deriveModelFeatures(null)}
    busy={false}
    sidebarOpen={false}
    onToggleSidebar={noop}
    onOpenModelPicker={noop}
    onSend={noop}
    onStop={noop}
    onBranch={noop}
    onRegenerate={noop}
    onEditUserMessage={noop}
    onSelectVariant={noop}
    onReasoningChange={noop}
    onWebToggle={noop}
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

describe('the empty state’s web suggestion', () => {
  it('names the Web pill only while it exists and is off', () => {
    expect(webSuggestion(true, false)).toBe('Summarize the latest on a topic (turn on Web)');
    expect(webSuggestion(true, true)).toBe('Summarize the latest on a topic');
    expect(webSuggestion(false, false)).toBe('Summarize the latest on a topic');
  });

  it('the message column shares the composer’s 1440 px reading column', () => {
    render(view(longChat('A')));
    const column = document.querySelector('[data-chat-column]') as HTMLElement;
    expect(column.className).toContain('mx-auto');
    expect(column.className).toContain('[@media(min-width:1440px)]:max-w-3xl');
  });
});
