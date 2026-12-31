// @vitest-environment jsdom
// Every card for an answer that did not arrive offers the step that most likely works, not only Retry, and only steps
// this place can carry out. Going on from what is there comes before asking everything again.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));

import { ChatMessageView } from './ChatMessageView';
import { FailureNotice, InterruptedNoticeCard, type TurnFailureAction } from './TurnNotice';
import { ChatConversation } from './ChatConversation';
import { createEmptySession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';
import type { ChatTurnFailure } from '../../services/chatErrors';

const noop = () => {};
const setOnline = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent?.trim());
const showFailure = (failure: ChatTurnFailure, props: Partial<React.ComponentProps<typeof FailureNotice>> = {}) =>
  render(<FailureNotice failure={failure} onRetry={noop} onAction={noop} canUseAuto {...props} />);

beforeEach(() => setOnline(true));
afterEach(() => { cleanup(); setOnline(true); });

describe('a failure', () => {
  it.each<[ChatTurnFailure['kind'], string[]]>([
    ['signed-out', ['Sign in', 'Retry']],
    ['starting', ['Retry']],
    ['too-long', ['Choose a model', 'Retry with Auto', 'New chat']],
    ['server', ['Retry', 'Retry with Auto', 'Choose a model']],
    ['capacity', ['Retry with Auto', 'Choose a model', 'Retry']]
  ])('%s offers %j', (kind, expected) => {
    showFailure({ kind });
    expect(buttons()).toEqual(expected);
  });

  it('while offline the message can wait for the connection, and be taken back', () => {
    setOnline(false);
    const onAction = vi.fn();
    const view = showFailure({ kind: 'offline' }, { onAction });
    fireEvent.click(screen.getByRole('button', { name: 'Send when I am back online' }));
    expect(onAction).toHaveBeenCalledWith('when-online');
    view.rerender(<FailureNotice failure={{ kind: 'offline', waiting: true }} onRetry={noop} onAction={onAction} canUseAuto />);
    expect(buttons()).toEqual(['Do not send']);
  });

  it('back online it is one Retry, and nothing left to wait for', () => {
    showFailure({ kind: 'offline' });
    expect(buttons()).toEqual(['Retry']);
    expect(screen.getByRole('status').textContent).toContain('You are back online.');
  });

  it('with part of the answer above it, Continue comes first', () => {
    const onContinue = vi.fn();
    showFailure({ kind: 'timeout' }, { onContinue });
    expect(buttons()[0]).toBe('Continue');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('in a place without a model picker offers no model picker', () => {
    showFailure({ kind: 'server' }, { can: new Set<TurnFailureAction>(['use-auto']) });
    expect(buttons()).toEqual(['Retry', 'Retry with Auto']);
  });
});

describe('an answer whose connection was lost', () => {
  it('is looked for before it is asked again', () => {
    const onAction = vi.fn();
    render(<InterruptedNoticeCard kind="connection-lost" message="Lost." canPickUp onRetry={noop} onAction={onAction} />);
    expect(buttons()).toEqual(['Get the answer', 'Retry']);
    fireEvent.click(screen.getByRole('button', { name: 'Get the answer' }));
    expect(onAction).toHaveBeenCalledWith('pick-up');
  });
  it('is no longer offered once the server has let go of it', () => {
    const turn = (startedAt: number): ChatTurn => ({ id: 't', role: 'assistant', content: 'Lost.', createdAt: startedAt, startedAt, error: true, interrupted: { kind: 'connection-lost', runId: 'run-1' } });
    render(<ChatMessageView turn={turn(Date.now() - 40 * 60_000)} isLast onRegenerate={noop} onFailureAction={noop} />);
    expect(buttons()).toEqual(['Retry']);
    cleanup();
    render(<ChatMessageView turn={turn(Date.now() - 60_000)} isLast onRegenerate={noop} onFailureAction={noop} />);
    expect(buttons()).toEqual(['Get the answer', 'Retry']);
  });
  it('that wrote nothing can be asked of another model', () => {
    render(<InterruptedNoticeCard kind="no-answer" message="Nothing." onRetry={noop} onAction={noop} canUseAuto />);
    expect(buttons()).toEqual(['Retry', 'Retry with Auto', 'Choose a model']);
  });
});

describe('an answer that is only part of what was asked', () => {
  const partial: ChatTurn = { id: 't', role: 'assistant', content: 'So far.', createdAt: 1, durationMs: 10 };
  it('that stopped looking things up says what was open, and goes on with one tap', () => {
    const onContinue = vi.fn();
    render(<ChatMessageView turn={{ ...partial, finishReason: 'steps', openTasks: [{ tool: 'web_search', query: 'ferry times' }] }} isLast onRegenerate={noop} onContinue={onContinue} />);
    expect(document.body.textContent).toContain('web search (ferry times)');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
  it('whose connection was lost keeps its cards, with Continue beside the note', () => {
    render(<ChatMessageView turn={{ ...partial, content: '', images: [{ url: 'https://example.com/a.png' }], interrupted: { kind: 'connection-lost', partial: true } }} isLast onRegenerate={noop} onContinue={noop} />);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    // It is still an answer: with its own row, and never the card that stands in for one.
    expect(screen.getByTitle('Retry answer')).toBeTruthy();
    expect(document.body.textContent).not.toContain('No answer came back');
  });
});

describe('a question left without an answer', () => {
  const conversation = (turn: Partial<ChatTurn>, onAnswerLast = noop) => (
    <ChatConversation
      session={createEmptySession({ turns: [{ id: 'q', role: 'user', content: 'What are the tides?', createdAt: 1, ...turn }] })}
      features={deriveModelFeatures(null)} busy={false} sidebarOpen={false} mcpServers={[]}
      onToggleSidebar={noop} onOpenModelPicker={noop} onSend={noop} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop}
      onSelectVariant={noop} onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} onToggleMcpServer={noop} onRenameTitle={noop}
      onAnswerLast={onAnswerLast}
    />
  );
  it('says so once, with the way to ask it again', () => {
    Element.prototype.scrollTo = noop as typeof Element.prototype.scrollTo;
    const onAnswerLast = vi.fn();
    render(conversation({}, onAnswerLast));
    expect(screen.getByText('This question has no answer yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onAnswerLast).toHaveBeenCalledTimes(1);
  });
  it('offline, an answer still on its way is said to come when the connection is back', () => {
    Element.prototype.scrollTo = noop as typeof Element.prototype.scrollTo;
    setOnline(false);
    render(conversation({ pendingAnswer: { turnId: 'a', runId: 'run-1', startedAt: Date.now() } }));
    expect(screen.getByText('You are offline. The answer is picked up when you are back.')).toBeTruthy();
    expect(screen.queryByText('This question has no answer yet.')).toBeNull();
  });
});
