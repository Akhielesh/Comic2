// @vitest-environment jsdom
// When a picture from the web that an answer names waits for a press: after a mail, a web page or a file was read, in
// that answer and in the ones after it. A plain answer, a picture the search found and the cards load as they are.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('../FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('../../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));
vi.mock('../DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

import { ChatConversation } from '../ChatConversation';
import { CONNECTOR_DATA_TOOL_NAMES } from '../connectorPrivacy';
import { createEmptySession, type ChatTurn } from '../../../services/chatStorage';
import { deriveModelFeatures } from '../../../services/chatFeatures';
import { answerAt } from '../../reader/useAnswer';
import { putHotSession, retainChatView } from '../../../services/chatStreams';
import { pictureRuleOf, pictureRules, readsOutside } from './pictureRule';

const noop = () => {};
let ids = 0;
const asked = (over: Partial<ChatTurn> = {}): ChatTurn => ({ id: `u${(ids += 1)}`, role: 'user', content: 'Tell me.', createdAt: 1, ...over });
const said = (over: Partial<ChatTurn> = {}): ChatTurn => ({ id: `a${(ids += 1)}`, role: 'assistant', content: 'Here it is.', createdAt: 2, durationMs: 5, ...over });
const read = (...tools: string[]) => tools.map((tool) => ({ tool, ok: true }));
const PICTURE = 'https://pictures.example/a.png?words=lunch%20at%20noon';
const NAMES = `Here it is: ![The table](${PICTURE})`;

const chat = (turns: ChatTurn[], busy = false) => (
  <ChatConversation session={createEmptySession({ id: 'c1', turns })} features={deriveModelFeatures(null)} busy={busy} sidebarOpen={false} onToggleSidebar={noop} onOpenModelPicker={noop} onSend={vi.fn()} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop} onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} mcpServers={[]} onToggleMcpServer={noop} onRenameTitle={noop} onSpokenRepliesChange={noop} />
);
const drawn = (turns: ChatTurn[], busy = false) => {
  cleanup();
  const { container } = render(chat(turns, busy));
  return { loads: container.querySelector(`img[src="${PICTURE}"]`) !== null, asks: screen.queryByRole('button', { name: 'Show “The table” from pictures.example' }) !== null };
};
const WAITS = { loads: false, asks: true };
const LOADS = { loads: true, asks: false };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in this test'))));
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: noop, cancel: noop });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a picture from the web that an answer names', () => {
  it('waits in an answer that read the mail, and is shown by a press', () => {
    expect(drawn([asked(), said({ content: NAMES, connectorData: true, toolEvents: read('gmail_search') })])).toEqual(WAITS);
    // The mark alone is enough, and so is the step alone.
    expect(drawn([asked(), said({ content: NAMES, connectorData: true })])).toEqual(WAITS);
    expect(drawn([asked(), said({ content: NAMES, toolEvents: read('calendar_agenda') })])).toEqual(WAITS);
    fireEvent.click(screen.getByRole('button', { name: 'Show “The table” from pictures.example' }));
    expect(screen.getByRole('img', { name: 'The table' })).toHaveAttribute('src', PICTURE);
  });

  it('waits in an answer that opened a web page, searched the web by itself, or used a tool this app does not know', () => {
    expect(drawn([asked(), said({ content: NAMES, toolEvents: read('read_url') })])).toEqual(WAITS);
    expect(drawn([asked(), said({ content: NAMES, citations: [{ url: 'https://news.example/a', title: 'A' }] })])).toEqual(WAITS);
    expect(drawn([asked(), said({ content: NAMES, toolEvents: read('mcp_notes_read') })])).toEqual(WAITS);
  });

  it('loads in a plain answer, and in one that only looked up figures or drew something', () => {
    expect(drawn([asked(), said({ content: NAMES })])).toEqual(LOADS);
    // A tool with figures names its source too.
    expect(drawn([asked(), said({ content: NAMES, toolEvents: read('get_weather', 'render_chart'), citations: [{ url: 'https://weather.example', title: 'Weather' }] })])).toEqual(LOADS);
  });

  it('waits in the answers after such a turn, and stays as it was in the ones before', () => {
    const mail = said({ content: 'You have lunch at noon.', connectorData: true, toolEvents: read('gmail_search') });
    expect(drawn([asked(), mail, asked(), said({ content: NAMES })])).toEqual(WAITS);
    expect(drawn([asked(), said({ content: NAMES }), asked(), mail])).toEqual(LOADS);
    // An earlier version of the answer that read the mail counts: the words after it may have come from there.
    expect(drawn([asked(), said({ variants: [{ content: 'x', createdAt: 1, connectorData: true }, { content: 'y', createdAt: 2 }] }), asked(), said({ content: NAMES })])).toEqual(WAITS);
  });

  it('waits while the answer is still being written', () => {
    const writing = { content: NAMES, durationMs: undefined, startedAt: 2 };
    expect(drawn([asked(), said({ ...writing, activity: [{ tool: 'read_url', status: 'done' }] })], true)).toEqual(WAITS);
    expect(drawn([asked({ pendingAnswer: { turnId: 'a', runId: 'r', startedAt: 1, connectorPrivacy: true } }), said(writing)], true)).toEqual(WAITS);
    expect(drawn([asked(), said(writing)], true)).toEqual(LOADS);
  });

  it('loads when the picture search found it, also after a page or a mail was read', () => {
    const card = { type: 'image_results' as const, data: { query: 'tables', images: [{ url: 'https://pictures.example/large.png', thumbnail: PICTURE, title: 'A table' }] } };
    const found = said({ content: NAMES, toolEvents: read('read_url', 'image_search'), artifacts: [card] });
    const { container } = render(chat([asked(), found]));
    expect(container.querySelector(`.message-body img[src="${PICTURE}"]`)).not.toBeNull();
    // Another address on the same site is not what the search found.
    cleanup();
    const other = render(chat([asked(), { ...found, id: 'other', content: `![The table](${PICTURE}&more=1)` }]));
    expect(other.container.querySelector('.message-body img')).toBeNull();
  });

  it('does not hold back the pictures of a card', async () => {
    // The card lays its pictures out by its width, which this test page has to give it.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400));
    const card = { type: 'image_results' as const, data: { query: 'tables', images: ['one', 'two'].map((n) => ({ url: `https://cards.example/${n}.png`, title: `Table ${n}` })) } };
    const { container } = render(chat([asked(), said({ connectorData: true, toolEvents: read('gmail_search', 'image_search'), artifacts: [card] })]));
    // The card is loaded with the first answer that has one.
    await waitFor(() => expect(container.querySelector('img[src="https://cards.example/one.png"]')).not.toBeNull(), { timeout: 20_000 });
    expect(screen.queryByRole('button', { name: /^Show .* from cards\.example$/ })).toBeNull();
  });
});

describe('the rule', () => {
  it('counts every tool of a connected account, a file on a message, and nothing else a person writes', () => {
    for (const tool of CONNECTOR_DATA_TOOL_NAMES) expect([tool, readsOutside(said({ toolEvents: read(tool) }))]).toEqual([tool, true]);
    const file = { id: 'f', name: 'Lease.pdf', mimeType: 'application/pdf', dataUrl: '' };
    expect(readsOutside(asked({ attachments: [{ ...file, kind: 'document' }] }))).toBe(true);
    expect(readsOutside(asked({ attachments: [{ ...file, kind: 'text' }] }))).toBe(false);
    expect(readsOutside(asked())).toBe(false);
  });

  it('is the same object for the same turns, so that the thread does not draw every answer again', () => {
    const turns = [asked(), said({ toolEvents: read('read_url') }), asked(), said({ images: [{ url: PICTURE }] }), asked()];
    const once = pictureRules(turns);
    const again = pictureRules([...turns, said()]);
    once.forEach((rule, i) => expect(again[i]).toBe(rule));
    expect(pictureRuleOf(turns)).toBe(once[once.length - 1]);
  });

  it('goes with the answer into the reader', () => {
    const drop = retainChatView();
    const turns = [asked(), said({ toolEvents: read('gmail_inbox') }), asked(), said({ content: NAMES })];
    putHotSession(createEmptySession({ id: 'c-reader', turns }));
    expect(answerAt({ chatId: 'c-reader', turnId: turns[0].id }).pictures.waits).toBe(true);
    expect(answerAt({ chatId: 'c-reader', turnId: turns[2].id }).pictures.waits).toBe(true);
    putHotSession(createEmptySession({ id: 'c-plain', turns: turns.slice(2) }));
    expect(answerAt({ chatId: 'c-plain', turnId: turns[2].id }).pictures.waits).toBe(false);
    drop();
  });
});
