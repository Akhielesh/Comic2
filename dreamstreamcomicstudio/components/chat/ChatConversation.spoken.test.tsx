// @vitest-environment jsdom
// A chat opened by "Talk by voice" reads each new answer aloud once, the moment it lands (fx-chatmodels,
// ux-app-voice-entry-noop): only when this chat's generation ends, never for a chat without spoken replies, and never
// again on coming back to the chat. Synthetic turns; the reading itself is ReadReplyAloud's (stubbed synthesis).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));

import { ChatConversation } from './ChatConversation';
import { createEmptySession, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';

const synth = { getVoices: vi.fn(() => [{ name: 'Local', localService: true, lang: 'en-US' }]), speak: vi.fn(), cancel: vi.fn() };
beforeEach(() => {
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const noop = () => {};
const turns = (answer: Partial<ChatTurn>): ChatTurn[] => [
  { id: 'u1', role: 'user', content: 'What should I pack?', createdAt: 1 },
  { id: 'a1', role: 'assistant', content: 'A warm layer and a rain shell.', createdAt: 2, ...answer }
];
const ui = (session: ChatSession, busy: boolean) => (
  <ChatConversation
    session={session}
    features={deriveModelFeatures(null)}
    busy={busy}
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
    onRenameTitle={noop}
    suggestModels={[]}
    onStartWithModel={noop}
    onSpokenRepliesChange={noop}
  />
);

describe('spoken replies', () => {
  it('reads the answer that just finished, once', () => {
    const voice = createEmptySession({ id: 'voice', spokenReplies: true, turns: turns({ content: 'A warm', startedAt: 2 }) });
    const view = render(ui(voice, true));
    expect(synth.speak).not.toHaveBeenCalled();
    const done = { ...voice, turns: turns({ durationMs: 900 }) };
    view.rerender(ui(done, false));
    expect(synth.speak).toHaveBeenCalledOnce();
    expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ text: 'A warm layer and a rain shell.' }));
    view.rerender(ui(done, false));
    expect(synth.speak).toHaveBeenCalledOnce();
  });

  it('never reads in a chat without spoken replies, nor an old answer on opening a chat', () => {
    const typed = createEmptySession({ id: 'typed', turns: turns({ startedAt: 2 }) });
    const view = render(ui(typed, true));
    view.rerender(ui({ ...typed, turns: turns({ durationMs: 900 }) }, false));
    const voice = createEmptySession({ id: 'voice', spokenReplies: true, turns: turns({ durationMs: 900 }) });
    view.rerender(ui(voice, false));
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('switching to another chat and back does not read the answer again', () => {
    const voice = createEmptySession({ id: 'voice', spokenReplies: true, turns: turns({ startedAt: 2 }) });
    const done = { ...voice, turns: turns({ durationMs: 900 }) };
    const other = createEmptySession({
      id: 'other',
      turns: [
        { id: 'o-u', role: 'user', content: 'Another question', createdAt: 1 },
        { id: 'o-a', role: 'assistant', content: 'Another answer.', createdAt: 2, durationMs: 500 }
      ]
    });
    const view = render(ui(voice, true));
    view.rerender(ui(done, false));
    expect(synth.speak).toHaveBeenCalledOnce();
    view.rerender(ui(other, false));
    view.rerender(ui(done, false));
    expect(synth.speak).toHaveBeenCalledOnce();
  });
});
