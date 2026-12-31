// Suggestion chips with the live queue (agent-editor plan §3 A1). Q-SETTLE: once the creator has sent anything the
// reply's chips are gone (they are live only while it is the newest ask), with or without the queue. While a run holds
// the turn with nothing sent (plan_pages), a text chip tapped goes to Up next instead of doing nothing, and an action
// chip waits for the turn to be free.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Msg } from '../../../../shared/comic/doc';
import { ConversationPane } from '../ConversationPane';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from '../testing/fixtures';
import { chipDisabled, type ChipModel } from './NextStepChips';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const conversation: Msg[] = [
  { id: 'u1', role: 'user', text: 'A heist comic', at: 1 },
  {
    id: 'a1',
    role: 'assistant',
    text: 'Here is the plan.',
    at: 2,
    nextSteps: [
      { label: 'Make the hero braver', say: 'Make the hero braver' },
      { label: 'Make the cover', action: { type: 'render_cover', quotedUsd: 0.07 }, usd: 0.07 },
      { label: 'Read it', client: { type: 'open_reader' }, usd: 0 }
    ]
  },
  // The creator's next message: the director is working on it now.
  { id: 'u2', role: 'user', text: 'Add a rooftop chase', at: 3 }
];

const chips = () => within(screen.getByRole('group', { name: 'Next steps' }));

describe('NextStepChips — the live queue', () => {
  it('once the creator has sent their next message, the last reply’s chips are gone while the director works (Q-SETTLE)', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc({ conversation }), messageBusy: true, busy: true, turnLocked: true, queue: [] });
    render(<ConversationPane studio={studio} />);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('while a run holds the turn and nothing was sent, the newest reply’s chips stay: a text chip queues, an action chip waits', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc({ conversation: conversation.slice(0, 2) }), busy: true, turnLocked: true, queue: [] });
    render(<ConversationPane studio={studio} />);
    const text = chips().getByRole('button', { name: 'Make the hero braver' });
    expect(text).toBeEnabled();
    expect(text).toHaveAttribute('title', 'Adds to Up next. The Director reads it after this step.');
    expect(chips().getByRole('button', { name: /Make the cover/ })).toBeDisabled();
    // The tap runs the step (runNextStep → send(), which queues it while the turn is locked); the row then reads what
    // was chosen (Q-SETTLE).
    fireEvent.click(text);
    expect(studio.runNextStep).toHaveBeenCalledWith({ label: 'Make the hero braver', say: 'Make the hero braver' });
    expect(screen.getByRole('group', { name: 'Next steps' }).textContent).toBe('You chose: Make the hero braver');
  });

  it('a chip that only shows something stays live while a run holds the turn', () => {
    const [ask, reply] = conversation;
    const steps = [reply.nextSteps![2], reply.nextSteps![1]];
    render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: [ask, { ...reply, nextSteps: steps }] }), busy: true, turnLocked: true, queue: [] })} />);
    expect(chips().getByRole('button', { name: 'Read it' })).toBeEnabled();
    expect(chips().getByRole('button', { name: /Make the cover/ })).toBeDisabled();
  });

  it('without the queue the chips stay hidden while the director works (today’s behaviour)', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc({ conversation }), messageBusy: true, busy: true });
    render(<ConversationPane studio={studio} />);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('a legacy text suggestion is sent (queued) while a run holds the turn, not dropped', () => {
    const legacy: Msg[] = [{ id: 'a1', role: 'assistant', text: 'Hi', at: 1, suggestions: ['Show me 3 styles'] }];
    const studio = makeFakeStudio({ doc: makeSampleDoc({ conversation: legacy }), busy: true, turnLocked: true, queue: [] });
    render(<ConversationPane studio={studio} />);
    fireEvent.click(chips().getByRole('button', { name: 'Show me 3 styles' }));
    expect(studio.send).toHaveBeenCalledWith('Show me 3 styles');
  });

  it('chipDisabled: text chips wait without the queue and queue with it; actions wait for the lock', () => {
    const text: ChipModel = { step: { label: 'Make the hero braver' } };
    const action: ChipModel = { step: { label: 'Make the cover', action: { type: 'render_cover' } } };
    const client: ChipModel = { step: { label: 'Read it', client: { type: 'open_reader' } } };
    const base = { pending: false, textPending: false, messageBusy: true, turnLocked: true };
    expect(chipDisabled(text, { ...base, queueMode: false })).toBe(true);
    expect(chipDisabled(text, { ...base, queueMode: true })).toBe(false);
    expect(chipDisabled(action, { ...base, queueMode: false })).toBe(false);
    expect(chipDisabled(action, { ...base, queueMode: true })).toBe(true);
    expect(chipDisabled(action, { ...base, queueMode: true, turnLocked: false, messageBusy: false })).toBe(false);
    expect(chipDisabled(client, { ...base, queueMode: true })).toBe(false);
    expect(chipDisabled(text, { ...base, queueMode: true, pending: true })).toBe(true);
  });
});
