// @vitest-environment jsdom
// code-chat-silent-rerun: a reply that ended without an answer after the server took the turn
// renders as a calm notice — "Connection lost" or "No answer came back", the copy, role="status" —
// with ONE explicit Retry (ink, no colour beside a control that spends), never the red error
// bubble and never a silent re-run.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatMessageView } from './ChatMessageView';
import type { ChatTurn } from '../../services/chatStorage';
import { INTERRUPTED_COPY } from '../../services/chatErrors';

const noticeTurn = (kind: 'connection-lost' | 'no-answer', lightRetry = false): ChatTurn => ({
  id: 'turn-1',
  role: 'assistant',
  content: INTERRUPTED_COPY[kind],
  createdAt: 1,
  notice: { kind, ...(lightRetry ? { lightRetry: true } : {}) }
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
    // A notice, not an answer: no "Try again" error row, no copy/feedback answer chrome.
    expect(screen.queryByTitle('Try again')).toBeNull();
    expect(screen.queryByTitle('Copy answer')).toBeNull();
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
