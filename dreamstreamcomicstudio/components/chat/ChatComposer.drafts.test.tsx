// Never lose a draft (G20; docs/features/composer-drafts.md) in Chat: each chat keeps its own draft and files, nothing
// typed or opened in one chat follows into the next (AIChatPlatform keys the view by chat), and a pasted-text file
// that went is never offered again, even through a remount and a send that answers late (the #296 review's P2).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));

import { ChatConversation } from './ChatConversation';
import type { ChatSendResult } from './ChatComposer';
import { enhancePrompt } from '../../services/chatApi';
import { createEmptySession, type ChatAttachment, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';
import { DraftOwnerContext, __reloadComposerDraftsForTests, __resetComposerDraftsForTests, COMPOSER_DRAFTS_PREFIX } from '../../services/composerDrafts';

const OWNER = 'acct-chat';
const noop = () => {};
const A = createEmptySession({ id: 'chat-a', title: 'Chat A' });
const B = createEmptySession({ id: 'chat-b', title: 'Chat B' });
const box = () => screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
const LONG = 'Scene one. '.repeat(150); // past the 1,200-character paste threshold

type Send = (text: string, attachments: ChatAttachment[], opts?: { turnId?: string }) => ChatSendResult;

/** AIChatPlatform's way of showing a chat: one view per chat, keyed by its id, under the account's drafts. */
const Chat: React.FC<{ session: ChatSession; busy?: boolean; onSend?: Send; onRenameTitle?: (t: string) => void }> = ({ session, busy = false, onSend = noop, onRenameTitle = noop }) => (
  <DraftOwnerContext.Provider value={OWNER}>
    <ChatConversation
      key={session.id}
      session={session}
      features={deriveModelFeatures(null)}
      busy={busy}
      sidebarOpen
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
    />
  </DraftOwnerContext.Provider>
);

const paste = (text: string) => fireEvent.paste(box(), { clipboardData: { getData: () => text, files: [] } });

beforeEach(() => {
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
});

describe('each chat keeps its own draft', () => {
  it('A → B → A: the draft and its pasted file stay with A, and B opens on its own', () => {
    const view = render(<Chat session={A} />);
    fireEvent.change(box(), { target: { value: 'my draft for A' } });
    paste(LONG);
    expect(screen.getByText('Pasted text')).toBeInTheDocument();

    view.rerender(<Chat session={B} />);
    expect(box().value).toBe('');
    expect(screen.queryByText('Pasted text')).not.toBeInTheDocument();
    fireEvent.change(box(), { target: { value: 'for B' } });

    view.rerender(<Chat session={A} />);
    expect(box().value).toBe('my draft for A');
    expect(screen.getByText('Pasted text')).toBeInTheDocument();
    view.rerender(<Chat session={B} />);
    expect(box().value).toBe('for B');
  });

  it('a title editor open in A is gone in B, so Enter never renames B to A’s title', () => {
    const renamed = vi.fn();
    const view = render(<Chat session={A} onRenameTitle={renamed} />);
    fireEvent.click(screen.getByTitle('Rename this chat'));
    expect(screen.getByRole('textbox', { name: 'Chat title' })).toHaveValue('Chat A');
    view.rerender(<Chat session={B} onRenameTitle={renamed} />);
    expect(screen.queryByRole('textbox', { name: 'Chat title' })).not.toBeInTheDocument();
    expect(renamed).not.toHaveBeenCalled();
  });

  it('after a reload the words come back and the file is named (its bytes never left the page)', () => {
    const view = render(<Chat session={A} />);
    fireEvent.change(box(), { target: { value: 'before the reload' } });
    paste(LONG);
    view.unmount();
    __reloadComposerDraftsForTests();
    expect(window.sessionStorage.getItem(COMPOSER_DRAFTS_PREFIX + OWNER)).not.toContain('base64');

    render(<Chat session={A} />);
    expect(box().value).toBe('before the reload');
    expect(screen.queryByText('Pasted text')).not.toBeInTheDocument();
    // Named as its chip was, never by the file name the box gave it inside.
    expect(screen.getByText('“Pasted text” wasn’t kept when the page reloaded. Add it again.')).toBeInTheDocument();
  });

  describe('a message waiting for the answer in front of it', () => {
    /** The browser takes the page away as it is: nothing is unmounted first. */
    const takePageAway = (view: { unmount: () => void }) => {
      window.dispatchEvent(new Event('pagehide'));
      const kept = window.sessionStorage.getItem(COMPOSER_DRAFTS_PREFIX + OWNER);
      view.unmount();
      __resetComposerDraftsForTests();
      if (kept) window.sessionStorage.setItem(COMPOSER_DRAFTS_PREFIX + OWNER, kept);
    };
    const queue = (words: string) => {
      fireEvent.change(box(), { target: { value: words } });
      fireEvent.keyDown(box(), { key: 'Enter' });
      expect(box().value).toBe('');
    };

    it('is in the box again after a reload, before what was typed since, with its file named', () => {
      const onSend = vi.fn();
      const view = render(<Chat session={A} busy onSend={onSend} />);
      paste(LONG);
      queue('Then check the sums');
      fireEvent.change(box(), { target: { value: 'and one more thing' } });
      takePageAway(view);

      render(<Chat session={A} onSend={onSend} />);
      expect(box().value).toBe('Then check the sums\n\nand one more thing');
      expect(screen.getByText('“Pasted text” wasn’t kept when the page reloaded. Add it again.')).toBeInTheDocument();
      expect(onSend).not.toHaveBeenCalled();
    });

    it('does not come back once it went, or twice after a visit to another chat', () => {
      const onSend = vi.fn();
      const view = render(<Chat session={A} busy onSend={onSend} />);
      queue('Then check the sums');
      view.rerender(<Chat session={B} />);
      view.rerender(<Chat session={A} busy onSend={onSend} />);
      expect(box().value).toBe('Then check the sums');
      queue('Then check the sums');
      view.rerender(<Chat session={{ ...A, turns: [{ id: 'a1', role: 'assistant', content: 'Done.', createdAt: 1, durationMs: 9 }] }} onSend={onSend} />);
      expect(onSend).toHaveBeenCalledTimes(1);
      takePageAway(view);
      render(<Chat session={A} onSend={onSend} />);
      expect(box().value).toBe('');
    });
  });

  it('a draft that comes back opens as tall as its words, not one line with a scrollbar', () => {
    // jsdom has no layout: a textarea's scrollHeight here is 20 px a line plus 20 px of padding.
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLTextAreaElement) {
        return this.value.split('\n').length * 20 + 20;
      }
    });
    try {
      const view = render(<Chat session={A} />);
      fireEvent.change(box(), { target: { value: 'one\ntwo\nthree\nfour\nfive\nsix' } });
      expect(box().style.height).toBe('140px');
      view.rerender(<Chat session={B} />);
      view.rerender(<Chat session={A} />);
      expect(box().style.height).toBe('140px');
      view.unmount();
      __reloadComposerDraftsForTests();
      render(<Chat session={A} />);
      expect(box().style.height).toBe('140px');
    } finally {
      Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'scrollHeight');
    }
  });

  it('a polish that answers after the person switched chats leaves the chat they left as they wrote it', async () => {
    let answer: (v: { enhanced: string }) => void = () => undefined;
    vi.mocked(enhancePrompt).mockImplementation(() => new Promise((r) => (answer = r)) as never);
    const view = render(<Chat session={A} />);
    fireEvent.change(box(), { target: { value: 'draw a cat' } });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add files, sources and more' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: /^Improve my message/ }));
    view.rerender(<Chat session={B} />);
    await act(async () => answer({ enhanced: 'Draw a fluffy cat in soft watercolour.' }));
    view.rerender(<Chat session={A} />);
    expect(box().value).toBe('draw a cat');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });
});

describe('a prefill never replaces the chat draft', () => {
  const compose = (detail: { text: string; append?: boolean }) =>
    act(() => {
      window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail }));
    });

  it('a starter or a card’s step goes after what was typed; a later one takes only an untouched prefill’s place', () => {
    render(<Chat session={A} />);
    fireEvent.change(box(), { target: { value: 'my long question about the trip' } });
    compose({ text: 'Explain step 2 of the plan' });
    expect(box().value).toBe('my long question about the trip\n\nExplain step 2 of the plan');
    compose({ text: 'Explain step 3 of the plan' });
    expect(box().value).toBe('my long question about the trip\n\nExplain step 3 of the plan');
    // A handoff (`append`) is never replaced by the next prefill.
    compose({ text: 'Ask the chat about this', append: true });
    compose({ text: 'Explain step 4 of the plan' });
    expect(box().value).toBe('my long question about the trip\n\nExplain step 3 of the plan\n\nAsk the chat about this\n\nExplain step 4 of the plan');
  });

  it('an empty box simply fills', () => {
    render(<Chat session={A} />);
    compose({ text: 'Plan a weekend in Lisbon' });
    expect(box().value).toBe('Plan a weekend in Lisbon');
  });
});

describe('a pasted file that went is never sent twice', () => {
  it('through a remount and a send that answers late', async () => {
    let answer: (v: boolean) => void = () => undefined;
    const sends: Array<{ text: string; files: string[]; turnId?: string }> = [];
    const onSend: Send = (text, files, opts) => {
      sends.push({ text, files: files.map((f) => f.id), turnId: opts?.turnId });
      return new Promise<boolean>((r) => (answer = r));
    };
    const view = render(<Chat session={A} onSend={onSend} />);
    fireEvent.change(box(), { target: { value: 'Summarise this' } });
    paste(LONG);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(sends).toHaveLength(1);
    expect(sends[0].turnId).toEqual(expect.any(String));
    expect(box().value).toBe('');

    // The person switches away and back while the reply is on its way: the box opens empty.
    view.rerender(<Chat session={B} onSend={onSend} />);
    const sent: ChatTurn = { id: sends[0].turnId as string, role: 'user', content: 'Summarise this', createdAt: 1 };
    view.rerender(<Chat session={{ ...A, turns: [sent] }} onSend={onSend} />);
    expect(box().value).toBe('');
    expect(screen.queryByText('Pasted text')).not.toBeInTheDocument();

    // The late confirmation changes nothing, and there is nothing to send again.
    await act(async () => answer(true));
    expect(screen.queryByText('Pasted text')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(sends).toHaveLength(1);
  });

  it('a refused send brings the words and the file back once, even after the box was remounted', async () => {
    let answer: (v: boolean) => void = () => undefined;
    const onSend: Send = () => new Promise<boolean>((r) => (answer = r));
    const view = render(<Chat session={A} onSend={onSend} />);
    fireEvent.change(box(), { target: { value: 'Try this' } });
    paste(LONG);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    view.rerender(<Chat session={B} onSend={onSend} />);
    await act(async () => answer(false));
    view.rerender(<Chat session={A} onSend={onSend} />);
    expect(box().value).toBe('Try this');
    expect(screen.getAllByText('Pasted text')).toHaveLength(1);
  });

  it('a late failure for a turn the chat already holds brings nothing back', async () => {
    let fail: (e: unknown) => void = () => undefined;
    let turnId = '';
    const onSend: Send = (_t, _f, opts) => {
      turnId = opts?.turnId ?? '';
      return new Promise<boolean>((_r, reject) => (fail = reject));
    };
    const view = render(<Chat session={A} onSend={onSend} />);
    fireEvent.change(box(), { target: { value: 'Went through' } });
    paste(LONG);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    view.rerender(<Chat session={{ ...A, turns: [{ id: turnId, role: 'user', content: 'Went through', createdAt: 1 }] }} onSend={onSend} />);
    await act(async () => fail(new Error('stream dropped')));
    expect(box().value).toBe('');
    expect(screen.queryByText('Pasted text')).not.toBeInTheDocument();
  });
});
