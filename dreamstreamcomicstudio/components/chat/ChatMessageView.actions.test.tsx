// @vitest-environment jsdom
// The row under an answer: one line in the space between two turns, whatever the width of the chat.
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChatMessageView } from './ChatMessageView';
import type { ChatTurn } from '../../services/chatStorage';

const answer: ChatTurn = { id: 'turn-1', role: 'assistant', content: 'High tide is at 14:05.', createdAt: 1 };
const rowOf = (isLast: boolean) => {
  const { container } = render(<ChatMessageView turn={answer} isLast={isLast} onBranch={() => {}} onRegenerate={() => {}} />);
  return container.querySelector<HTMLElement>('[data-turn-actions]')!;
};

describe('the row under an answer', () => {
  it('shows its words by the room of the row, not of the window: a chat beside an open file is narrow in a wide window', () => {
    const row = rowOf(false);
    expect(row.className).toContain('[container-type:inline-size]');
    expect(row.className).toContain('w-full');
    for (const word of ['Copy', 'Retry', 'More']) {
      const label = screen.getByText(word).className.split(' ');
      expect(label, word).toContain('hidden');
      expect(label.filter((c) => c.startsWith('sm:')), word).toEqual([]);
      expect(label.some((c) => c.startsWith('[@container(')), word).toBe(true);
    }
  });

  it('takes its own place while a field is open in it, instead of lying over the next turn', () => {
    const row = rowOf(false).className.split(' ');
    expect(row).toContain('absolute');
    expect(row).toContain('has-[textarea]:static');
  });

  it('is always in its own place under the newest answer', () => {
    expect(rowOf(true).className.split(' ')).not.toContain('absolute');
  });
});
