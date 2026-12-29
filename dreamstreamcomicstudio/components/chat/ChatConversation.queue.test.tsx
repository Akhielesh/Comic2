// @vitest-environment jsdom
// A message queued while an answer is being made goes by itself once that answer lands, whether it landed as words, a
// card or a picture; after a failed or stopped answer it returns to the box. Real conversation and message box.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('./artifacts/ChatArtifacts', () => ({ ChatArtifacts: () => null }));

import { ChatConversation } from './ChatConversation';
import { createEmptySession, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';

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
const queueThenEnd = (answer: Partial<ChatTurn>, extra: Partial<ChatSession> = {}) => {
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
  const view = render(ui(chat({}, extra), true));
  const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: 'Now at night' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(onSend).not.toHaveBeenCalled();
  view.rerender(ui(chat(answer, extra), false));
  return { onSend, box };
};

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

  it('an answer with only a picture has nothing to read aloud', () => {
    queueThenEnd({ images: [{ url: 'data:image/png;base64,AAAA' }], durationMs: 900 }, { spokenReplies: true });
    expect(synth.speak).not.toHaveBeenCalled();
  });
});
