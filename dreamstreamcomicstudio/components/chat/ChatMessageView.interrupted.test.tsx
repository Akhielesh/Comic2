// @vitest-environment jsdom
// code-chat-silent-rerun: a reply that ended without an answer after the server took the turn
// renders as a calm notice — "Connection lost" or "No answer came back", the copy, role="status" —
// with ONE explicit Retry (ink, no colour beside a control that spends), never the red error
// bubble and never a silent re-run. The turn is stored `error: true` (for older app versions) with
// `interrupted`; this version shows the calm card. Retry keeps keyboard focus on the turn.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatMessageView } from './ChatMessageView';
import type { ChatTurn } from '../../services/chatStorage';
import { INTERRUPTED_COPY, INTERRUPTED_KEPT_COPY } from '../../services/chatErrors';

const noticeTurn = (kind: 'connection-lost' | 'no-answer', lightRetry = false): ChatTurn => ({
  id: 'turn-1',
  role: 'assistant',
  content: INTERRUPTED_COPY[kind],
  createdAt: 1,
  error: true,
  interrupted: { kind, ...(lightRetry ? { lightRetry: true } : {}) }
});

const renderTurn = (turn: ChatTurn, props: Partial<React.ComponentProps<typeof ChatMessageView>> = {}) =>
  render(<ChatMessageView turn={turn} isLast onBranch={() => {}} {...props} />);

describe('ChatMessageView: a reply that ended without an answer', () => {
  it('connection lost: title, copy and one Retry that regenerates the turn', () => {
    const onRegenerate = vi.fn();
    renderTurn(noticeTurn('connection-lost'), { onRegenerate });
    const card = screen.getByRole('status');
    expect(card.textContent).toContain('Connection lost');
    expect(card.textContent).toContain(INTERRUPTED_COPY['connection-lost']);
    const buttons = within(card).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Retry']);
    fireEvent.click(buttons[0]);
    expect(onRegenerate).toHaveBeenCalledTimes(1);
    // A notice, not an answer: no "Try again" error row, no copy/feedback answer chrome, no red.
    expect(screen.queryByTitle('Try again')).toBeNull();
    expect(screen.queryByTitle('Copy answer')).toBeNull();
    expect(document.querySelector('[class*="--ds-status-error"]')).toBeNull();
  });

  it('Retry keeps keyboard focus on the turn while the card gives way to the new reply', () => {
    const streaming: ChatTurn = { id: 'turn-1', role: 'assistant', content: '', createdAt: 1, startedAt: 1 };
    const view = renderTurn(noticeTurn('connection-lost'), { onRegenerate: () => {} });
    const retry = within(screen.getByRole('status')).getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    const turnRoot = document.activeElement as HTMLElement;
    expect(turnRoot).not.toBe(document.body);
    expect(turnRoot.getAttribute('tabindex')).toBe('-1');
    expect(turnRoot.contains(retry)).toBe(true);
    // runGeneration clears the interruption: the card (and its button) unmount, focus stays put.
    act(() => view.rerender(<ChatMessageView turn={streaming} isLast busy onBranch={() => {}} onRegenerate={() => {}} />));
    expect(screen.queryByRole('status')).toBeNull();
    expect(retry.isConnected).toBe(false);
    expect(document.activeElement).toBe(turnRoot);
  });

  it('a regenerate that was cut: the earlier answer, then a note with no button of its own', () => {
    const turn: ChatTurn = {
      id: 'turn-1',
      role: 'assistant',
      content: 'High tide is at 14:05.',
      createdAt: 1,
      variants: [{ content: 'High tide is at 14:05.', createdAt: 1 }],
      activeVariant: 0,
      interrupted: { kind: 'connection-lost' }
    };
    renderTurn(turn, { onRegenerate: () => {} });
    expect(screen.getByText('High tide is at 14:05.')).toBeTruthy();
    const note = screen.getByRole('status');
    expect(note.textContent).toContain(INTERRUPTED_KEPT_COPY['connection-lost']);
    expect(within(note).queryByRole('button')).toBeNull();
    expect(screen.getByTitle('Retry answer')).toBeTruthy();
    expect(screen.getByTitle('Copy answer')).toBeTruthy();
  });

  it('a notice kind this version does not know shows its copy instead of breaking', () => {
    renderTurn({ id: 't', role: 'assistant', content: 'Something newer happened.', createdAt: 1, notice: { kind: 'later-kind' } } as unknown as ChatTurn);
    expect(screen.getByRole('status').textContent).toContain('Something newer happened.');
  });

  it('no answer on a high-thinking turn: says the Retry runs with light thinking', () => {
    renderTurn(noticeTurn('no-answer', true), { onRegenerate: () => {} });
    const card = screen.getByRole('status');
    expect(card.textContent).toContain('No answer came back');
    expect(card.textContent).toContain('Retry runs it once with light thinking.');
  });

  it('Retry is an ink control (no accent or tone colour beside a control that spends), 44 px on touch', () => {
    renderTurn(noticeTurn('connection-lost'), { onRegenerate: () => {} });
    const card = screen.getByRole('status');
    const retry = within(card).getByRole('button', { name: 'Retry' });
    expect(retry.className).toContain('text-[var(--ds-ink)]');
    const coloured = /(?:^|\s)(?:bg|text|border)-\[(?:color:)?var\(--ds-(?:accent|info|success|warning|danger)/;
    expect(retry.className).not.toMatch(coloured);
    expect(card.className).not.toMatch(coloured);
    expect(retry.className).toContain('coarse:min-h-[var(--ds-density-touch)]');
    expect(retry.getAttribute('type')).toBe('button');
  });

  it('waits while another reply runs', () => {
    renderTurn(noticeTurn('connection-lost'), { onRegenerate: () => {}, busy: true });
    expect((within(screen.getByRole('status')).getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ChatMessageView: an answer the model ended early', () => {
  const cut = (code: 'MODEL_TIMEOUT' | 'REFUSED'): ChatTurn => ({
    id: 'turn-1', role: 'assistant', content: 'High tide is at', createdAt: 1, durationMs: 900, model: 'fixture/mid', finishReason: 'cut',
    attempts: [{ provider: 'p', model: 'fixture/large', modelName: 'Fixture Large', ok: false, code: 'RATE_LIMITED', ms: 20 }, { provider: 'p', model: 'fixture/mid', modelName: 'Fixture Mid', ok: false, code, ms: 900 }]
  });

  it('names the model that wrote the words, never as one that did not answer', () => {
    renderTurn(cut('MODEL_TIMEOUT'), { onContinue: () => {} });
    const line = screen.getByRole('button', { name: /Fixture Mid/ });
    expect(line.textContent).toMatch(/^Fixture Mid · Fixture Large was too busy · 0\.9 s$/);
    fireEvent.click(line);
    expect(screen.getByText(/stopped part-way, 0\.9 s/)).toBeTruthy();
    expect(screen.getByText('The model stopped part-way.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('a safety stop says so and offers another model, not more of the same', () => {
    const onFailureAction = vi.fn();
    renderTurn(cut('REFUSED'), { onContinue: () => {}, onFailureAction });
    expect(screen.getByText('The model would not write the rest of this. Put it in other words, or ask another model.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a model' }));
    expect(onFailureAction).toHaveBeenCalledWith('choose-model');
  });
});
