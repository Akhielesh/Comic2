// @vitest-environment jsdom
// An answer streaming into a long chat renders its own row, and nothing else in the thread.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';

const seen = vi.hoisted(() => ({ rows: [] as string[], composer: 0 }));
vi.mock('./ChatMessageView', async () => {
  const actual = await vi.importActual<typeof import('./ChatMessageView')>('./ChatMessageView');
  return { ...actual, ChatMessageView: ({ turn }: { turn: ChatTurn }) => { seen.rows.push(turn.id); return <p>{turn.content}</p>; } };
});
vi.mock('./ChatComposer', async () => {
  const { memo } = await import('react');
  return { ChatComposer: memo(() => { seen.composer += 1; return null; }) };
});

import { ChatConversation } from './ChatConversation';
import { sameSidebarRows } from './AIChatPlatform';

const turns: ChatTurn[] = Array.from({ length: 50 }, (_, i) => ({
  id: `t${i}`, role: i % 2 ? 'assistant' : 'user', content: `Turn ${i}`, createdAt: 1_000 + i, ...(i % 2 && i < 49 ? { durationMs: 900, startedAt: 1_000 + i } : {})
})) as ChatTurn[];
turns[49] = { ...turns[49], content: '', startedAt: 2_000 };
const base = { id: 's', title: 'Tides', turns, createdAt: 1, updatedAt: 1, autoMode: true, tools: [], reasoningLevel: 'none' } as unknown as ChatSession;
const noop = () => {};
const features = { vision: false, reasoning: false, webSearch: false, longContext: false, contextLength: 128_000 } as never;
const mcpServers: never[] = [];
const models: never[] = [];

const view = (session: ChatSession) => (
  <ChatConversation
    session={session} features={features} busy sidebarOpen onToggleSidebar={noop} onOpenModelPicker={noop} onSend={noop} onStop={noop}
    onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop} onReasoningChange={noop} onDreamstreamToggle={noop}
    onToggleConnector={noop} mcpServers={mcpServers} onToggleMcpServer={noop} onRenameTitle={noop} suggestModels={models} onStartWithModel={noop}
  />
);

beforeEach(() => { seen.rows = []; seen.composer = 0; });
afterEach(() => cleanup());

describe('a streaming answer in a chat of 50 turns', () => {
  it('re-renders its own row once per update, and neither the other 49 nor the composer', () => {
    const { rerender } = render(view(base));
    expect(new Set(seen.rows).size).toBe(50);
    seen.rows = [];
    seen.composer = 0;
    for (let i = 1; i <= 20; i++) {
      const next = { ...base, turns: base.turns.map((t) => (t.id === 't49' ? { ...t, content: 'word '.repeat(i) } : t)) };
      act(() => { rerender(view(next)); });
    }
    expect(seen.rows).toEqual(Array(20).fill('t49'));
    expect(seen.composer).toBe(0);
  });
});

describe('the chat list', () => {
  it('is the same list while an answer streams, and a new one when a row would look different', () => {
    const list = [base, { ...base, id: 'other' }];
    const streaming = [{ ...base, turns: [...base.turns.slice(0, 49), { ...base.turns[49], content: 'more' }] }, list[1]];
    expect(sameSidebarRows(list, streaming)).toBe(true);
    expect(sameSidebarRows(list, [{ ...base, title: 'Tide times' }, list[1]])).toBe(false);
    expect(sameSidebarRows(list, [{ ...base, updatedAt: 2 }, list[1]])).toBe(false);
    expect(sameSidebarRows(list, [base])).toBe(false);
  });
});
