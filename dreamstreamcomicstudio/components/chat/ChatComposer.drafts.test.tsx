// Never lose a draft (G20; docs/features/composer-drafts.md) in Chat: each chat keeps its own draft and files, nothing
// typed or opened in one chat follows into the next (AIChatPlatform keys the view by chat), and a pasted-text file
// that went is never offered again, even through a remount and a send that answers late (the #296 review's P2).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));

import { ChatConversation } from './ChatConversation';
import type { ChatSendResult } from './ChatComposer';
import { createEmptySession, type ChatAttachment, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';
import { DraftOwnerContext, __reloadComposerDraftsForTests, COMPOSER_DRAFTS_PREFIX } from '../../services/composerDrafts';

const OWNER = 'acct-chat';
const noop = () => {};
const A = createEmptySession({ id: 'chat-a', title: 'Chat A' });
const B = createEmptySession({ id: 'chat-b', title: 'Chat B' });
const box = () => screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
const LONG = 'Scene one. '.repeat(150); // past the 1,200-character paste threshold

type Send = (text: string, attachments: ChatAttachment[], opts?: { turnId?: string }) => ChatSendResult;

/** AIChatPlatform's way of showing a chat: one view per chat, keyed by its id, under the account's drafts. */
const Chat: React.FC<{ session: ChatSession; onSend?: Send; onRenameTitle?: (t: string) => void }> = ({ session, onSend = noop, onRenameTitle = noop }) => (
  <DraftOwnerContext.Provider value={OWNER}>
    <ChatConversation
      key={session.id}
      session={session}
      features={deriveModelFeatures(null)}
      busy={false}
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
      onWebToggle={noop}
      onDreamstreamToggle={noop}
      onToggleConnector={noop}
      mcpServers={[]}
      onToggleMcpServer={noop}
      onRenameTitle={onRenameTitle}
      suggestModels={[]}
      onStartWithModel={noop}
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
    expect(screen.getByText(/wasn’t kept when the page reloaded\. Add it again\./)).toBeInTheDocument();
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
