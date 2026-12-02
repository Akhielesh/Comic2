// @vitest-environment jsdom
// code-chat-followups-rebought: the "You might ask" chips are a metered helper call. They used to be
// fetched whenever a chat whose last turn was an answer came into view, so flipping A → B → A paid
// for A's chips twice (and every reopen and reload paid again). Now they are bought once, when the
// answer finishes, and stored on it: FollowUpChips only renders what is stored and never fetches.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';

const api = vi.hoisted(() => ({ fetchFollowUps: vi.fn(async () => ({ suggestions: ['Should never be fetched'] })) }));
vi.mock('../../services/chatApi', () => ({ fetchFollowUps: api.fetchFollowUps }));

import { FollowUpChips } from './FollowUpChips';
import { withFollowUps, storedFollowUps } from './followUps';

const turn = (over: Partial<ChatTurn>): ChatTurn => ({ id: `t-${Math.random()}`, role: 'assistant', content: 'An answer.', createdAt: 1, ...over });
const chat = (id: string, last: Partial<ChatTurn>): ChatSession =>
  ({
    id,
    title: id,
    modelId: null,
    source: null,
    reasoningLevel: 'none',
    webSearch: false,
    dreamstreamAccess: false,
    tools: [],
    turns: [turn({ id: `${id}-q`, role: 'user', content: `Question in ${id}` }), turn({ id: `${id}-a`, ...last })],
    createdAt: 1,
    updatedAt: 1
  }) as ChatSession;

const chips = () => screen.queryAllByRole('button').map((b) => b.textContent);

afterEach(() => {
  cleanup();
  api.fetchFollowUps.mockClear();
});

describe('FollowUpChips renders the chips stored on the answer and never fetches', () => {
  it('A → B → A: each chat shows its own stored chips; nothing is fetched', () => {
    const a = chat('A', { content: 'Tides explained.', followUps: ['Show a tide chart', 'Why two tides a day?'] });
    const b = chat('B', { content: 'Pasta recipe.', followUps: ['Make it vegan'] });
    const view = render(<FollowUpChips session={a} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual(['Show a tide chart', 'Why two tides a day?']);
    view.rerender(<FollowUpChips session={b} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual(['Make it vegan']);
    view.rerender(<FollowUpChips session={a} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual(['Show a tide chart', 'Why two tides a day?']);
    expect(api.fetchFollowUps).not.toHaveBeenCalled();
  });

  it('an older answer with no stored chips shows none, and still fetches nothing (on open or reload)', () => {
    render(<FollowUpChips session={chat('old', { content: 'Saved before chips were stored.' })} busy={false} onSend={() => {}} />);
    expect(screen.queryByLabelText('Suggested follow-ups')).toBeNull();
    cleanup();
    render(<FollowUpChips session={chat('old', { content: 'Saved before chips were stored.' })} busy={false} onSend={() => {}} />);
    expect(api.fetchFollowUps).not.toHaveBeenCalled();
  });

  it('no chips while a new turn streams, under a notice or an error, or after a user turn', () => {
    const stored = { followUps: ['Go deeper'] };
    const { rerender } = render(<FollowUpChips session={chat('A', stored)} busy onSend={() => {}} />);
    expect(chips()).toEqual([]);
    rerender(<FollowUpChips session={chat('A', { ...stored, notice: { kind: 'budget' } })} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual([]);
    rerender(<FollowUpChips session={chat('A', { ...stored, error: true })} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual([]);
    // A reply that never came (the Connection lost card) is stored as an error turn: no chips.
    rerender(<FollowUpChips session={chat('A', { ...stored, error: true, interrupted: { kind: 'connection-lost' } })} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual([]);
    // A regenerate that was cut shows the earlier answer again, with that answer's own chips.
    rerender(<FollowUpChips session={chat('A', { ...stored, interrupted: { kind: 'connection-lost' } })} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual(['Go deeper']);
    rerender(<FollowUpChips session={chat('A', { ...stored, role: 'user' })} busy={false} onSend={() => {}} />);
    expect(chips()).toEqual([]);
  });

  it('a chip sends its words', () => {
    const onSend = vi.fn();
    render(<FollowUpChips session={chat('A', { followUps: ['Show a tide chart'] })} busy={false} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show a tide chart' }));
    expect(onSend).toHaveBeenCalledWith('Show a tide chart');
  });
});

describe('withFollowUps keeps each answer version’s own chips', () => {
  it('stored on the version they were bought for; shown only while that version is on screen', () => {
    const t = turn({
      content: 'Second answer',
      variants: [
        { content: 'First answer', createdAt: 1, followUps: ['First chip'] },
        { content: 'Second answer', createdAt: 2 }
      ],
      activeVariant: 1,
      followUps: undefined
    });
    const next = withFollowUps(t, 1, ['Second chip']);
    expect(next.variants?.map((v) => v.followUps)).toEqual([['First chip'], ['Second chip']]);
    expect(next.followUps).toEqual(['Second chip']);
    // The person flipped back to version 1 before the chips arrived: they land on version 2 only.
    const flipped = withFollowUps({ ...t, activeVariant: 0, followUps: ['First chip'] }, 1, ['Second chip']);
    expect(flipped.followUps).toEqual(['First chip']);
    expect(flipped.variants?.[1].followUps).toEqual(['Second chip']);
    expect(storedFollowUps({ turns: [next] })).toEqual(['Second chip']);
  });
});
