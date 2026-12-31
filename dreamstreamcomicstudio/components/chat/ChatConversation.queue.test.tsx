// @vitest-environment jsdom
// A message queued while an answer is being made goes by itself once that answer lands, whether it landed as words, a
// card or a picture; after a failed or stopped answer it returns to the box. Real conversation and message box.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('./artifacts/ChatArtifacts', () => ({ ChatArtifacts: () => null }));

import { ChatConversation } from './ChatConversation';
import { createEmptySession, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';
import { DraftOwnerContext } from '../../services/composerDrafts';
import { waitingAsks } from '../../services/reader/waitingAsks';

const noop = () => {};
const synth = { getVoices: vi.fn(() => [{ name: 'Local', localService: true, lang: 'en-US' }]), speak: vi.fn(), cancel: vi.fn() };
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const chat = (answer: Partial<ChatTurn>, extra: Partial<ChatSession> = {}): ChatSession =>
  createEmptySession({
    id: 'c1',
    ...extra,
    turns: [
      { id: 'u1', role: 'user', content: 'Draw a harbour', createdAt: 1 },
      { id: 'a1', role: 'assistant', content: '', createdAt: 2, startedAt: 2, ...answer }
    ]
  });
/** Queue "Now at night" while the answer is being made, then end that answer as given. */
const queueThenEnd = (answer: Partial<ChatTurn>, extra: Partial<ChatSession> = {}) => queueBetween(chat({}, extra), chat(answer, extra));
const queueBetween = (running: ChatSession, ended: ChatSession) => {
  const onSend = vi.fn();
  const ui = (session: ChatSession, busy: boolean) => (
    <ChatConversation
      session={session}
      features={deriveModelFeatures(null)}
      busy={busy}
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
      onRenameTitle={noop}
      onSpokenRepliesChange={noop}
    />
  );
  const view = render(ui(running, true));
  const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: 'Now at night' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(onSend).not.toHaveBeenCalled();
  view.rerender(ui(ended, false));
  return { onSend, box };
};

describe('a question asked in a file while an answer is being made', () => {
  it('waits in the chat where it can be seen, and is taken back into the box', () => {
    waitingAsks.begin('guest');
    const session = chat({});
    render(
      <DraftOwnerContext.Provider value="guest">
        <ChatConversation session={session} features={deriveModelFeatures(null)} busy sidebarOpen={false} onToggleSidebar={noop} onOpenModelPicker={noop} onSend={vi.fn()} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop} onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} mcpServers={[]} onToggleMcpServer={noop} onRenameTitle={noop} onSpokenRepliesChange={noop} />
      </DraftOwnerContext.Provider>
    );
    act(() => waitingAsks.add({ chatId: 'c1', turnId: 't-9', ask: { text: 'Why twice a day?', attachments: [] } }));
    expect(screen.getByText('Why twice a day?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put the waiting message back in the box' }));
    expect(screen.getByRole('textbox', { name: 'Message the model' })).toHaveValue('Why twice a day?');
    expect(waitingAsks.isBack('t-9')).toBe(true);
  });
});

describe('a queued message', () => {
  it.each([
    ['words', { content: 'Here it is.' }],
    ['a picture', { images: [{ url: 'data:image/png;base64,AAAA' }] }],
    ['a card', { artifacts: [{ type: 'weather', data: {} }] }]
  ])('goes when the answer landed as %s', (_what, answer) => {
    const { onSend, box } = queueThenEnd({ ...(answer as Partial<ChatTurn>), durationMs: 900 });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend.mock.calls[0][0]).toBe('Now at night');
    expect(box.value).toBe('');
  });

  it.each([
    ['came with nothing', { durationMs: 900 }],
    ['was stopped', { images: [{ url: 'data:image/png;base64,AAAA' }], stopped: true }],
    ['failed', { error: true, durationMs: 900 }]
  ])('returns to the box when the answer %s', (_what, answer) => {
    const { onSend, box } = queueThenEnd(answer as Partial<ChatTurn>);
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('Now at night');
  });

  // Two answers, and the first one is asked again: what counts is that answer, not the last one in the chat.
  const FIRST = { content: 'First answer', durationMs: 900, createdAt: 2 };
  const retrying = (first: Partial<ChatTurn>, second: Partial<ChatTurn> = {}, extra: Partial<ChatSession> = {}): ChatSession =>
    createEmptySession({
      id: 'c1',
      ...extra,
      turns: [
        { id: 'u1', role: 'user', content: 'one', createdAt: 1 },
        { id: 'a1', role: 'assistant', createdAt: 2, startedAt: 10, variants: [FIRST], activeVariant: 0, content: '', ...first },
        { id: 'u2', role: 'user', content: 'two', createdAt: 3 },
        { id: 'a2', role: 'assistant', content: 'Second answer', createdAt: 4, startedAt: 4, durationMs: 900, ...second }
      ]
    });

  it.each([
    ['was stopped part-way', { content: 'Half', stopped: true }],
    ['was stopped a moment ago and still has its half', { content: 'Half' }],
    ['was stopped before a word, so the first answer is back', FIRST],
    ['failed, so the first answer is back', { ...FIRST, failure: { kind: 'timeout' } }]
  ])('returns to the box when the Retry of an earlier answer %s', (_what, first) => {
    const { onSend, box } = queueBetween(retrying({}), retrying(first as Partial<ChatTurn>));
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('Now at night');
  });

  it('goes when the Retry of an earlier answer lands, even if the last answer in the chat had failed', () => {
    const landed = { content: 'Better', durationMs: 700, variants: [FIRST, { ...FIRST, content: 'Better' }], activeVariant: 1 };
    const { onSend, box } = queueBetween(retrying({}, { error: true, content: '' }), retrying(landed, { error: true, content: '' }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box.value).toBe('');
  });

  it('goes when every word of the Retry came, even if the connection was lost before its receipt', () => {
    const { onSend, box } = queueBetween(retrying({}), retrying({ content: 'Better', durationMs: 700 }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box.value).toBe('');
  });

  it('goes when an answer cut short was picked up whole, in the place of its part', () => {
    const part = { content: 'Bett', createdAt: 9, runId: 'r2', interrupted: { kind: 'connection-lost' as const, partial: true } };
    const { onSend, box } = queueBetween(
      retrying({ variants: [FIRST, part], activeVariant: 1 }),
      retrying({ content: 'Better', durationMs: 700, variants: [FIRST, { ...FIRST, content: 'Better', runId: 'r2' }], activeVariant: 1 })
    );
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box.value).toBe('');
  });

  it('a Retry stopped before a word reads nothing aloud: the first answer was heard already', () => {
    queueBetween(retrying({}, {}, { spokenReplies: true }), retrying(FIRST, {}, { spokenReplies: true }));
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('an answer with only a picture has nothing to read aloud', () => {
    queueThenEnd({ images: [{ url: 'data:image/png;base64,AAAA' }], durationMs: 900 }, { spokenReplies: true });
    expect(synth.speak).not.toHaveBeenCalled();
  });
});
